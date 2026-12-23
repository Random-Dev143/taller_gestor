'use strict';
// ─── REPUESTOS: inventario físico (conteo) ───
// 1. Se abre un conteo con un alcance (todo el catálogo, un depósito, una ubicación o una categoría).
// 2. Se cuenta a mano o con el escáner (cada lectura suma 1; también se puede fijar la cantidad).
// 3. Se revisan las diferencias y recién entonces alguien APLICA el conteo: cada diferencia pasa al stock como un ajuste del
//    kardex ("Inventario físico #n"). Las piezas no contadas no se tocan.
// La diferencia se calcula contra el stock del sistema del momento en que se contó la pieza: si después salió algo a una OT,
// esa salida no se pisa.
const { run, all, get, withTransaction } = require('../../db/connection');
const rep = require('./repuestos.service');
const codigos = require('./codigos.service');

const err = rep.err;
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const nombreDe = (u) => u?.nombre_completo || u?.email || '';
const exigirUsuario = (u) => { if (!u?.id) throw err(401, 'Hace falta un usuario autenticado.'); };

async function obtener(id) {
    const c = await get(`SELECT c.*, d.nombre AS deposito, u.etiqueta AS ubicacion FROM repuestos_conteos c
                         LEFT JOIN repuestos_depositos d ON d.id = c.deposito_id LEFT JOIN repuestos_ubicaciones u ON u.id = c.ubicacion_id WHERE c.id = ?`, [id]);
    if (!c) throw err(404, 'El conteo no existe.');
    return c;
}

async function listar({ estado } = {}) {
    const cond = []; const params = [];
    if (['abierto', 'aplicado', 'cancelado'].includes(estado)) { cond.push('c.estado = ?'); params.push(estado); }
    return all(`SELECT c.*, d.nombre AS deposito, u.etiqueta AS ubicacion,
                       (SELECT COUNT(*) FROM repuestos_conteo_items i WHERE i.conteo_id = c.id) AS piezas,
                       (SELECT COUNT(*) FROM repuestos_conteo_items i WHERE i.conteo_id = c.id AND i.contado IS NOT NULL) AS contadas
                FROM repuestos_conteos c LEFT JOIN repuestos_depositos d ON d.id = c.deposito_id LEFT JOIN repuestos_ubicaciones u ON u.id = c.ubicacion_id
                ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY c.id DESC LIMIT 200`, params);
}

async function crear(d = {}, usuario) {
    exigirUsuario(usuario);
    const alcance = ['todo', 'deposito', 'ubicacion', 'categoria'].includes(d.alcance) ? d.alcance : 'todo';
    let filtro = ''; const params = []; let dep = null, ubi = null, cat = '';
    if (alcance === 'deposito') {
        dep = Number(d.deposito_id);
        if (!(await get(`SELECT id FROM repuestos_depositos WHERE id = ?`, [dep]))) throw err(400, 'Elegí un depósito.');
        filtro = `AND p.id IN (SELECT pu.catalogo_id FROM repuestos_pieza_ubicaciones pu JOIN repuestos_ubicaciones u ON u.id = pu.ubicacion_id WHERE u.deposito_id = ?)`; params.push(dep);
    } else if (alcance === 'ubicacion') {
        ubi = Number(d.ubicacion_id);
        if (!(await get(`SELECT id FROM repuestos_ubicaciones WHERE id = ?`, [ubi]))) throw err(400, 'Elegí una ubicación.');
        filtro = `AND p.id IN (SELECT catalogo_id FROM repuestos_pieza_ubicaciones WHERE ubicacion_id = ?)`; params.push(ubi);
    } else if (alcance === 'categoria') {
        cat = String(d.categoria || '').trim();
        if (!cat) throw err(400, 'Indicá la categoría.');
        filtro = `AND p.categoria = ?`; params.push(cat);
    }
    const nombre = String(d.nombre || '').trim().slice(0, 80) || `Inventario ${new Date().toLocaleDateString('es-AR')}`;
    const id = await withTransaction(async () => {
        const r = await run(`INSERT INTO repuestos_conteos (nombre, alcance, deposito_id, ubicacion_id, categoria, observaciones, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [nombre, alcance, dep, ubi, cat, String(d.observaciones || '').trim().slice(0, 300), nombreDe(usuario)]);
        await run(`INSERT INTO repuestos_conteo_items (conteo_id, catalogo_id, stock_sistema) SELECT ?, p.id, p.stock_actual FROM catalogo_repuestos p WHERE p.estado = 'Activo' ${filtro}`, [r.lastID, ...params]);
        return r.lastID;
    });
    return obtener(id);
}

async function resumen(id) {
    return get(`SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN contado IS NOT NULL THEN 1 ELSE 0 END), 0) AS contadas,
                       COALESCE(SUM(CASE WHEN contado IS NOT NULL AND ABS(contado - stock_sistema) > 0.0005 THEN 1 ELSE 0 END), 0) AS con_diferencia,
                       COALESCE(SUM(CASE WHEN contado IS NOT NULL AND contado > stock_sistema THEN (contado - stock_sistema) * p.costo_actual ELSE 0 END), 0) AS valor_sobrante,
                       COALESCE(SUM(CASE WHEN contado IS NOT NULL AND contado < stock_sistema THEN (stock_sistema - contado) * p.costo_actual ELSE 0 END), 0) AS valor_faltante
                FROM repuestos_conteo_items i JOIN catalogo_repuestos p ON p.id = i.catalogo_id WHERE i.conteo_id = ?`, [id]);
}

// filtro: 'todas' | 'pendientes' | 'diferencias'
async function detalle(id, { filtro = 'todas', q = '', limite = 500, offset = 0 } = {}) {
    const c = await obtener(id);
    const cond = ['i.conteo_id = ?']; const params = [id];
    if (filtro === 'pendientes') cond.push('i.contado IS NULL');
    if (filtro === 'diferencias') cond.push('i.contado IS NOT NULL AND ABS(i.contado - i.stock_sistema) > 0.0005');
    const t = String(q).trim().toLowerCase();
    if (t) { cond.push(`p.busqueda LIKE ? ESCAPE '\\'`); params.push(`%${t.replace(/[\\%_]/g, (x) => '\\' + x)}%`); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 500, 1), 2000);
    const off = Math.max(parseInt(offset, 10) || 0, 0);
    c.items = await all(`SELECT i.id, i.catalogo_id, i.stock_sistema, i.contado, i.contado_por, i.contado_en, i.aplicado_cantidad,
                                p.np, p.descripcion, p.unidad_medida, p.ubicacion_fisica, p.costo_actual,
                                CASE WHEN i.contado IS NULL THEN NULL ELSE ROUND(i.contado - i.stock_sistema, 3) END AS diferencia
                         FROM repuestos_conteo_items i JOIN catalogo_repuestos p ON p.id = i.catalogo_id
                         WHERE ${cond.join(' AND ')} ORDER BY p.ubicacion_fisica, p.np LIMIT ${lim} OFFSET ${off}`, params);
    c.resumen = await resumen(id);
    return c;
}

// Registra una lectura: por pieza (catalogo_id) o por código escaneado. modo 'sumar' (por defecto, +cantidad) o 'fijar'.
async function contar(id, d = {}, usuario) {
    exigirUsuario(usuario);
    const c = await obtener(id);
    if (c.estado !== 'abierto') throw err(409, 'El conteo ya está cerrado.');
    let pieza;
    if (d.catalogo_id) pieza = await rep.obtenerPieza(Number(d.catalogo_id));
    else {
        const res = await codigos.resolver(d.codigo);
        if (res.tipo !== 'pieza') throw err(404, `El código ${res.codigo} no corresponde a ninguna pieza.`);
        pieza = res.pieza;
    }
    if (pieza.estado !== 'Activo') throw err(409, 'La pieza está inactiva.');
    const cantidad = d.cantidad === undefined || d.cantidad === '' ? 1 : Number(d.cantidad);
    const modo = d.modo === 'fijar' ? 'fijar' : 'sumar';
    if (!Number.isFinite(cantidad) || cantidad < 0 || (modo === 'sumar' && cantidad === 0)) throw err(400, 'La cantidad no es válida.');
    await withTransaction(async () => {
        const it = await get(`SELECT id, contado FROM repuestos_conteo_items WHERE conteo_id = ? AND catalogo_id = ?`, [id, pieza.id]);
        const nuevo = modo === 'fijar' ? r3(cantidad) : r3((it?.contado ?? 0) + cantidad);
        if (it) await run(`UPDATE repuestos_conteo_items SET contado = ?, stock_sistema = ?, contado_por = ?, contado_en = CURRENT_TIMESTAMP WHERE id = ?`, [nuevo, pieza.stock_actual, nombreDe(usuario), it.id]);
        else await run(`INSERT INTO repuestos_conteo_items (conteo_id, catalogo_id, stock_sistema, contado, contado_por, contado_en) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`, [id, pieza.id, pieza.stock_actual, nuevo, nombreDe(usuario)]);
    });
    const item = await get(`SELECT i.id, i.catalogo_id, i.stock_sistema, i.contado, ROUND(i.contado - i.stock_sistema, 3) AS diferencia, p.np, p.descripcion FROM repuestos_conteo_items i JOIN catalogo_repuestos p ON p.id = i.catalogo_id WHERE i.conteo_id = ? AND i.catalogo_id = ?`, [id, pieza.id]);
    return { item, resumen: await resumen(id) };
}

async function aplicar(id, d = {}, usuario) {
    exigirUsuario(usuario);
    await rep.exigirControlStock();
    const c = await obtener(id);
    if (c.estado !== 'abierto') throw err(409, 'El conteo ya está cerrado.');
    const items = await all(`SELECT * FROM repuestos_conteo_items WHERE conteo_id = ? AND contado IS NOT NULL ORDER BY id`, [id]);
    const motivo = `Inventario físico #${id}`;
    let ajustadas = 0;
    await withTransaction(async () => {
        for (const it of items) {
            const delta = r3(it.contado - it.stock_sistema);
            if (Math.abs(delta) < 0.0005) continue;
            let hecho = delta;
            if (delta > 0) await rep.ingresarDentro(it.catalogo_id, { tipo: 'Ajuste_Positivo', cantidad: delta, motivo, referencia: c.nombre }, usuario);
            else {
                const p = await rep.obtenerPieza(it.catalogo_id);
                hecho = -Math.min(-delta, p.stock_actual);                 // si mientras tanto salió stock, no se baja de más
                if (hecho === 0) continue;
                await rep.ajustarNegativoDentro(it.catalogo_id, { cantidad: -hecho, motivo, referencia: c.nombre }, usuario);
            }
            await run(`UPDATE repuestos_conteo_items SET aplicado_cantidad = ? WHERE id = ?`, [hecho, it.id]);
            ajustadas++;
        }
        await run(`UPDATE repuestos_conteos SET estado = 'aplicado', cerrado_por = ?, cerrado_en = CURRENT_TIMESTAMP WHERE id = ?`, [nombreDe(usuario), id]);
    });
    return { ...(await obtener(id)), ajustadas };
}

async function cancelar(id, usuario) {
    exigirUsuario(usuario);
    const c = await obtener(id);
    if (c.estado !== 'abierto') throw err(409, 'El conteo ya está cerrado.');
    await run(`UPDATE repuestos_conteos SET estado = 'cancelado', cerrado_por = ?, cerrado_en = CURRENT_TIMESTAMP WHERE id = ?`, [nombreDe(usuario), id]);
    return obtener(id);
}

module.exports = { listar, crear, detalle, contar, aplicar, cancelar };
