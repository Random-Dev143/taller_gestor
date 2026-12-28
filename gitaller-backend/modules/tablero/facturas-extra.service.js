'use strict';
// Facturas ADICIONALES de una OT. La principal vive en ot_facturacion (la que habilita la entrega); acá van las demás:
//   · tipo 'cliente': otra factura al dueño (cuando pide que le facturen por partes). Entra a la cuenta corriente como comprobante propio.
//   · tipo 'marca': la factura que se emite a la marca por el claim de garantía / PDI. No es del cliente: no toca su cuenta corriente.
//     Su monto es lo que pagó la marca; se refleja en el reclamo (factura de la marca y monto pagado) para comparar con lo reclamado.
const { run, all, get } = require('../../config/database');
const finanzas = require('../finanzas/finanzas.service');
const configModulos = require('../../services/config-modulos');
const sincronizar = (o) => require('./tablero.service').sincronizar(o);   // perezoso: tablero.service también usa este módulo
const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => String(v ?? '').trim();
const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || '';
const r2 = (n) => Math.round(n * 100) / 100;

async function listar(ots) {
    const lista = [...new Set((ots || []).map(String))];
    const res = new Map(lista.map(ot => [ot, []]));
    for (let i = 0; i < lista.length; i += 400) {
        const trozo = lista.slice(i, i + 400);
        const filas = await all(`SELECT id, ot, tipo, numero, monto_neto, concepto, fecha_factura, creado_por, creado_en FROM ot_facturas
                                 WHERE anulada_en IS NULL AND ot IN (${trozo.map(() => '?').join(',')}) ORDER BY id`, trozo);
        for (const f of filas) res.get(f.ot).push(f);
    }
    return res;
}

// Mantiene el reclamo al día con las facturas de la marca: números separados por coma y monto pagado = suma de los montos cargados.
async function reflejarEnReclamo(ot, usuario) {
    const marca = await all(`SELECT numero, monto_neto FROM ot_facturas WHERE ot = ? AND tipo = 'marca' AND anulada_en IS NULL ORDER BY id`, [ot]);
    const numeros = marca.map(m => m.numero).join(', ').slice(0, 200) || null;
    const conMonto = marca.filter(m => m.monto_neto !== null && m.monto_neto !== undefined);
    const pagado = conMonto.length ? r2(conMonto.reduce((a, m) => a + Number(m.monto_neto), 0)) : null;
    if (marca.length) await run(`UPDATE garantias_reclamos SET rechazo_causa = NULL, rechazo_en = NULL, rechazo_por = NULL WHERE ot = ?`, [ot]);
    await run(`INSERT INTO garantias_reclamos (ot, factura_marca, monto_pagado, actualizado_por, actualizado_en) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
               ON CONFLICT(ot) DO UPDATE SET factura_marca = excluded.factura_marca, monto_pagado = excluded.monto_pagado,
                   actualizado_por = excluded.actualizado_por, actualizado_en = CURRENT_TIMESTAMP`, [ot, numeros, pagado, nombreUsuario(usuario)]);
}

async function agregar(ot, { tipo, numero, monto_neto, concepto, fecha_factura } = {}, usuario) {
    const fecha = await require('./tablero.service').fechaDeFactura(fecha_factura);
    const o = await get(`SELECT ot, COALESCE(controlada,0) AS controlada, COALESCE(anulada,0) AS anulada, COALESCE(es_garantia,0) AS es_garantia FROM ordenes WHERE ot = ?`, [String(ot)]);
    if (!o) throw fail(404, 'La OT no existe.');
    if (o.anulada) throw fail(409, 'La OT está anulada.');
    if (!o.controlada) throw fail(409, 'La OT todavía no fue controlada: no se pueden cargar facturas.');
    const t = txt(tipo) || 'cliente';
    if (!['cliente', 'marca'].includes(t)) throw fail(400, 'El tipo de factura tiene que ser «cliente» o «marca».');
    const nro = txt(numero);
    if (!nro || nro.length > 40) throw fail(400, 'Ingresá el número de factura (hasta 40 caracteres).');
    let neto = null;
    if (monto_neto !== undefined && monto_neto !== null && txt(monto_neto) !== '') {
        neto = Number(String(monto_neto).replace(',', '.'));
        if (!Number.isFinite(neto) || neto < 0 || neto > 1e10) throw fail(400, 'El monto tiene que ser un número mayor o igual a 0 (sin IVA).');
        neto = r2(neto);
    }
    if (t === 'cliente') {
        if (neto === null || neto <= 0) throw fail(400, 'Indicá el monto de la factura al cliente (sin IVA).');
        const principal = await get(`SELECT factura_nro FROM ot_facturacion WHERE ot = ?`, [o.ot]);
        if (!principal || !principal.factura_nro) throw fail(409, 'Primero cargá la factura principal de la OT; las demás se agregan después.');
    } else {
        const e = await get(`SELECT 1 AS x FROM garantias_reclamos WHERE ot = ?`, [o.ot]);
        const garantia = o.es_garantia || e || (await require('../../services/reclamable').estados([o.ot])).get(o.ot).reclamable
            || (await get(`SELECT 1 AS x FROM ot_tipos_servicio WHERE ot = ? AND tipo IN ('pre_entrega_fabrica','reparacion_garantia','chapa_garantia')`, [o.ot]));
        if (!garantia) throw fail(409, 'Esta OT no es de garantía ni de PDI: no hay factura a la marca.');
    }
    const quien = nombreUsuario(usuario);
    const r = await run(`INSERT INTO ot_facturas (ot, tipo, numero, monto_neto, concepto, creado_por, fecha_factura) VALUES (?, ?, ?, ?, ?, ?, ?)`, [o.ot, t, nro, neto, txt(concepto).slice(0, 120), quien, fecha]);
    if (t === 'cliente') {
        try { if ((await configModulos.leer()).contabilidad_activa) await finanzas.registrarFacturaExtraOt({ ot: o.ot, id: r.lastID, factura_nro: nro, neto }, usuario); }
        catch (e) { console.error('⚠️ finanzas: no se registró la factura adicional de la OT', o.ot, e.message); }
    } else await reflejarEnReclamo(o.ot, usuario);
    await sincronizar({ usuario: quien, origen: 'manual', causa: `Factura ${nro} (${t === 'marca' ? 'a la marca' : 'al cliente'}) agregada a la OT ${o.ot}` });
    return { status: 'Factura agregada', id: r.lastID };
}

async function quitar(ot, id, usuario) {
    const f = await get(`SELECT id, ot, tipo, numero FROM ot_facturas WHERE id = ? AND ot = ? AND anulada_en IS NULL`, [Number(id), String(ot)]);
    if (!f) throw fail(404, 'La factura no existe.');
    if (f.tipo === 'cliente' && (await configModulos.leer()).contabilidad_activa) await finanzas.quitarFacturaExtraOt(f.ot, f.id, usuario);   // 409 si ya tiene cobranzas imputadas
    await run(`UPDATE ot_facturas SET anulada_en = CURRENT_TIMESTAMP WHERE id = ?`, [f.id]);
    if (f.tipo === 'marca') await reflejarEnReclamo(f.ot, usuario);
    await sincronizar({ usuario: nombreUsuario(usuario), origen: 'manual', causa: `Factura ${f.numero} quitada de la OT ${f.ot}` });
    return { status: 'Factura quitada' };
}

module.exports = { listar, agregar, quitar };
