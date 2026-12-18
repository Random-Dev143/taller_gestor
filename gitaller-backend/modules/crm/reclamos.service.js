'use strict';
// ─── RECLAMOS DE CLIENTES ────────────────────────────────────────────────────────
// Un reclamo = cliente + qué reclama + acciones a realizar, cada una con responsable y fecha de compromiso (cumplimiento).
const { run, all, get, withTransaction } = require('../../config/database');
const f = require('./fechas');

async function crear(d = {}, usuario = '') {
    const descripcion = f.texto(d.descripcion, 1500);
    if (!descripcion) throw f.falla(400, 'Contá de qué se trata el reclamo.');
    const patente = f.texto(d.patente, 20).toUpperCase() || null;
    const ot = f.texto(d.ot, 30) || null;
    let clienteId = null, nombre = f.texto(d.cliente_nombre, 120);
    if (patente) {
        const u = await get(`SELECT u.cliente_id, c.nombre FROM unidades u LEFT JOIN clientes c ON c.id = u.cliente_id WHERE u.patente = ?`, [patente]);
        if (u) { clienteId = u.cliente_id; nombre = nombre || u.nombre || ''; }
    }
    if (ot && !(await get(`SELECT 1 FROM ordenes WHERE ot = ?`, [ot]))) throw f.falla(400, `La OT ${ot} no existe.`);
    if (!clienteId && nombre) { const c = await get(`SELECT id FROM clientes WHERE nombre = ?`, [nombre.toUpperCase()]); if (c) clienteId = c.id; }
    if (!clienteId && !nombre) throw f.falla(400, 'Indicá el cliente o la patente de la unidad.');
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || '')) ? d.fecha : f.hoy();
    const r = await run(`INSERT INTO reclamos (fecha, cliente_id, cliente_nombre, patente, ot, canal, descripcion, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [fecha, clienteId, nombre, patente, ot, f.texto(d.canal, 40), descripcion, usuario]);
    return { status: 'Reclamo registrado', id: r.lastID };
}

async function listar(q = {}) {
    const hoy = f.hoy(), cond = [], p = [hoy];
    if (q.estado === 'abierto' || q.estado === 'resuelto') { cond.push('r.estado = ?'); p.push(q.estado); }
    if (q.q) { const like = `%${String(q.q).trim()}%`; cond.push('(r.patente LIKE ? OR r.cliente_nombre LIKE ? OR c.nombre LIKE ? OR r.ot LIKE ?)'); p.push(like, like, like, like); }
    const filas = await all(
        `SELECT r.*, COALESCE(c.nombre, r.cliente_nombre) AS cliente,
                (SELECT COUNT(*) FROM reclamo_acciones a WHERE a.reclamo_id = r.id) AS acciones,
                (SELECT COUNT(*) FROM reclamo_acciones a WHERE a.reclamo_id = r.id AND a.cumplida_en IS NULL) AS acciones_pendientes,
                (SELECT COUNT(*) FROM reclamo_acciones a WHERE a.reclamo_id = r.id AND a.cumplida_en IS NULL AND a.fecha_compromiso < ?) AS acciones_vencidas
         FROM reclamos r LEFT JOIN clientes c ON c.id = r.cliente_id
         ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY (r.estado = 'abierto') DESC, r.fecha DESC, r.id DESC LIMIT 300`, p);
    return filas;
}

async function detalle(id) {
    const r = await get(`SELECT r.*, COALESCE(c.nombre, r.cliente_nombre) AS cliente FROM reclamos r LEFT JOIN clientes c ON c.id = r.cliente_id WHERE r.id = ?`, [id]);
    if (!r) throw f.falla(404, 'El reclamo no existe.');
    r.acciones = await all(`SELECT * FROM reclamo_acciones WHERE reclamo_id = ? ORDER BY id`, [id]);
    return r;
}

async function agregarAccion(id, d = {}) {
    const rec = await get(`SELECT estado FROM reclamos WHERE id = ?`, [id]);
    if (!rec) throw f.falla(404, 'El reclamo no existe.');
    const accion = f.texto(d.accion, 500), responsable = f.texto(d.responsable, 80);
    if (!accion) throw f.falla(400, 'Escribí la acción a realizar.');
    if (!responsable) throw f.falla(400, 'Indicá quién es el responsable.');
    const fecha = d.fecha_compromiso ? String(d.fecha_compromiso) : null;
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw f.falla(400, 'La fecha de compromiso no es válida.');
    const r = await run(`INSERT INTO reclamo_acciones (reclamo_id, accion, responsable, fecha_compromiso) VALUES (?, ?, ?, ?)`, [id, accion, responsable, fecha]);
    if (rec.estado === 'resuelto') await run(`UPDATE reclamos SET estado = 'abierto', resuelto_en = NULL, resuelto_por = '' WHERE id = ?`, [id]);
    return { status: 'Acción agregada', id: r.lastID };
}

async function cumplirAccion(accionId, { nota } = {}, usuario = '') {
    const r = await run(`UPDATE reclamo_acciones SET cumplida_en = CURRENT_TIMESTAMP, cumplida_por = ?, nota = ? WHERE id = ? AND cumplida_en IS NULL`, [usuario, f.texto(nota, 500), accionId]);
    if (!r.changes) throw f.falla(404, 'La acción no existe o ya estaba cumplida.');
    return { status: 'Acción cumplida' };
}

async function resolver(id, { resolucion } = {}, usuario = '') {
    const pendientes = await get(`SELECT COUNT(*) AS n FROM reclamo_acciones WHERE reclamo_id = ? AND cumplida_en IS NULL`, [id]);
    if (pendientes.n) throw f.falla(409, `Todavía hay ${pendientes.n} acción(es) sin cumplir.`);
    const txt = f.texto(resolucion, 800);
    if (!txt) throw f.falla(400, 'Contá cómo se resolvió el reclamo.');
    const r = await run(`UPDATE reclamos SET estado = 'resuelto', resolucion = ?, resuelto_en = CURRENT_TIMESTAMP, resuelto_por = ? WHERE id = ? AND estado = 'abierto'`, [txt, usuario, id]);
    if (!r.changes) throw f.falla(404, 'El reclamo no existe o ya estaba resuelto.');
    return { status: 'Reclamo resuelto' };
}

async function resumen() {
    const hoy = f.hoy(), mes = hoy.slice(0, 7);
    const a = await get(`SELECT SUM(CASE WHEN estado = 'abierto' THEN 1 ELSE 0 END) AS abiertos, SUM(CASE WHEN strftime('%Y-%m', resuelto_en, 'localtime') = ? THEN 1 ELSE 0 END) AS resueltos_mes,
                                AVG(CASE WHEN estado = 'resuelto' THEN julianday(resuelto_en) - julianday(creado_en) END) AS dias_promedio FROM reclamos`, [mes]);
    const v = await get(`SELECT COUNT(*) AS n FROM reclamo_acciones a JOIN reclamos r ON r.id = a.reclamo_id WHERE r.estado = 'abierto' AND a.cumplida_en IS NULL AND a.fecha_compromiso < ?`, [hoy]);
    const c = await get(`SELECT COUNT(*) AS con_fecha, SUM(CASE WHEN date(cumplida_en, 'localtime') <= fecha_compromiso THEN 1 ELSE 0 END) AS en_plazo
                         FROM reclamo_acciones WHERE cumplida_en IS NOT NULL AND fecha_compromiso IS NOT NULL`);
    return {
        abiertos: a.abiertos || 0, resueltos_mes: a.resueltos_mes || 0,
        dias_promedio: a.dias_promedio == null ? null : Math.round(a.dias_promedio * 10) / 10,
        acciones_vencidas: v.n, cumplimiento_pct: c.con_fecha ? Math.round(1000 * (c.en_plazo || 0) / c.con_fecha) / 10 : null
    };
}

module.exports = { crear, listar, detalle, agregarAccion, cumplirAccion, resolver, resumen };
