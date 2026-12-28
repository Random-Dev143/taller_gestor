'use strict';
// Facturación mensual en DOS miradas (sin IVA):
//   · «Facturado»: lo que dice la FECHA DE LA FACTURA. Es lo que se emitió en el mes, de trabajos de ese mes o de meses anteriores.
//   · «Trabajo del mes»: lo que corresponde al mes por la FECHA DE CIERRE de la OT, se haya facturado ese mes, después o todavía no.
// Un trabajo terminado en enero y facturado en febrero cuenta como trabajo de enero y como facturado de febrero.
// Cliente y marca (garantías / PDI) van por separado: la marca factura por el claim, no es plata del cliente.
const { all, get } = require('../../config/database');
const { desglose } = require('../../services/montos-ot');
const fail = (status, message) => Object.assign(new Error(message), { status });
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const LIMITE_LISTAS = 300;

const sumarMes = (mes, n) => { const [a, m] = mes.split('-').map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

// Trabajos terminados (OT finalizadas) con fecha de cierre en [desde, hasta).
async function trabajos(desde, hasta) {
    const filas = await all(
        `SELECT o.ot, o.patente, COALESCE(c.nombre, '(sin cliente)') AS cliente,
                date(COALESCE(o.fecha_cierre, o.fecha_apertura), 'localtime') AS cierre,
                EXISTS (SELECT 1 FROM ot_arrastre ar WHERE ar.ot = o.ot) AS arrastre
         FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id
         WHERE o.ot != '0000' AND COALESCE(o.anulada, 0) = 0 AND o.estado_actual = 'Finalizada'
           AND date(COALESCE(o.fecha_cierre, o.fecha_apertura), 'localtime') >= ? AND date(COALESCE(o.fecha_cierre, o.fecha_apertura), 'localtime') < ?
         ORDER BY cierre, o.ot`, [desde, hasta]);
    const montos = await desglose(filas.map(f => f.ot));
    return filas.map(f => { const m = montos.get(f.ot); return { ...f, arrastre: !!f.arrastre, cliente_monto: m ? m.total : 0, marca_monto: m ? m.garantia.total : 0 }; });
}

// Facturas con fecha de factura en [desde, hasta): la principal (al cliente) y las adicionales (cliente o marca).
async function facturas(desde, hasta) {
    const principales = await all(
        `SELECT f.ot, f.factura_nro AS numero, f.fecha_factura AS fecha, COALESCE(f.monto_neto, 0) AS monto, 'cliente' AS tipo
         FROM ot_facturacion f WHERE COALESCE(f.factura_nro, '') != '' AND f.fecha_factura >= ? AND f.fecha_factura < ?`, [desde, hasta]);
    const extras = await all(
        `SELECT x.ot, x.numero, x.fecha_factura AS fecha, COALESCE(x.monto_neto, 0) AS monto, x.tipo
         FROM ot_facturas x WHERE x.anulada_en IS NULL AND x.fecha_factura >= ? AND x.fecha_factura < ?`, [desde, hasta]);
    return [...principales, ...extras];
}

// Todo lo facturado de unas OT (cualquier fecha), para saber cuánto de su trabajo ya está facturado y cuándo.
async function facturasDe(ots) {
    const res = new Map(ots.map(o => [o, []]));
    for (let i = 0; i < ots.length; i += 400) {
        const trozo = ots.slice(i, i + 400); const q = trozo.map(() => '?').join(',');
        const a = await all(`SELECT ot, factura_nro AS numero, fecha_factura AS fecha, COALESCE(monto_neto, 0) AS monto, 'cliente' AS tipo FROM ot_facturacion WHERE COALESCE(factura_nro, '') != '' AND ot IN (${q})`, trozo);
        const b = await all(`SELECT ot, numero, fecha_factura AS fecha, COALESCE(monto_neto, 0) AS monto, tipo FROM ot_facturas WHERE anulada_en IS NULL AND ot IN (${q})`, trozo);
        for (const f of [...a, ...b]) res.get(f.ot).push(f);
    }
    return res;
}

async function mensual(mesPedido) {
    const hoyMes = (await get(`SELECT strftime('%Y-%m', 'now', '-3 hours') AS m`)).m;
    const mes = mesPedido ? String(mesPedido).trim() : hoyMes;
    if (!MES.test(mes)) throw fail(400, 'El mes tiene que ser AAAA-MM.');
    const desde = `${mes}-01`, hasta = `${sumarMes(mes, 1)}-01`;

    // ── Trabajo del mes (por fecha de cierre) ──
    const trab = await trabajos(desde, hasta);
    const fact = await facturasDe(trab.map(t => t.ot));
    const lado = () => ({ ots: 0, monto: 0, facturado_en_el_mes: 0, facturado_despues: 0, sin_facturar: 0, arrastre: 0 });
    const cli = lado(), marca = lado();
    const pendientes = [];
    for (const t of trab) {
        for (const [tipo, monto, acum] of [['cliente', t.cliente_monto, cli], ['marca', t.marca_monto, marca]]) {
            if (monto <= 0) continue;
            acum.ots += 1; acum.monto += monto;
            const fs = (fact.get(t.ot) || []).filter(f => f.tipo === tipo);
            const hastaMes = fs.filter(f => f.fecha && f.fecha < hasta).reduce((s, f) => s + f.monto, 0);
            const despues = fs.filter(f => !f.fecha || f.fecha >= hasta).reduce((s, f) => s + f.monto, 0);
            if (t.arrastre && tipo === 'cliente' && !fs.length) { acum.arrastre += monto; continue; }     // facturado por fuera: se importa más adelante
            const enMes = Math.min(monto, hastaMes);
            const dsp = Math.min(monto - enMes, despues);
            const falta = Math.max(0, monto - enMes - dsp);
            acum.facturado_en_el_mes += enMes; acum.facturado_despues += dsp; acum.sin_facturar += falta;
            if (enMes < monto - 0.005) {
                const primera = fs.filter(f => f.fecha >= hasta).map(f => f.fecha).sort()[0] || null;
                pendientes.push({ ot: t.ot, tipo, cliente: t.cliente, patente: t.patente, cierre: t.cierre, monto: r2(monto), facturado_en_el_mes: r2(enMes),
                    estado: dsp > 0 && falta <= 0.005 ? 'facturada_despues' : (dsp > 0 ? 'facturada_en_parte' : 'sin_facturar'), facturada_el: primera });
            }
        }
    }
    for (const a of [cli, marca]) for (const k of Object.keys(a)) if (k !== 'ots') a[k] = r2(a[k]);

    // ── Facturado en el mes (por fecha de factura) ──
    const fm = await facturas(desde, hasta);
    const otsFm = [...new Set(fm.map(f => f.ot))];
    const cierres = new Map();
    for (let i = 0; i < otsFm.length; i += 400) {
        const trozo = otsFm.slice(i, i + 400);
        for (const r of await all(`SELECT ot, date(COALESCE(fecha_cierre, fecha_apertura), 'localtime') AS cierre FROM ordenes WHERE ot IN (${trozo.map(() => '?').join(',')})`, trozo)) cierres.set(r.ot, r.cierre);
    }
    const facturadoDe = (tipo) => {
        const r = { facturas: 0, monto: 0, de_trabajo_del_mes: 0, de_meses_anteriores: 0 };
        for (const f of fm.filter(x => x.tipo === tipo)) {
            r.facturas += 1; r.monto += f.monto;
            const c = cierres.get(f.ot);
            if (c && c >= desde && c < hasta) r.de_trabajo_del_mes += f.monto; else r.de_meses_anteriores += f.monto;
        }
        for (const k of ['monto', 'de_trabajo_del_mes', 'de_meses_anteriores']) r[k] = r2(r[k]);
        return r;
    };
    const deAnteriores = fm.filter(f => { const c = cierres.get(f.ot); return !(c && c >= desde && c < hasta); }).slice(0, LIMITE_LISTAS)
        .map(f => ({ ot: f.ot, tipo: f.tipo, numero: f.numero, fecha: f.fecha, monto: r2(f.monto), cierre: cierres.get(f.ot) || null }));

    // ── Serie de los últimos 6 meses: las dos miradas lado a lado ──
    const primero = sumarMes(mes, -5);
    const serie = [];
    const trabSerie = await trabajos(`${primero}-01`, hasta);
    const factSerie = await facturas(`${primero}-01`, hasta);
    for (let i = 0; i < 6; i++) {
        const m = sumarMes(primero, i), d1 = `${m}-01`, d2 = `${sumarMes(m, 1)}-01`;
        const t = trabSerie.filter(x => x.cierre >= d1 && x.cierre < d2);
        const f = factSerie.filter(x => x.fecha >= d1 && x.fecha < d2);
        serie.push({ mes: m, trabajo_cliente: r2(t.reduce((s, x) => s + x.cliente_monto, 0)), trabajo_marca: r2(t.reduce((s, x) => s + x.marca_monto, 0)),
            facturado_cliente: r2(f.filter(x => x.tipo === 'cliente').reduce((s, x) => s + x.monto, 0)), facturado_marca: r2(f.filter(x => x.tipo === 'marca').reduce((s, x) => s + x.monto, 0)) });
    }

    return {
        mes, desde, hasta_exclusivo: hasta,
        trabajo_del_mes: { cliente: cli, marca },
        facturado_en_el_mes: { cliente: facturadoDe('cliente'), marca: facturadoDe('marca') },
        pendientes: pendientes.slice(0, LIMITE_LISTAS), pendientes_total: pendientes.length,
        facturas_de_meses_anteriores: deAnteriores,
        serie
    };
}

module.exports = { mensual };
