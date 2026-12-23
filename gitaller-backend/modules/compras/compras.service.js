'use strict';
// ─── COMPRAS: comprobantes de proveedores, cuentas a pagar y órdenes de pago ───
// Un comprobante de compra se carga con su IVA discriminado por alícuota (entra al Libro IVA compras en el mes de imputación) y suma a la
// deuda con el proveedor. Las órdenes de pago se imputan a los comprobantes (a los que vencen antes primero); lo que sobra queda como anticipo.
const { run, all, get, withTransaction } = require('../../db/connection');
const conta = require('../contabilidad/contabilidad.service');

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const txt = (v) => (v === undefined || v === null ? '' : String(v).trim());
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status }, extra);
const nombreDe = (u) => u?.nombre_completo || u?.email || '';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const hoyAr = async () => (await get(`SELECT date('now', '-3 hours') AS d`)).d;

const TIPOS = {
    FA: 'Factura A', FB: 'Factura B', FC: 'Factura C', NCA: 'Nota de crédito A', NCB: 'Nota de crédito B', NCC: 'Nota de crédito C',
    NDA: 'Nota de débito A', NDB: 'Nota de débito B', NDC: 'Nota de débito C', R: 'Recibo / ticket / otro'
};
const ES_CREDITO = (t) => t.startsWith('NC');
const SIN_IVA = ['FC', 'NCC', 'NDC', 'R'];
const MEDIOS = ['efectivo', 'transferencia', 'cheque_propio', 'cheque_tercero', 'otro'];
const SQL_APLICADO = `COALESCE((SELECT SUM(i.importe) FROM fin_compra_imputaciones i WHERE i.compra_id = c.id AND i.anulada = 0), 0)`;
const SQL_APLICADO_NC = `COALESCE((SELECT SUM(i.importe) FROM fin_compra_imputaciones i WHERE i.origen = 'nc' AND i.origen_id = c.id AND i.anulada = 0), 0)`;
const saldoDe = (c) => (ES_CREDITO(c.tipo) ? r2(c.total - c.aplicado_nc) : r2(c.total - c.aplicado));
const SEL = `c.*, ${SQL_APLICADO} AS aplicado, ${SQL_APLICADO_NC} AS aplicado_nc`;
const conSaldo = (c) => ({ ...c, nombre_tipo: TIPOS[c.tipo], saldo: c.estado === 'emitido' ? saldoDe(c) : 0 });

async function resolverProveedor(id) {
    const p = await get(`SELECT * FROM repuestos_proveedores WHERE id = ?`, [Number(id)]);
    if (!p) throw fail(400, 'Elegí un proveedor existente (se crea desde Repuestos → Recepciones o desde el botón «Nuevo proveedor»).');
    return p;
}

// ───────────────────────── Comprobantes de compra ─────────────────────────

async function crearCompra(d = {}, usuario) {
    const tipo = txt(d.tipo);
    if (!TIPOS[tipo]) throw fail(400, 'Tipo de comprobante inválido.');
    const prov = await resolverProveedor(d.proveedor_id);
    const numero = txt(d.numero_texto);
    if (!numero || numero.length > 40) throw fail(400, 'Indicá el número del comprobante (hasta 40 caracteres).');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    const imputacion = txt(d.fecha_imputacion) || fecha;
    const venc = txt(d.vencimiento) || fecha;
    if (!FECHA.test(imputacion) || !FECHA.test(venc)) throw fail(400, 'Las fechas tienen que ser AAAA-MM-DD.');
    await conta.exigirPeriodoAbierto(fecha);
    await conta.exigirPeriodoAbierto(imputacion);

    const importe = (k) => { const n = r2(Number(d[k] || 0)); if (!Number.isFinite(n) || n < 0 || n > 1e11) throw fail(400, `El importe «${k}» no es válido.`); return n; };
    let ali = [], neto = 0, iva = 0, no_gravado = importe('no_gravado');
    if (SIN_IVA.includes(tipo)) {
        neto = importe('neto');
        if (tipo === 'R') { no_gravado = r2(no_gravado + neto); neto = 0; }
    } else {
        if (!Array.isArray(d.alicuotas) || !d.alicuotas.length) { if (no_gravado === 0) throw fail(400, 'Cargá el neto gravado con su alícuota de IVA, o un importe no gravado.'); }
        for (const a of d.alicuotas || []) {
            const al = Number(a.alicuota), n = r2(Number(a.neto));
            if (!Number.isFinite(al) || al < 0 || al > 100 || !(n >= 0)) throw fail(400, 'Cada alícuota necesita un porcentaje (0 a 100) y un neto.');
            const i = a.iva !== undefined && a.iva !== '' && a.iva !== null ? r2(Number(a.iva)) : r2(n * al / 100);
            if (Math.abs(i - r2(n * al / 100)) > 1) throw fail(400, `El IVA de ${al} % no coincide con el neto (esperado ${r2(n * al / 100)}).`);
            ali.push({ alicuota: al, neto: n, iva: i }); neto = r2(neto + n); iva = r2(iva + i);
        }
    }
    const perc_iva = importe('perc_iva'), perc_iibb = importe('perc_iibb'), otros = importe('otros_tributos');
    const total = r2(neto + iva + no_gravado + perc_iva + perc_iibb + otros);
    if (!(total > 0)) throw fail(400, 'El total tiene que ser mayor a 0.');
    if (d.total !== undefined && d.total !== '' && Math.abs(r2(Number(d.total)) - total) > 0.05) throw fail(400, `El total cargado (${d.total}) no coincide con la suma de los importes (${total}).`);

    let cuenta = null;
    if (d.cuenta_id) { cuenta = await get(`SELECT * FROM con_cuentas WHERE id = ?`, [Number(d.cuenta_id)]); if (!cuenta || !cuenta.imputable || !cuenta.activa) throw fail(400, 'La cuenta de gasto no existe o no admite movimientos.'); }
    let asoc = null;
    if (d.comprobante_asoc_id) {
        asoc = await get(`SELECT ${SEL} FROM fin_compras c WHERE c.id = ?`, [Number(d.comprobante_asoc_id)]);
        if (!asoc || asoc.estado !== 'emitido' || asoc.proveedor_id !== prov.id) throw fail(400, 'El comprobante que corrige tiene que ser de este proveedor y estar vigente.');
        if (ES_CREDITO(asoc.tipo)) throw fail(400, 'Una nota de crédito no puede corregir a otra nota de crédito.');
    }
    if (ES_CREDITO(tipo) && d.comprobante_asoc_id && total > saldoDe(asoc) + 0.005) throw fail(400, `La nota de crédito (${total}) supera el saldo del comprobante que corrige (${saldoDe(asoc)}).`);
    if (d.recepcion_id && !(await get(`SELECT 1 AS x FROM repuestos_recepciones WHERE id = ?`, [Number(d.recepcion_id)]))) throw fail(400, 'La recepción no existe.');

    try {
        return await withTransaction(async () => {
            const r = await run(`INSERT INTO fin_compras (tipo, proveedor_id, proveedor_nombre, cuit, numero_texto, fecha, fecha_imputacion, vencimiento, neto, iva, no_gravado, perc_iva, perc_iibb, otros_tributos, total,
                cuenta_id, comprobante_asoc_id, recepcion_id, observaciones, creado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                [tipo, prov.id, prov.nombre, prov.cuit || '', numero, fecha, imputacion, venc, neto, iva, no_gravado, perc_iva, perc_iibb, otros, total, cuenta?.id || null, asoc?.id || null, d.recepcion_id ? Number(d.recepcion_id) : null, txt(d.observaciones), nombreDe(usuario)]);
            for (const a of ali) await run(`INSERT INTO fin_compra_alicuotas (compra_id, alicuota, neto, iva) VALUES (?, ?, ?, ?)`, [r.lastID, a.alicuota, a.neto, a.iva]);
            if (ES_CREDITO(tipo) && asoc) await run(`INSERT INTO fin_compra_imputaciones (compra_id, origen, origen_id, importe) VALUES (?, 'nc', ?, ?)`, [asoc.id, r.lastID, Math.min(total, saldoDe(asoc))]);
            return r.lastID;
        }).then(obtenerCompra);
    } catch (e) {
        if (/UNIQUE/i.test(e.message || '')) throw fail(409, `Ya cargaste ${TIPOS[tipo]} ${numero} de ${prov.nombre}.`);
        throw e;
    }
}

async function obtenerCompra(id) {
    const c = await get(`SELECT ${SEL} FROM fin_compras c WHERE c.id = ?`, [id]);
    if (!c) throw fail(404, 'No existe ese comprobante de compra.');
    const out = conSaldo(c);
    out.alicuotas = await all(`SELECT alicuota, neto, iva FROM fin_compra_alicuotas WHERE compra_id = ? ORDER BY alicuota`, [id]);
    out.imputaciones = await all(`SELECT * FROM fin_compra_imputaciones WHERE compra_id = ? AND anulada = 0 ORDER BY id`, [id]);
    return out;
}

async function listarCompras({ q = '', proveedor_id = '', estado = '', desde = '', hasta = '', pendientes = '', limite = 200 } = {}) {
    const cond = ['1=1']; const p = [];
    if (proveedor_id) { cond.push('c.proveedor_id = ?'); p.push(Number(proveedor_id)); }
    if (estado) { cond.push('c.estado = ?'); p.push(estado); }
    if (FECHA.test(desde)) { cond.push('c.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('c.fecha <= ?'); p.push(hasta); }
    const t = txt(q).toLowerCase();
    if (t) { cond.push(`(LOWER(c.proveedor_nombre) LIKE ? OR LOWER(c.numero_texto) LIKE ? OR c.cuit LIKE ?)`); const l = `%${t.replace(/[\\%_]/g, (x) => '\\' + x)}%`; p.push(l, l, l); }
    if (pendientes) cond.push(`c.estado = 'emitido' AND c.tipo NOT LIKE 'NC%' AND c.total - ${SQL_APLICADO} > 0.004`);
    const lim = Math.min(Math.max(parseInt(limite, 10) || 200, 1), 1000);
    return (await all(`SELECT ${SEL} FROM fin_compras c WHERE ${cond.join(' AND ')} ORDER BY c.fecha DESC, c.id DESC LIMIT ${lim}`, p)).map(conSaldo);
}

async function anularCompra(id, d = {}, usuario) {
    const c = await get(`SELECT ${SEL} FROM fin_compras c WHERE c.id = ?`, [id]);
    if (!c) throw fail(404, 'No existe ese comprobante de compra.');
    if (c.estado === 'anulado') throw fail(409, 'Ya está anulado.');
    const motivo = txt(d.motivo);
    if (!motivo) throw fail(400, 'Anular un comprobante necesita el motivo.');
    await conta.exigirPeriodoAbierto(c.fecha);
    if (await get(`SELECT 1 AS x FROM fin_compra_imputaciones WHERE compra_id = ? AND origen = 'pago' AND anulada = 0 LIMIT 1`, [id])) throw fail(409, 'Tiene pagos imputados: primero anulá esos pagos.');
    if (await get(`SELECT 1 AS x FROM fin_compras WHERE comprobante_asoc_id = ? AND estado = 'emitido' LIMIT 1`, [id])) throw fail(409, 'Tiene notas emitidas que lo corrigen.');
    await withTransaction(async () => {
        await run(`UPDATE fin_compra_imputaciones SET anulada = 1 WHERE compra_id = ? OR (origen = 'nc' AND origen_id = ?)`, [id, id]);
        await run(`UPDATE fin_compras SET estado = 'anulado', anulado_por = ?, anulado_en = CURRENT_TIMESTAMP, anulado_motivo = ? WHERE id = ?`, [nombreDe(usuario), motivo, id]);
    });
    return obtenerCompra(id);
}

// ───────────────────────── Pagos a proveedores ─────────────────────────

const abiertas = (proveedorId) => all(`SELECT ${SEL} FROM fin_compras c WHERE c.proveedor_id = ? AND c.estado = 'emitido' AND c.tipo NOT LIKE 'NC%' AND c.total - ${SQL_APLICADO} > 0.004 ORDER BY COALESCE(c.vencimiento, c.fecha), c.id`, [proveedorId]);

async function crearPago(d = {}, usuario) {
    if (!usuario?.id) throw fail(401, 'Hace falta un usuario autenticado.');
    const prov = await resolverProveedor(d.proveedor_id);
    const importe = r2(Number(d.importe));
    if (!(importe > 0) || importe > 1e11) throw fail(400, 'El importe tiene que ser mayor a 0.');
    const retenciones = r2(Number(d.retenciones || 0));
    if (!(retenciones >= 0) || retenciones >= importe) throw fail(400, 'Las retenciones tienen que ser menores al importe.');
    const desembolso = r2(importe - retenciones);
    const medio = txt(d.medio) || 'efectivo';
    if (!MEDIOS.includes(medio)) throw fail(400, 'Medio de pago inválido.');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    await conta.exigirPeriodoAbierto(fecha);

    let tes = null;
    if (d.tesoreria_id) {
        tes = await get(`SELECT * FROM fin_tesorerias WHERE id = ? AND activa = 1`, [Number(d.tesoreria_id)]);
        if (!tes) throw fail(400, 'La caja o el banco elegido no existe o está inactivo.');
    }
    if (medio === 'cheque_propio' && (!tes || tes.tipo !== 'banco')) throw fail(400, 'Un cheque propio sale de una cuenta bancaria: elegí el banco.');
    if (medio === 'transferencia' && tes && tes.tipo !== 'banco') throw fail(400, 'Una transferencia sale de una cuenta bancaria.');
    let chequePropio = null, chequeTercero = null;
    if (medio === 'cheque_propio') {
        const ch = d.cheque || {};
        if (!txt(ch.numero)) throw fail(400, 'Cargá el número del cheque.');
        chequePropio = { numero: txt(ch.numero), banco: txt(ch.banco) || tes.nombre, fecha_pago: FECHA.test(txt(ch.fecha_pago)) ? txt(ch.fecha_pago) : fecha };
    }
    if (medio === 'cheque_tercero') {
        chequeTercero = await get(`SELECT * FROM fin_cheques WHERE id = ? AND tipo = 'recibido' AND estado = 'cartera'`, [Number(d.cheque_id)]);
        if (!chequeTercero) throw fail(400, 'Elegí un cheque que esté en cartera.');
        if (Math.abs(chequeTercero.importe - desembolso) > 0.005) throw fail(400, `El cheque es de $ ${chequeTercero.importe} y lo que se entrega es $ ${desembolso} (importe menos retenciones).`);
    }

    // Una caja de efectivo no puede quedar en negativo: si el pago sale de ahí, tiene que alcanzar el efectivo
    if ((medio === 'efectivo' || medio === 'otro') && (!tes || tes.tipo === 'caja')) {
        await conta.sincronizar();
        const cuentaId = tes ? tes.cuenta_id : (await conta.cuentaPorRol('caja')).id;
        const saldo = (await get(`SELECT COALESCE(SUM(l.debe - l.haber), 0) AS s FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id WHERE l.cuenta_id = ? AND a.fecha <= ?`, [cuentaId, fecha])).s;
        if (r2(saldo) < desembolso - 0.004) throw fail(409, `La caja tiene $ ${r2(saldo)} al ${fecha}: no alcanza para pagar $ ${desembolso} en efectivo. Cargá antes el ingreso a la caja o pagá por transferencia o cheque.`);
    }

    try {
        return await withTransaction(async () => {
            const ab = await abiertas(prov.id);
            const imputar = [];
            if (Array.isArray(d.imputaciones) && d.imputaciones.length) {
                const vistos = new Set();
                for (const i of d.imputaciones) {
                    const cid = Number(i.compra_id), imp = r2(Number(i.importe)); const a = ab.find((x) => x.id === cid);
                    if (!a) throw fail(400, `El comprobante ${cid} no está abierto para este proveedor.`);
                    if (vistos.has(cid)) throw fail(400, 'Hay un comprobante repetido en la imputación.');
                    vistos.add(cid);
                    if (!(imp > 0) || imp > saldoDe(a) + 0.005) throw fail(400, `El importe imputado al comprobante ${cid} supera su saldo (${saldoDe(a)}).`);
                    imputar.push({ compra_id: cid, importe: Math.min(imp, saldoDe(a)) });
                }
            } else if (d.auto !== false) {
                let resto = importe;
                for (const a of ab) { if (resto <= 0.004) break; const t = r2(Math.min(resto, saldoDe(a))); imputar.push({ compra_id: a.id, importe: t }); resto = r2(resto - t); }
            }
            if (r2(imputar.reduce((s, x) => s + x.importe, 0)) > importe + 0.005) throw fail(400, 'Lo imputado supera el importe pagado.');
            const sig = (await get(`SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM fin_pagos`)).n;
            const r = await run(`INSERT INTO fin_pagos (numero, fecha, proveedor_id, proveedor_nombre, medio, importe, retenciones, tesoreria_id, referencia, observaciones, creado_por) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
                [sig, fecha, prov.id, prov.nombre, medio, importe, retenciones, tes?.id || null, txt(d.referencia).slice(0, 80), txt(d.observaciones), nombreDe(usuario)]);
            for (const i of imputar) await run(`INSERT INTO fin_compra_imputaciones (compra_id, origen, origen_id, importe) VALUES (?, 'pago', ?, ?)`, [i.compra_id, r.lastID, i.importe]);
            if (chequePropio) await run(`INSERT INTO fin_cheques (tipo, numero, banco, librador, importe, fecha_emision, fecha_pago, estado, pago_id, tesoreria_id, fecha_estado) VALUES ('emitido', ?, ?, 'Propio', ?, ?, ?, 'pendiente', ?, ?, ?)`,
                [chequePropio.numero, chequePropio.banco, desembolso, fecha, chequePropio.fecha_pago, r.lastID, tes.id, fecha]);
            if (chequeTercero) await run(`UPDATE fin_cheques SET estado = 'endosado', pago_id = ?, fecha_estado = ? WHERE id = ?`, [r.lastID, fecha, chequeTercero.id]);
            return r.lastID;
        }).then(obtenerPago);
    } catch (e) {
        if (/UNIQUE/i.test(e.message || '')) throw fail(409, 'Ya existe un cheque con ese número y banco.');
        throw e;
    }
}

async function obtenerPago(id) {
    const p = await get(`SELECT * FROM fin_pagos WHERE id = ?`, [id]);
    if (!p) throw fail(404, 'No existe ese pago.');
    p.imputaciones = await all(`SELECT i.id, i.compra_id, i.importe, i.anulada, c.tipo, c.numero_texto, c.fecha FROM fin_compra_imputaciones i JOIN fin_compras c ON c.id = i.compra_id WHERE i.origen = 'pago' AND i.origen_id = ? ORDER BY i.id`, [id]);
    p.imputado = r2(p.imputaciones.filter((i) => !i.anulada).reduce((s, i) => s + i.importe, 0));
    p.anticipo = r2(p.importe - p.imputado);
    p.numero_mostrar = `OP-${String(p.numero).padStart(8, '0')}`;
    p.cheque = (await get(`SELECT * FROM fin_cheques WHERE pago_id = ? ORDER BY id DESC LIMIT 1`, [id])) || null;
    return p;
}

async function listarPagos({ q = '', proveedor_id = '', desde = '', hasta = '', limite = 200 } = {}) {
    const cond = ['1=1']; const p = [];
    if (proveedor_id) { cond.push('proveedor_id = ?'); p.push(Number(proveedor_id)); }
    if (FECHA.test(desde)) { cond.push('fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('fecha <= ?'); p.push(hasta); }
    const t = txt(q).toLowerCase();
    if (t) { cond.push(`(LOWER(proveedor_nombre) LIKE ? OR LOWER(referencia) LIKE ?)`); p.push(`%${t}%`, `%${t}%`); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 200, 1), 1000);
    return (await all(`SELECT * FROM fin_pagos WHERE ${cond.join(' AND ')} ORDER BY fecha DESC, id DESC LIMIT ${lim}`, p)).map((x) => ({ ...x, numero_mostrar: `OP-${String(x.numero).padStart(8, '0')}` }));
}

async function anularPago(id, d = {}, usuario) {
    const p = await get(`SELECT * FROM fin_pagos WHERE id = ?`, [id]);
    if (!p) throw fail(404, 'No existe ese pago.');
    if (p.estado === 'anulado') throw fail(409, 'Ya está anulado.');
    const motivo = txt(d.motivo);
    if (!motivo) throw fail(400, 'Anular un pago necesita el motivo.');
    await conta.exigirPeriodoAbierto(p.fecha);
    const ch = await get(`SELECT * FROM fin_cheques WHERE pago_id = ?`, [id]);
    if (ch?.tipo === 'emitido' && ch.estado === 'debitado') throw fail(409, 'El cheque ya fue debitado del banco: no se puede anular el pago.');
    await withTransaction(async () => {
        await run(`UPDATE fin_compra_imputaciones SET anulada = 1 WHERE origen = 'pago' AND origen_id = ?`, [id]);
        if (ch?.tipo === 'emitido') await run(`UPDATE fin_cheques SET estado = 'anulado', fecha_estado = date('now','-3 hours') WHERE id = ?`, [ch.id]);
        if (ch?.tipo === 'recibido') await run(`UPDATE fin_cheques SET estado = 'cartera', pago_id = NULL WHERE id = ?`, [ch.id]);   // el cheque de terceros vuelve a la cartera
        await run(`UPDATE fin_pagos SET estado = 'anulado', anulado_por = ?, anulado_en = CURRENT_TIMESTAMP, anulado_motivo = ? WHERE id = ?`, [nombreDe(usuario), motivo, id]);
    });
    return obtenerPago(id);
}

// ───────────────────────── Cuenta corriente de proveedores ─────────────────────────

const BUCKETS = [{ id: 'a_vencer', t: 'A vencer', desde: -99999, hasta: 0 }, { id: 'd1_30', t: '1 a 30 días', desde: 1, hasta: 30 }, { id: 'd31_60', t: '31 a 60 días', desde: 31, hasta: 60 }, { id: 'd61_90', t: '61 a 90 días', desde: 61, hasta: 90 }, { id: 'd90_mas', t: 'Más de 90 días', desde: 91, hasta: 99999 }];
const diasEntre = async (a, b) => (await get(`SELECT CAST(julianday(?) - julianday(?) AS INTEGER) AS n`, [a, b])).n;

async function saldoProveedor(id) {
    const c = (await get(`SELECT COALESCE(SUM(CASE WHEN tipo LIKE 'NC%' THEN -total ELSE total END), 0) AS s FROM fin_compras WHERE proveedor_id = ? AND estado = 'emitido'`, [id])).s;
    const p = (await get(`SELECT COALESCE(SUM(importe), 0) AS s FROM fin_pagos WHERE proveedor_id = ? AND estado = 'registrado'`, [id])).s;
    return r2(c - p);
}

async function cuentaProveedor(id) {
    const prov = await get(`SELECT * FROM repuestos_proveedores WHERE id = ?`, [id]);
    if (!prov) throw fail(404, 'El proveedor no existe.');
    const comp = await all(`SELECT id, tipo, numero_texto, fecha, total FROM fin_compras WHERE proveedor_id = ? AND estado = 'emitido' ORDER BY fecha, id`, [id]);
    const pagos = await all(`SELECT id, numero, fecha, importe, medio, referencia FROM fin_pagos WHERE proveedor_id = ? AND estado = 'registrado' ORDER BY fecha, id`, [id]);
    const movs = [
        ...comp.map((c) => ({ clase: 'compra', id: c.id, fecha: c.fecha, orden: 0, detalle: `${TIPOS[c.tipo]} ${c.numero_texto}`, debe: ES_CREDITO(c.tipo) ? c.total : 0, haber: ES_CREDITO(c.tipo) ? 0 : c.total })),
        ...pagos.map((p) => ({ clase: 'pago', id: p.id, fecha: p.fecha, orden: 1, detalle: `Orden de pago OP-${String(p.numero).padStart(8, '0')} · ${p.medio}${p.referencia ? ' · ' + p.referencia : ''}`, debe: p.importe, haber: 0 }))
    ].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.orden - b.orden || a.id - b.id));
    let saldo = 0; for (const m of movs) { saldo = r2(saldo + m.haber - m.debe); m.saldo = saldo; }   // saldo positivo = le debemos
    const hoy = await hoyAr(); const ab = await abiertas(id);
    const buckets = BUCKETS.map((b) => ({ id: b.id, t: b.t, importe: 0 }));
    for (const c of ab) { const dias = await diasEntre(hoy, c.vencimiento || c.fecha); c.dias_atraso = Math.max(0, dias); const k = BUCKETS.findIndex((x) => dias >= x.desde && dias <= x.hasta); buckets[k].importe = r2(buckets[k].importe + saldoDe(c)); }
    return { proveedor: prov, saldo, movimientos: movs, abiertos: ab.map(conSaldo), antiguedad: buckets, anticipo: r2(Math.max(0, -saldo)) };
}

// Agenda de pagos: lo que hay que pagar, ordenado por vencimiento.
async function agendaPagos({ dias = 30 } = {}) {
    const hoy = await hoyAr();
    const hasta = (await get(`SELECT date(?, ?) AS d`, [hoy, `${Math.min(Math.max(parseInt(dias, 10) || 30, 0), 365)} days`])).d;
    const filas = (await all(`SELECT ${SEL} FROM fin_compras c WHERE c.estado = 'emitido' AND c.tipo NOT LIKE 'NC%' AND c.total - ${SQL_APLICADO} > 0.004 AND COALESCE(c.vencimiento, c.fecha) <= ? ORDER BY COALESCE(c.vencimiento, c.fecha), c.id`, [hasta])).map(conSaldo);
    for (const f of filas) f.dias_atraso = Math.max(0, await diasEntre(hoy, f.vencimiento || f.fecha));
    return filas;
}

async function resumenCompras() {
    const hoy = await hoyAr(); const mes = hoy.slice(0, 7);
    const ab = (await all(`SELECT ${SEL} FROM fin_compras c WHERE c.estado = 'emitido' AND c.tipo NOT LIKE 'NC%' AND c.total - ${SQL_APLICADO} > 0.004`)).map(conSaldo);
    let por_pagar = 0, vencido = 0, vence_7d = 0;
    const en7 = (await get(`SELECT date(?, '7 days') AS d`, [hoy])).d;
    for (const c of ab) { por_pagar += c.saldo; const v = c.vencimiento || c.fecha; if (v < hoy) vencido += c.saldo; else if (v <= en7) vence_7d += c.saldo; }
    const comprado = (await get(`SELECT COALESCE(SUM(CASE WHEN tipo LIKE 'NC%' THEN -total ELSE total END), 0) AS n FROM fin_compras WHERE estado = 'emitido' AND substr(fecha, 1, 7) = ?`, [mes])).n;
    const pagado = (await get(`SELECT COALESCE(SUM(importe), 0) AS n FROM fin_pagos WHERE estado = 'registrado' AND substr(fecha, 1, 7) = ?`, [mes])).n;
    return { por_pagar: r2(por_pagar), vencido: r2(vencido), vence_7d: r2(vence_7d), comprado_mes: r2(comprado), pagado_mes: r2(pagado), mes };
}

async function proveedoresConSaldo() {
    const ids = await all(`SELECT DISTINCT proveedor_id AS id FROM fin_compras WHERE estado = 'emitido' UNION SELECT DISTINCT proveedor_id FROM fin_pagos WHERE estado = 'registrado'`);
    const out = [];
    for (const { id } of ids) { const s = await saldoProveedor(id); if (Math.abs(s) < 0.005) continue; const p = await get(`SELECT nombre, cuit FROM repuestos_proveedores WHERE id = ?`, [id]); out.push({ proveedor_id: id, nombre: p.nombre, cuit: p.cuit, saldo: s }); }
    return out.sort((a, b) => b.saldo - a.saldo);
}

module.exports = { TIPOS, MEDIOS, crearCompra, obtenerCompra, listarCompras, anularCompra, crearPago, obtenerPago, listarPagos, anularPago, cuentaProveedor, agendaPagos, resumenCompras, proveedoresConSaldo, saldoProveedor };
