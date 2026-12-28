'use strict';
// Fase 3 · plazos de garantía calculados desde las fechas (días corridos):
//   · Reclamar a la marca: hasta N días (30) después de la fecha de reparación (la cargada, o el cierre de la OT).
//   · Conservar la pieza retirada: N días (90) desde el pago de la marca (la fecha cargada, o la de la factura a la marca).
//   · Envío o scrap: lo pide la marca; si no lo pide, la pieza se destruye y se descarta pasados los 90 días del pago.
// Los plazos se configuran en cumplimiento_config (garantia_plazo_reclamo_dias, garantia_plazo_conservar_dias, garantia_alerta_dias).
const { all, get } = require('../../config/database');
const bitacora = require('../auditoria/bitacora.service');
const reclamable = require('../../services/reclamable');

const DEFECTOS = { garantia_plazo_reclamo_dias: 30, garantia_plazo_conservar_dias: 90, garantia_alerta_dias: 7 };
const ISO = /^(\d{4})-(\d{2})-(\d{2})/;
const aMs = (iso) => { const m = ISO.exec(String(iso || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
const sumar = (iso, n) => { const ms = aMs(iso); return ms === null ? null : new Date(ms + n * 864e5).toISOString().slice(0, 10); };
const diasEntre = (desde, hasta) => { const a = aMs(desde), b = aMs(hasta); return a === null || b === null ? null : Math.round((b - a) / 864e5); };
const NIVELES = { critica: 3, alta: 2, media: 1, info: 0 };

async function parametros() {
    const p = {};
    for (const [k, d] of Object.entries(DEFECTOS)) { const n = parseInt(await bitacora.config(k, String(d)), 10); p[k] = Number.isFinite(n) && n > 0 ? n : d; }
    return p;
}

// Cálculo puro (se prueba sin base): `x` trae las fechas y hechos de una OT.
function calcularPlazos(x, hoy, p = DEFECTOS) {
    const reclamoDias = p.garantia_plazo_reclamo_dias, conservarDias = p.garantia_plazo_conservar_dias, alertaDias = p.garantia_alerta_dias;
    const r = { fecha_reparacion: x.fecha_reparacion || null, limite_reclamo: null, dias_para_reclamar: null, estado_reclamo: 'sin_fecha',
        fecha_pago: x.fecha_pago || null, conservar_hasta: null, estado_pieza: 'sin_pieza', dias_para_descartar: null, alertas: [] };
    const alerta = (codigo, nivel, texto) => r.alertas.push({ codigo, nivel, texto });

    if (r.fecha_reparacion) {
        r.limite_reclamo = sumar(r.fecha_reparacion, reclamoDias);
        r.dias_para_reclamar = diasEntre(hoy, r.limite_reclamo);
        if (x.reclamado) r.estado_reclamo = 'reclamado';
        else if (x.rechazado) r.estado_reclamo = 'rechazado';
        else if (r.dias_para_reclamar < 0) { r.estado_reclamo = 'vencido'; alerta('reclamo_vencido', 'critica', `El plazo para reclamar venció el ${r.limite_reclamo} (hace ${-r.dias_para_reclamar} días).`); }
        else if (r.dias_para_reclamar <= alertaDias) { r.estado_reclamo = 'por_vencer'; alerta('reclamo_por_vencer', 'alta', r.dias_para_reclamar === 0 ? 'Hoy vence el plazo para reclamar.' : `Quedan ${r.dias_para_reclamar} días para reclamar (vence el ${r.limite_reclamo}).`); }
        else r.estado_reclamo = 'en_plazo';
    }

    if (x.piezas_causantes > 0) {
        if (x.piezas_sin_ubicacion > 0) alerta('pieza_sin_ubicacion', 'media', 'La pieza retirada no tiene etiqueta o ubicación cargada.');
        r.conservar_hasta = r.fecha_pago ? sumar(r.fecha_pago, conservarDias) : null;
        if (x.pieza_descartada) r.estado_pieza = 'descartada';
        else if (x.pieza_enviada) r.estado_pieza = 'enviada';
        else if (x.envio_scrap) { r.estado_pieza = 'envio_pedido'; alerta('pieza_enviar', 'alta', `La marca pidió la pieza el ${x.envio_scrap}: hay que enviarla.`); }
        else if (!r.conservar_hasta) r.estado_pieza = 'conservar';
        else {
            r.dias_para_descartar = diasEntre(hoy, r.conservar_hasta);
            if (r.dias_para_descartar < 0) { r.estado_pieza = 'descartable'; alerta('pieza_descartable', 'info', `Pasaron ${conservarDias} días del pago y la marca no pidió la pieza: se puede destruir y descartar.`); }
            else r.estado_pieza = 'conservar';
        }
    }
    r.nivel = r.alertas.reduce((m, a) => (NIVELES[a.nivel] > (NIVELES[m] ?? -1) ? a.nivel : m), '') || null;
    return r;
}

// Datos de varias OT en pocas consultas.
async function calcularVarios(ots) {
    const hoy = (await get(`SELECT date('now', 'localtime') AS d`)).d;
    const p = await parametros();
    const res = new Map();
    if (!ots.length) return res;
    const est = await reclamable.estados(ots);
    for (let i = 0; i < ots.length; i += 400) {
        const trozo = ots.slice(i, i + 400), q = trozo.map(() => '?').join(',');
        const base = await all(`SELECT o.ot, date(o.fecha_cierre, 'localtime') AS cierre, gd.fecha_reparacion, gd.fecha_pago, gd.envio_scrap, gd.pieza_enviada, gd.pieza_descartada, g.fecha_reclamo,
                                       (SELECT MAX(x.fecha_factura) FROM ot_facturas x WHERE x.ot = o.ot AND x.tipo = 'marca' AND x.anulada_en IS NULL) AS fecha_factura_marca,
                                       (SELECT COUNT(*) FROM garantia_piezas gp WHERE gp.ot = o.ot AND gp.es_causante = 1) AS piezas_causantes,
                                       (SELECT COUNT(*) FROM garantia_piezas gp WHERE gp.ot = o.ot AND gp.es_causante = 1 AND (TRIM(gp.retirada_etiqueta) = '' OR TRIM(gp.retirada_ubicacion) = '')) AS piezas_sin_ubicacion
                                FROM ordenes o LEFT JOIN garantia_datos gd ON gd.ot = o.ot LEFT JOIN garantias_reclamos g ON g.ot = o.ot WHERE o.ot IN (${q})`, trozo);
        for (const b of base) {
            const e = est.get(b.ot) || {};
            res.set(b.ot, calcularPlazos({
                fecha_reparacion: b.fecha_reparacion || b.cierre, fecha_pago: b.fecha_pago || b.fecha_factura_marca, envio_scrap: b.envio_scrap, pieza_enviada: b.pieza_enviada, pieza_descartada: b.pieza_descartada,
                reclamado: !!b.fecha_reclamo || !!e.reclamado, rechazado: !!e.rechazado, piezas_causantes: b.piezas_causantes, piezas_sin_ubicacion: b.piezas_sin_ubicacion
            }, hoy, p));
        }
    }
    return res;
}
async function calcularUna(ot) { return (await calcularVarios([ot])).get(ot) || null; }

// OT de garantía/PDI cerradas hace poco con algo para atender (reclamar, enviar una pieza, descartarla).
async function alertas({ dias = 540 } = {}) {
    const filas = await all(`SELECT o.ot, o.patente, COALESCE(c.nombre, '') AS cliente, o.fecha_cierre FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id
                             WHERE o.ot != '0000' AND o.estado_actual = 'Finalizada' AND COALESCE(o.anulada, 0) = 0 AND o.fecha_cierre >= date('now', ?) ORDER BY o.fecha_cierre DESC`, [`-${Math.min(Math.max(parseInt(dias) || 540, 30), 1500)} days`]);
    const est = await reclamable.estados(filas.map(f => f.ot));
    const candidatas = filas.filter(f => (est.get(f.ot) || {}).lleva_reclamo);
    const plazos = await calcularVarios(candidatas.map(f => f.ot));
    return candidatas.map(f => ({ ...f, plazos: plazos.get(f.ot) })).filter(f => f.plazos && f.plazos.alertas.length)
        .sort((a, b) => (NIVELES[b.plazos.nivel] - NIVELES[a.plazos.nivel]) || String(a.plazos.limite_reclamo || '').localeCompare(String(b.plazos.limite_reclamo || '')));
}

module.exports = { calcularPlazos, calcularVarios, calcularUna, alertas, parametros, DEFECTOS, sumar, diasEntre };
