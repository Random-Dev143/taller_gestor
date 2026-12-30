'use strict';
// ─── FACTURACIÓN: IMPORTES Y COMPRAS DE LA OT ──────────────────────
// Desde Facturación se cargan la mano de obra, los repuestos y los cargos directos de una OT (sin IVA).
// Un cargo directo es una COMPRA: proveedor (empresa, CUIT, dónde se compró), comprobante (puede no tenerlo),
// descripción y una lista de ítems con precio de compra (lo que costó) y de venta (lo que paga el cliente).
// Una OT ya facturada no se toca: primero hay que quitar la factura.

const { run, all, get, withTransaction } = require('../../config/database');
const { desglose } = require('../../services/montos-ot');
const { recalcularMontosOT } = require('../repuestos/repuestos.service');
const claims = require('./claims.service');

const CATEGORIAS = { repuesto_directo: 'Repuesto directo', trabajo_terceros: 'Trabajo de terceros', trabajos_varios: 'Trabajos varios', otros: 'Otros' };
const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => (v === undefined || v === null) ? '' : String(v).trim();
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const { aNumeroOCero: num } = require('../../utils/numero');   // entiende «1.690.041,6» y «10000.20»
const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || '';

async function otEditable(ot) {
    const o = await get(`SELECT o.ot, o.controlada, o.estado_actual, COALESCE(o.anulada,0) AS anulada, COALESCE(o.es_garantia,0) AS es_garantia, f.factura_nro, f.entregada_en
                         FROM ordenes o LEFT JOIN ot_facturacion f ON f.ot = o.ot WHERE o.ot = ?`, [ot]);
    if (!o) throw fail(404, 'La OT no existe.');
    if (o.anulada) throw fail(409, 'La OT está anulada.');
    if (o.factura_nro) throw fail(409, `La OT ya tiene la factura ${o.factura_nro}: quitá la factura para modificar los importes.`);
    return o;
}

function cuitValido(v) {
    const t = txt(v);
    if (!t) return '';
    const d = t.replace(/\D/g, '');
    if (d.length !== 11) throw fail(400, 'El CUIT del proveedor tiene que tener 11 dígitos (ej. 30-12345678-9).');
    return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
}

function leerCompra(b, ot) {
    const categoria = txt(b.categoria);
    if (!CATEGORIAS[categoria]) throw fail(400, 'Elegí el tipo de cargo: repuesto directo, trabajo de terceros, trabajos varios u otros.');
    const proveedor = txt(b.proveedor_nombre);
    if (!proveedor) throw fail(400, 'Indicá el nombre de la empresa o proveedor.');
    const descripcion = txt(b.descripcion);
    if (categoria === 'otros' && !descripcion) throw fail(400, 'En "Otros" la descripción es obligatoria: aclarar de qué se trata.');
    if (!Array.isArray(b.items) || b.items.length === 0) throw fail(400, 'Cargá al menos un ítem en la compra.');
    const items = b.items.map((it, i) => {
        const detalle = txt(it.detalle), cantidad = num(it.cantidad), costo = num(it.costo_unitario), venta = num(it.venta_unitario);
        if (!detalle) throw fail(400, `Falta el detalle del ítem ${i + 1}.`);
        if (!Number.isFinite(cantidad) || cantidad <= 0) throw fail(400, `La cantidad del ítem ${i + 1} tiene que ser mayor a 0.`);
        if (!Number.isFinite(costo) || costo < 0 || costo > 1e10) throw fail(400, `El precio de compra del ítem ${i + 1} no es válido.`);
        if (!Number.isFinite(venta) || venta < 0 || venta > 1e10) throw fail(400, `El precio de venta del ítem ${i + 1} no es válido.`);
        return { orden: i, cantidad, detalle: detalle.slice(0, 200), costo_unitario: r2(costo), venta_unitario: r2(venta), costo_total: r2(cantidad * costo), venta_total: r2(cantidad * venta) };
    });
    // Lo que es garantía se carga como garantía (va al claim, no al cliente). Solo una OT de garantía puede tenerlo.
    const garantia = b.es_garantia === true || b.es_garantia === 1 || b.es_garantia === '1' || b.es_garantia === 'true';
    if (garantia && !ot.es_garantia) throw fail(400, 'La OT no es de garantía: una compra solo puede ser de garantía en una OT de garantía.');
    return {
        es_garantia: garantia ? 1 : 0, categoria, proveedor_nombre: proveedor.slice(0, 120), proveedor_cuit: cuitValido(b.proveedor_cuit), lugar_compra: txt(b.lugar_compra).slice(0, 120),
        comprobante: txt(b.comprobante).slice(0, 60) || null, descripcion: descripcion.slice(0, 300), items
    };
}

async function guardarItems(id, items) {
    await run(`DELETE FROM ot_compra_items WHERE compra_id = ?`, [id]);
    for (const it of items) {
        await run(`INSERT INTO ot_compra_items (compra_id, orden, cantidad, detalle, costo_unitario, venta_unitario, costo_total, venta_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, it.orden, it.cantidad, it.detalle, it.costo_unitario, it.venta_unitario, it.costo_total, it.venta_total]);
    }
}

async function listar(ot) {
    const compras = await all(`SELECT id, ot, es_garantia, categoria, proveedor_nombre, proveedor_cuit, lugar_compra, comprobante, descripcion, creado_por, creado_en
                               FROM ot_compras WHERE ot = ? AND anulada_en IS NULL ORDER BY id`, [ot]);
    for (const c of compras) {
        c.categoria_nombre = CATEGORIAS[c.categoria];
        c.items = await all(`SELECT id, orden, cantidad, detalle, costo_unitario, venta_unitario, costo_total, venta_total FROM ot_compra_items WHERE compra_id = ? ORDER BY orden, id`, [c.id]);
        c.costo_total = r2(c.items.reduce((t, i) => t + i.costo_total, 0));
        c.venta_total = r2(c.items.reduce((t, i) => t + i.venta_total, 0));
    }
    return compras;
}

// Todo lo que el modal de Facturación necesita de una OT: importes (sin IVA, del cliente y de garantía), compras, claim y si todavía se puede modificar.
async function detalle(ot) {
    const o = await get(`SELECT o.ot, o.controlada, COALESCE(o.anulada,0) AS anulada, COALESCE(o.es_garantia,0) AS es_garantia, f.factura_nro FROM ordenes o LEFT JOIN ot_facturacion f ON f.ot = o.ot WHERE o.ot = ?`, [ot]);
    if (!o) throw fail(404, 'La OT no existe.');
    const vacio = { mano_obra: 0, repuestos: 0, cargos_directos: 0, costo_cargos_directos: 0, margen_cargos_directos: 0, total: 0 };
    const d = (await desglose([ot])).get(ot) || { ...vacio, descuento: 0, garantia: vacio };
    return { ot, es_garantia: !!o.es_garantia, importes: d, compras: await listar(ot), claim: await claims.delaOt(ot),
             editable: !o.anulada && !o.factura_nro, factura_nro: o.factura_nro || null, categorias: CATEGORIAS };
}

async function crear(ot, body, usuario) {
    const o = await otEditable(ot);
    const c = leerCompra(body || {}, o);
    if (c.es_garantia) await claims.exigirClaim(ot);
    const id = await withTransaction(async () => {
        const r = await run(`INSERT INTO ot_compras (ot, es_garantia, categoria, proveedor_nombre, proveedor_cuit, lugar_compra, comprobante, descripcion, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [ot, c.es_garantia, c.categoria, c.proveedor_nombre, c.proveedor_cuit, c.lugar_compra, c.comprobante, c.descripcion, nombreUsuario(usuario)]);
        await guardarItems(r.lastID, c.items);
        await recalcularMontosOT(ot);
        return r.lastID;
    });
    return { status: 'Compra cargada', id };
}

async function obtenerCompra(id) {
    const c = await get(`SELECT * FROM ot_compras WHERE id = ?`, [id]);
    if (!c) throw fail(404, 'La compra no existe.');
    if (c.anulada_en) throw fail(409, 'La compra está anulada.');
    return c;
}

async function actualizar(id, body, usuario) {
    const actual = await obtenerCompra(id);
    const o = await otEditable(actual.ot);
    const c = leerCompra(body || {}, o);
    if (c.es_garantia) await claims.exigirClaim(actual.ot);
    await withTransaction(async () => {
        await run(`UPDATE ot_compras SET es_garantia=?, categoria=?, proveedor_nombre=?, proveedor_cuit=?, lugar_compra=?, comprobante=?, descripcion=?, actualizado_en=CURRENT_TIMESTAMP WHERE id=?`,
            [c.es_garantia, c.categoria, c.proveedor_nombre, c.proveedor_cuit, c.lugar_compra, c.comprobante, c.descripcion, id]);
        await guardarItems(id, c.items);
        await recalcularMontosOT(actual.ot);
    });
    return { status: 'Compra actualizada', id };
}

async function anular(id, motivo, usuario) {
    const actual = await obtenerCompra(id);
    await otEditable(actual.ot);
    const m = txt(motivo);
    if (!m) throw fail(400, 'Indicá el motivo para quitar la compra.');
    await withTransaction(async () => {
        await run(`UPDATE ot_compras SET anulada_en = CURRENT_TIMESTAMP, anulada_por = ?, anulada_motivo = ? WHERE id = ?`, [nombreUsuario(usuario), m, id]);
        await recalcularMontosOT(actual.ot);
    });
    return { status: 'Compra quitada', id };
}

// Mano de obra y repuestos (sin IVA) de la OT, tal como se ven en Facturación. Los cargos directos se cargan aparte, como compras.
// Una OT de garantía tiene dos partes: la del cliente y la de garantía (que va al claim); cada una se carga en su lugar.
async function guardarImportes(ot, body, usuario) {
    const o = await otEditable(ot);
    const leer = (v, nombre) => {
        const n = num(v);
        if (v === undefined || v === null || String(v).trim() === '' || !Number.isFinite(n) || n < 0 || n > 1e10) throw fail(400, `${nombre}: ingresá un número mayor o igual a 0 (sin IVA).`);
        return r2(n);
    };
    const b = body || {};
    const d = (await desglose([ot])).get(ot);
    // Primero se valida todo (incluido el claim) y recién después se guarda: nunca queda cargado solo un lado.
    const mc = leer(b.mano_obra, 'Mano de obra'), rc = leer(b.repuestos, 'Repuestos');
    let garantia = null;
    if (b.garantia !== undefined && b.garantia !== null) {
        if (!o.es_garantia) throw fail(400, 'La OT no es de garantía: no tiene importes de garantía.');
        garantia = { mano_obra: leer(b.garantia.mano_obra, 'Mano de obra de garantía'), repuestos: leer(b.garantia.repuestos, 'Repuestos de garantía') };
        if (garantia.mano_obra > 0 || garantia.repuestos > 0) await claims.exigirClaim(ot);   // los importes de garantía salen del claim
    }
    // Los cargos directos viven dentro del monto de repuestos de su lado: se les suman a lo tipeado.
    await run(`UPDATE ordenes SET monto_mano_obra = ?, monto_repuestos = ? WHERE ot = ?`, [mc, r2(rc + d.cargos_directos), ot]);
    if (garantia) {
        await run(`UPDATE ordenes SET monto_mano_obra_garantia = ?, monto_repuestos_garantia = ? WHERE ot = ?`, [garantia.mano_obra, r2(garantia.repuestos + d.garantia.cargos_directos), ot]);
    }
    return { status: 'Importes guardados', ...(await detalle(ot)).importes };
}

// Proveedores ya usados (para completar empresa, CUIT y lugar sin volver a tipearlos).
async function proveedores(q) {
    const b = txt(q);
    if (b.length < 2) return [];
    const like = `%${b}%`;
    return all(`SELECT proveedor_nombre, proveedor_cuit, lugar_compra, COUNT(*) AS veces FROM ot_compras
                WHERE anulada_en IS NULL AND (proveedor_nombre LIKE ? OR proveedor_cuit LIKE ?)
                GROUP BY proveedor_nombre, proveedor_cuit, lugar_compra ORDER BY veces DESC, proveedor_nombre LIMIT 8`, [like, like]);
}

module.exports = { detalle, crear, actualizar, anular, guardarImportes, proveedores, CATEGORIAS };
