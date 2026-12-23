'use strict';
// ─── REPUESTOS: proveedores y recepción de mercadería ───
// Un remito o factura se carga como RECEPCIÓN (a mano, o desde un PDF revisado por el operario): cabecera + ítems. Queda en
// borrador hasta que alguien la CONFIRMA; recién ahí entra al stock (un lote y un movimiento del kardex por ítem, "Ingreso_Compra",
// con el comprobante de referencia), actualiza costo y precio de venta, y deja la pieza en la ubicación elegida.
// Una recepción confirmada se corrige ANULÁNDOLA, siempre que no se haya usado nada de esos lotes; si ya salió stock, se
// corrige con un ajuste. Nada se borra.
const { run, all, get, withTransaction } = require('../../db/connection');
const rep = require('./repuestos.service');
const ubic = require('./ubicaciones.service');
const codigos = require('./codigos.service');
const { normalizarTexto } = require('./normalizacion');

const err = rep.err;
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const nombreDe = (u) => u?.nombre_completo || u?.email || '';
const exigirUsuario = (u) => { if (!u?.id) throw err(401, 'Hace falta un usuario autenticado.'); };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS = { remito: 'Remito', factura: 'Factura', otro: 'Comprobante' };

// ───────────────────────── Proveedores ─────────────────────────

async function listarProveedores({ q = '', incluir_inactivos = false } = {}) {
    const cond = []; const params = [];
    if (!(incluir_inactivos === true || incluir_inactivos === 'true' || incluir_inactivos === '1')) cond.push('activo = 1');
    const t = normalizarTexto(q);
    if (t) { cond.push(`(nombre_norm LIKE ? ESCAPE '\\' OR cuit LIKE ? ESCAPE '\\' OR LOWER(alias) LIKE ? ESCAPE '\\')`); const l = `%${t.replace(/[\\%_]/g, (c) => '\\' + c)}%`; params.push(l, l, l); }
    return all(`SELECT * FROM repuestos_proveedores ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY nombre_norm LIMIT 500`, params);
}

function limpiarProveedor(d, base = {}) {
    const nombre = d.nombre !== undefined ? String(d.nombre).trim() : base.nombre;
    if (!nombre || nombre.length > 120) throw err(400, 'El nombre del proveedor es obligatorio (hasta 120 caracteres).');
    const cuit = d.cuit !== undefined ? String(d.cuit).trim() : (base.cuit || '');
    if (cuit && !/^[0-9-]{5,20}$/.test(cuit)) throw err(400, 'El CUIT solo lleva números y guiones.');
    const formato = d.formato_decimal !== undefined ? d.formato_decimal : (base.formato_decimal || 'auto');
    if (!['auto', 'coma', 'punto'].includes(formato)) throw err(400, 'Formato decimal inválido (auto, coma o punto).');
    return {
        nombre, cuit, formato_decimal: formato,
        alias: d.alias !== undefined ? String(d.alias).trim().slice(0, 500) : (base.alias || ''),
        contacto: d.contacto !== undefined ? String(d.contacto).trim().slice(0, 200) : (base.contacto || ''),
        notas: d.notas !== undefined ? String(d.notas).trim().slice(0, 500) : (base.notas || '')
    };
}

async function crearProveedor(d = {}, usuario) {
    exigirUsuario(usuario);
    const p = limpiarProveedor(d);
    if (await get(`SELECT id FROM repuestos_proveedores WHERE nombre_norm = ?`, [normalizarTexto(p.nombre)])) throw err(409, 'Ya hay un proveedor con ese nombre.');
    const r = await run(`INSERT INTO repuestos_proveedores (nombre, nombre_norm, cuit, formato_decimal, alias, contacto, notas) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [p.nombre, normalizarTexto(p.nombre), p.cuit, p.formato_decimal, p.alias, p.contacto, p.notas]);
    return get(`SELECT * FROM repuestos_proveedores WHERE id = ?`, [r.lastID]);
}

async function actualizarProveedor(id, d = {}, usuario) {
    exigirUsuario(usuario);
    const base = await get(`SELECT * FROM repuestos_proveedores WHERE id = ?`, [id]);
    if (!base) throw err(404, 'El proveedor no existe.');
    const p = limpiarProveedor(d, base);
    if (await get(`SELECT id FROM repuestos_proveedores WHERE nombre_norm = ? AND id <> ?`, [normalizarTexto(p.nombre), id])) throw err(409, 'Ya hay un proveedor con ese nombre.');
    const activo = d.activo === undefined ? base.activo : (d.activo ? 1 : 0);
    await run(`UPDATE repuestos_proveedores SET nombre = ?, nombre_norm = ?, cuit = ?, formato_decimal = ?, alias = ?, contacto = ?, notas = ?, activo = ? WHERE id = ?`,
        [p.nombre, normalizarTexto(p.nombre), p.cuit, p.formato_decimal, p.alias, p.contacto, p.notas, activo, id]);
    return get(`SELECT * FROM repuestos_proveedores WHERE id = ?`, [id]);
}

// ───────────────────────── Recepciones ─────────────────────────

const hoy = async () => (await get(`SELECT date('now','localtime') AS d`)).d;

// Valida y normaliza lo que manda la pantalla. No toca la base salvo para resolver proveedor y piezas por código.
async function limpiarRecepcion(d = {}) {
    let proveedor = null;
    if (d.proveedor_id) {
        proveedor = await get(`SELECT * FROM repuestos_proveedores WHERE id = ?`, [Number(d.proveedor_id)]);
        if (!proveedor) throw err(400, 'El proveedor elegido no existe.');
    }
    const proveedorNombre = proveedor ? proveedor.nombre : String(d.proveedor_nombre || '').trim();
    if (!proveedorNombre || proveedorNombre.length > 120) throw err(400, 'El proveedor es obligatorio.');
    const tipo = TIPOS[d.tipo_comprobante] ? d.tipo_comprobante : 'remito';
    const numero = String(d.numero_comprobante || '').trim().slice(0, 40);
    for (const k of ['fecha_comprobante', 'fecha_recepcion']) if (d[k] && !FECHA.test(d[k])) throw err(400, `La fecha (${k.replace('_', ' ')}) no es válida.`);
    if (!Array.isArray(d.items) || !d.items.length) throw err(400, 'Cargá al menos un ítem.');
    if (d.items.length > 500) throw err(400, 'Hasta 500 ítems por recepción.');
    const items = [];
    for (const [i, x] of d.items.entries()) {
        const cantidad = Number(x.cantidad);
        if (!(cantidad > 0)) throw err(400, `Ítem ${i + 1}: la cantidad tiene que ser mayor a 0.`);
        const costo = x.costo_unitario === '' || x.costo_unitario === undefined || x.costo_unitario === null ? 0 : Number(x.costo_unitario);
        if (!(costo >= 0)) throw err(400, `Ítem ${i + 1}: el costo no puede ser negativo.`);
        let catalogoId = x.catalogo_id ? Number(x.catalogo_id) : null;
        const npTexto = String(x.np_texto || '').trim().slice(0, 60);
        let descripcion = String(x.descripcion || '').trim().slice(0, 200);
        if (catalogoId) {
            const p = await get(`SELECT id, descripcion FROM catalogo_repuestos WHERE id = ?`, [catalogoId]);
            if (!p) throw err(400, `Ítem ${i + 1}: la pieza no existe.`);
            if (!descripcion) descripcion = p.descripcion;
        } else if (npTexto) {
            const p = await codigos.buscarPiezaPorCodigo(npTexto);   // si el NP ya está en el catálogo, lo vincula solo
            if (p) { catalogoId = p.id; if (!descripcion) descripcion = p.descripcion; }
        }
        if (!descripcion && !catalogoId) throw err(400, `Ítem ${i + 1}: falta la descripción.`);
        let ubicacionId = x.ubicacion_id ? Number(x.ubicacion_id) : null;
        if (ubicacionId && !(await get(`SELECT id FROM repuestos_ubicaciones WHERE id = ?`, [ubicacionId]))) ubicacionId = null;
        items.push({ orden: i, catalogo_id: catalogoId, np_texto: npTexto, descripcion, cantidad: r3(cantidad), costo_unitario: r2(costo), ubicacion_id: ubicacionId, crear_pieza: !catalogoId && x.crear_pieza ? 1 : 0 });
    }
    return {
        proveedor, proveedor_nombre: proveedorNombre, tipo_comprobante: tipo, numero_comprobante: numero,
        fecha_comprobante: d.fecha_comprobante || null, fecha_recepcion: d.fecha_recepcion || await hoy(),
        observaciones: String(d.observaciones || '').trim().slice(0, 500), origen: d.origen === 'pdf' ? 'pdf' : 'manual', items,
        total: r2(items.reduce((t, it) => t + it.cantidad * it.costo_unitario, 0))
    };
}

// Si el proveedor se escribió a mano y no existe, se da de alta (así queda para la próxima y para leer sus PDF).
async function resolverProveedor(c) {
    if (c.proveedor) return c.proveedor.id;
    const norm = normalizarTexto(c.proveedor_nombre);
    const ya = await get(`SELECT id FROM repuestos_proveedores WHERE nombre_norm = ?`, [norm]);
    if (ya) return ya.id;
    const r = await run(`INSERT INTO repuestos_proveedores (nombre, nombre_norm) VALUES (?, ?)`, [c.proveedor_nombre, norm]);
    return r.lastID;
}

async function comprobanteRepetido(c, exceptoId) {
    if (!c.numero_comprobante) return null;
    return get(`SELECT id, estado FROM repuestos_recepciones WHERE proveedor_norm = ? AND tipo_comprobante = ? AND numero_comprobante = ? AND estado <> 'anulada' AND id <> ? LIMIT 1`,
        [normalizarTexto(c.proveedor_nombre), c.tipo_comprobante, c.numero_comprobante, exceptoId || 0]);
}

async function guardarItems(id, items) {
    await run(`DELETE FROM repuestos_recepcion_items WHERE recepcion_id = ?`, [id]);
    for (const it of items) {
        await run(`INSERT INTO repuestos_recepcion_items (recepcion_id, orden, catalogo_id, np_texto, descripcion, cantidad, costo_unitario, ubicacion_id, crear_pieza) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, it.orden, it.catalogo_id, it.np_texto, it.descripcion, it.cantidad, it.costo_unitario, it.ubicacion_id, it.crear_pieza]);
    }
}

async function crearRecepcion(d = {}, usuario) {
    exigirUsuario(usuario);
    const c = await limpiarRecepcion(d);
    const repetida = await comprobanteRepetido(c);
    if (repetida && !d.forzar) throw Object.assign(err(409, `Ya hay una recepción de ese proveedor con el mismo comprobante (#${repetida.id}). Si es otra, confirmá que querés cargarla igual.`), { duplicada: repetida.id });
    const id = await withTransaction(async () => {
        const provId = await resolverProveedor(c);
        const r = await run(`INSERT INTO repuestos_recepciones (proveedor_id, proveedor_nombre, proveedor_norm, tipo_comprobante, numero_comprobante, fecha_comprobante, fecha_recepcion, origen, observaciones, total_costo, creado_por)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [provId, c.proveedor_nombre, normalizarTexto(c.proveedor_nombre), c.tipo_comprobante, c.numero_comprobante, c.fecha_comprobante, c.fecha_recepcion, c.origen, c.observaciones, c.total, nombreDe(usuario)]);
        await guardarItems(r.lastID, c.items);
        return r.lastID;
    });
    return detalle(id);
}

async function exigirBorrador(id) {
    const r = await get(`SELECT * FROM repuestos_recepciones WHERE id = ?`, [id]);
    if (!r) throw err(404, 'La recepción no existe.');
    return r;
}

async function actualizarRecepcion(id, d = {}, usuario) {
    exigirUsuario(usuario);
    const actual = await exigirBorrador(id);
    if (actual.estado !== 'borrador') throw err(409, 'Solo se puede editar una recepción en borrador.');
    const c = await limpiarRecepcion(d);
    const repetida = await comprobanteRepetido(c, id);
    if (repetida && !d.forzar) throw Object.assign(err(409, `Ya hay una recepción de ese proveedor con el mismo comprobante (#${repetida.id}). Si es otra, confirmá que querés guardarla igual.`), { duplicada: repetida.id });
    await withTransaction(async () => {
        const provId = await resolverProveedor(c);
        await run(`UPDATE repuestos_recepciones SET proveedor_id = ?, proveedor_nombre = ?, proveedor_norm = ?, tipo_comprobante = ?, numero_comprobante = ?, fecha_comprobante = ?, fecha_recepcion = ?, observaciones = ?, total_costo = ? WHERE id = ?`,
            [provId, c.proveedor_nombre, normalizarTexto(c.proveedor_nombre), c.tipo_comprobante, c.numero_comprobante, c.fecha_comprobante, c.fecha_recepcion, c.observaciones, c.total, id]);
        await guardarItems(id, c.items);
    });
    return detalle(id);
}

async function detalle(id) {
    const r = await exigirBorrador(id);
    r.items = await all(`SELECT i.*, p.np, p.descripcion AS pieza_descripcion, p.unidad_medida, u.etiqueta AS ubicacion
                         FROM repuestos_recepcion_items i LEFT JOIN catalogo_repuestos p ON p.id = i.catalogo_id LEFT JOIN repuestos_ubicaciones u ON u.id = i.ubicacion_id
                         WHERE i.recepcion_id = ? ORDER BY i.orden, i.id`, [id]);
    r.tipo_nombre = TIPOS[r.tipo_comprobante];
    return r;
}

async function listarRecepciones({ estado, q = '', desde, hasta, limite = 100 } = {}) {
    const cond = []; const params = [];
    if (['borrador', 'confirmada', 'anulada'].includes(estado)) { cond.push('r.estado = ?'); params.push(estado); }
    if (desde && FECHA.test(desde)) { cond.push('r.fecha_recepcion >= ?'); params.push(desde); }
    if (hasta && FECHA.test(hasta)) { cond.push('r.fecha_recepcion <= ?'); params.push(hasta); }
    const t = normalizarTexto(q);
    if (t) { cond.push(`(r.proveedor_norm LIKE ? ESCAPE '\\' OR LOWER(r.numero_comprobante) LIKE ? ESCAPE '\\')`); const l = `%${t.replace(/[\\%_]/g, (c) => '\\' + c)}%`; params.push(l, l); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 500);
    return all(`SELECT r.*, (SELECT COUNT(*) FROM repuestos_recepcion_items i WHERE i.recepcion_id = r.id) AS items
                FROM repuestos_recepciones r ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY r.id DESC LIMIT ${lim}`, params);
}

// Entra al stock. Todo o nada: si un ítem falla, no entra ninguno.
async function confirmarRecepcion(id, d = {}, usuario) {
    exigirUsuario(usuario);
    await rep.exigirControlStock();
    const r = await exigirBorrador(id);
    if (r.estado !== 'borrador') throw err(409, 'La recepción ya no está en borrador.');
    const repetida = await comprobanteRepetido({ numero_comprobante: r.numero_comprobante, proveedor_nombre: r.proveedor_nombre, tipo_comprobante: r.tipo_comprobante }, id);
    if (repetida && !d.forzar) throw Object.assign(err(409, `Ya hay una recepción de ese proveedor con el mismo comprobante (#${repetida.id}).`), { duplicada: repetida.id });
    const items = await all(`SELECT * FROM repuestos_recepcion_items WHERE recepcion_id = ? ORDER BY orden, id`, [id]);
    items.forEach((it, i) => {
        if (!it.catalogo_id && !(it.crear_pieza && it.np_texto && it.descripcion)) throw err(409, `Ítem ${i + 1} (${it.descripcion || it.np_texto || 'sin descripción'}): elegí la pieza del catálogo o marcá que se cree con su NP.`);
    });
    const referencia = `${TIPOS[r.tipo_comprobante]} ${r.numero_comprobante || 's/n'} · ${r.proveedor_nombre}`.slice(0, 120);
    await withTransaction(async () => {
        for (const it of items) {
            let piezaId = it.catalogo_id;
            if (!piezaId) {
                const nueva = await rep.crearPieza({ np: it.np_texto, descripcion: it.descripcion, costo_actual: it.costo_unitario, proveedor_habitual: r.proveedor_nombre }, usuario);
                piezaId = nueva.id;
            }
            const res = await rep.ingresarDentro(piezaId, { tipo: 'Ingreso_Compra', cantidad: it.cantidad, costo_unitario: it.costo_unitario > 0 ? it.costo_unitario : undefined, referencia }, usuario);
            await run(`UPDATE repuestos_recepcion_items SET catalogo_id = ?, lote_id = ?, movimiento_id = ? WHERE id = ?`, [piezaId, res.lote_id, res.movimiento_id, it.id]);
            if (it.ubicacion_id) await ubic.agregarUbicacion(piezaId, it.ubicacion_id);
        }
        await run(`UPDATE repuestos_recepciones SET estado = 'confirmada', confirmada_por = ?, confirmada_en = CURRENT_TIMESTAMP WHERE id = ?`, [nombreDe(usuario), id]);
    });
    return detalle(id);
}

async function anularRecepcion(id, d = {}, usuario) {
    exigirUsuario(usuario);
    const r = await exigirBorrador(id);
    if (r.estado === 'anulada') throw err(409, 'La recepción ya está anulada.');
    const motivo = String(d.motivo || '').trim();
    if (r.estado === 'confirmada' && !motivo) throw err(400, 'Para anular una recepción confirmada hace falta el motivo.');
    if (r.estado === 'borrador') {
        await run(`UPDATE repuestos_recepciones SET estado = 'anulada', anulada_por = ?, anulada_en = CURRENT_TIMESTAMP, anulada_motivo = ? WHERE id = ?`, [nombreDe(usuario), motivo || null, id]);
        return detalle(id);
    }
    await rep.exigirControlStock();
    const items = await all(`SELECT i.*, l.cantidad_disponible, l.cantidad_inicial, l.costo_unitario AS costo_lote FROM repuestos_recepcion_items i LEFT JOIN inventario_lotes l ON l.id = i.lote_id WHERE i.recepcion_id = ?`, [id]);
    for (const it of items) {
        if (!it.lote_id || it.cantidad_disponible === null || r3(it.cantidad_disponible) < r3(it.cantidad_inicial)) {
            throw err(409, `Ya se usó stock de «${it.descripcion || it.np_texto}»: no se puede anular la recepción. Corregí la diferencia con un ajuste de stock.`);
        }
    }
    await withTransaction(async () => {
        for (const it of items) {
            const p = await rep.obtenerPieza(it.catalogo_id);
            const saldo = r3(p.stock_actual - it.cantidad_inicial);
            await run(`UPDATE inventario_lotes SET cantidad_disponible = 0 WHERE id = ?`, [it.lote_id]);
            await rep.registrarMovimiento({ catalogo_id: it.catalogo_id, lote_id: it.lote_id, tipo: 'Ajuste_Negativo', cantidad: it.cantidad_inicial, costo_unitario: it.costo_lote, precio_venta: p.precio_venta_actual, saldo, referencia: `Recepción #${id}`, motivo: `Anulación de la recepción #${id}: ${motivo}` }, usuario);
            await run(`UPDATE catalogo_repuestos SET stock_actual = ?, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`, [saldo, it.catalogo_id]);
        }
        await run(`UPDATE repuestos_recepciones SET estado = 'anulada', anulada_por = ?, anulada_en = CURRENT_TIMESTAMP, anulada_motivo = ? WHERE id = ?`, [nombreDe(usuario), motivo, id]);
    });
    return detalle(id);
}

module.exports = { listarProveedores, crearProveedor, actualizarProveedor, crearRecepcion, actualizarRecepcion, detalle, listarRecepciones, confirmarRecepcion, anularRecepcion };
