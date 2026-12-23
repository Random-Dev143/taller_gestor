'use strict';
// ─── RENTABILIDAD ─────────────────────────────────────────────
// Cuánto deja cada OT: ingresos (repuestos + mano de obra − descuento, más lo que se le reclama a la fábrica por garantía)
// menos costo (el costo real FIFO de los repuestos entregados, las compras directas y las horas trabajadas al costo-hora
// configurado en Finanzas). Se puede agrupar por OT, cliente, tipo de servicio o mes. Aparte, el margen de la venta de mostrador.
const { all, get } = require('../../config/database');
const fin = require('./finanzas.service');

const r2 = fin.r2;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const AGRUPAR = ['ot', 'cliente', 'tipo', 'mes'];

async function rentabilidad({ desde, hasta, agrupar = 'ot', cliente_id, tipo } = {}) {
    if (desde && !FECHA.test(desde)) throw fin.fail(400, 'La fecha "desde" tiene que ser AAAA-MM-DD.');
    if (hasta && !FECHA.test(hasta)) throw fin.fail(400, 'La fecha "hasta" tiene que ser AAAA-MM-DD.');
    if (!AGRUPAR.includes(agrupar)) throw fin.fail(400, 'Agrupá por ot, cliente, tipo o mes.');
    const cfg = await fin.leerConfig();
    const w = [`o.ot != '0000'`, `COALESCE(o.anulada, 0) = 0`], p = [];
    if (desde) { w.push(`date(o.fecha_apertura) >= ?`); p.push(desde); }
    if (hasta) { w.push(`date(o.fecha_apertura) <= ?`); p.push(hasta); }
    if (cliente_id) { w.push(`u.cliente_id = ?`); p.push(Number(cliente_id)); }
    if (tipo) { w.push(`EXISTS (SELECT 1 FROM ot_tipos_servicio t WHERE t.ot = o.ot AND t.tipo = ?)`); p.push(String(tipo)); }
    const ots = await all(
        `SELECT o.ot, o.patente, substr(o.fecha_apertura, 1, 10) AS fecha, o.es_garantia, o.estado_actual,
                o.monto_repuestos, o.monto_mano_obra, o.monto_repuestos_garantia, o.monto_mano_obra_garantia, o.monto_descuento,
                o.tiempo_empleado_horas AS horas, u.cliente_id, COALESCE(c.nombre, 'SIN CLIENTE') AS cliente,
                (SELECT t.tipo FROM ot_tipos_servicio t WHERE t.ot = o.ot ORDER BY t.orden LIMIT 1) AS tipo_servicio,
                (SELECT COALESCE(SUM(k.costo_interno_total), 0) FROM ot_cargos k WHERE k.ot = o.ot AND k.estado IN ('parcial', 'entregado')) AS costo_cargos,
                (SELECT COALESCE(SUM(i.costo_total), 0) FROM ot_compra_items i JOIN ot_compras oc ON oc.id = i.compra_id WHERE oc.ot = o.ot AND oc.anulada_en IS NULL) AS costo_compras
         FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id
         WHERE ${w.join(' AND ')} ORDER BY o.fecha_apertura DESC LIMIT 5000`, p);

    const filas = ots.map((o) => {
        const ingreso_repuestos = r2(o.monto_repuestos + o.monto_repuestos_garantia);
        const ingreso_mano_obra = r2(o.monto_mano_obra + o.monto_mano_obra_garantia);
        const descuento = r2(o.monto_descuento || 0);
        const ingreso = r2(ingreso_repuestos + ingreso_mano_obra - descuento);
        const costo_repuestos = r2(o.costo_cargos + o.costo_compras);
        const costo_mano_obra = r2((o.horas || 0) * cfg.costo_hora);
        const costo = r2(costo_repuestos + costo_mano_obra);
        const margen = r2(ingreso - costo);
        return { ot: o.ot, fecha: o.fecha, patente: o.patente, cliente_id: o.cliente_id, cliente: o.cliente, tipo_servicio: o.tipo_servicio || 'Sin tipo', es_garantia: !!o.es_garantia,
            estado: o.estado_actual, horas: r2(o.horas || 0), ingreso_repuestos, ingreso_mano_obra, descuento, ingreso, costo_repuestos, costo_mano_obra, costo, margen,
            margen_pct: ingreso > 0 ? r2(margen / ingreso * 100) : null };
    });

    const clave = { ot: (f) => f.ot, cliente: (f) => String(f.cliente_id ?? 0), tipo: (f) => f.tipo_servicio, mes: (f) => f.fecha.slice(0, 7) }[agrupar];
    const etiqueta = { ot: (f) => `OT ${f.ot} · ${f.patente}`, cliente: (f) => f.cliente, tipo: (f) => f.tipo_servicio, mes: (f) => f.fecha.slice(0, 7) }[agrupar];
    const grupos = new Map();
    for (const f of filas) {
        const k = clave(f);
        const g = grupos.get(k) || { clave: k, etiqueta: etiqueta(f), ots: 0, horas: 0, ingreso: 0, costo_repuestos: 0, costo_mano_obra: 0, costo: 0, margen: 0 };
        g.ots += 1; g.horas = r2(g.horas + f.horas); g.ingreso = r2(g.ingreso + f.ingreso); g.costo_repuestos = r2(g.costo_repuestos + f.costo_repuestos);
        g.costo_mano_obra = r2(g.costo_mano_obra + f.costo_mano_obra); g.costo = r2(g.costo + f.costo); g.margen = r2(g.margen + f.margen);
        grupos.set(k, g);
    }
    const lista = [...grupos.values()].map((g) => ({ ...g, margen_pct: g.ingreso > 0 ? r2(g.margen / g.ingreso * 100) : null }));
    lista.sort(agrupar === 'mes' ? (a, b) => a.clave.localeCompare(b.clave) : (a, b) => b.margen - a.margen);

    const sum = (k) => r2(filas.reduce((s, f) => s + f[k], 0));
    const totales = { ots: filas.length, ingreso: sum('ingreso'), costo_repuestos: sum('costo_repuestos'), costo_mano_obra: sum('costo_mano_obra'), costo: sum('costo'), margen: sum('margen') };
    totales.margen_pct = totales.ingreso > 0 ? r2(totales.margen / totales.ingreso * 100) : null;

    const mw = [`estado = 'emitida'`], mp = [];
    if (desde) { mw.push('fecha >= ?'); mp.push(desde); }
    if (hasta) { mw.push('fecha <= ?'); mp.push(hasta); }
    if (cliente_id) { mw.push('cliente_id = ?'); mp.push(Number(cliente_id)); }
    const m = await get(`SELECT COUNT(*) AS ventas, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(costo_total), 0) AS costo FROM fin_mostrador WHERE ${mw.join(' AND ')}`, mp);
    const mostrador = { ventas: m.ventas, total: r2(m.total), costo: r2(m.costo), margen: r2(m.total - m.costo) };

    return { agrupar, costo_hora: cfg.costo_hora, aviso_costo_hora: cfg.costo_hora > 0 ? null : 'No cargaste el costo de la hora de mano de obra (Finanzas › Configuración): el margen de la mano de obra se ve completo.',
        grupos: lista, totales, mostrador, detalle: agrupar === 'ot' ? filas : filas.slice(0, 500) };
}

module.exports = { rentabilidad, AGRUPAR };
