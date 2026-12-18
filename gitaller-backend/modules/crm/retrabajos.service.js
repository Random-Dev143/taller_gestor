'use strict';
// ─── RETRABAJOS ──────────────────────────────────────────────────────────────────
// La OT de retrabajo ya existe (ordenes.es_retrabajo / ot_retrabajo_origen). Acá se completa el análisis: componente o
// reparación que falló, operario que hizo el trabajo original (sugerido desde la OT de origen) y la solución aplicada.
const { run, all, get } = require('../../config/database');
const f = require('./fechas');

async function listar({ desde, hasta, q } = {}) {
    const cond = [`o.es_retrabajo = 1`, `COALESCE(o.anulada,0) = 0`], p = [];
    if (desde) { cond.push(`date(o.fecha_apertura, 'localtime') >= ?`); p.push(desde); }
    if (hasta) { cond.push(`date(o.fecha_apertura, 'localtime') <= ?`); p.push(hasta); }
    if (q) { const like = `%${String(q).trim()}%`; cond.push('(o.ot LIKE ? OR o.patente LIKE ? OR o.ot_retrabajo_origen LIKE ? OR c.nombre LIKE ?)'); p.push(like, like, like, like); }
    const filas = await all(
        `SELECT o.ot, o.patente, o.fecha_apertura, o.ot_retrabajo_origen AS ot_origen, c.nombre AS cliente, u.unidad,
                r.componente, r.reparacion_origen, r.operario_legajo, l.nombre AS operario, r.causa, r.solucion, r.actualizado_en,
                org.fecha_apertura AS origen_fecha
         FROM ordenes o JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id
         LEFT JOIN retrabajos_detalle r ON r.ot = o.ot LEFT JOIN legajos l ON l.legajo = r.operario_legajo
         LEFT JOIN ordenes org ON org.ot = o.ot_retrabajo_origen
         WHERE ${cond.join(' AND ')} ORDER BY o.fecha_apertura DESC LIMIT 300`, p);
    return filas.map(r => ({ ...r, completo: !!(r.componente && r.solucion) }));
}

// Quiénes trabajaron en la OT original (para sugerir el operario).
async function sugerirOperarios(otOrigen) {
    if (!otOrigen) return [];
    return all(`SELECT DISTINCT l.legajo, l.nombre FROM legajos l WHERE l.legajo IN (
                    SELECT legajo_mecanico FROM actividades WHERE ot = ?
                    UNION SELECT am.legajo_mecanico FROM actividad_mecanicos am JOIN actividades a ON a.id = am.actividad_id WHERE a.ot = ?
                    UNION SELECT legajo_mecanico FROM asignaciones WHERE ot = ?) ORDER BY l.nombre`, [otOrigen, otOrigen, otOrigen]);
}

async function detalle(ot) {
    const o = await get(`SELECT ot, patente, es_retrabajo, ot_retrabajo_origen AS ot_origen FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw f.falla(404, 'La OT no existe.');
    if (!o.es_retrabajo) throw f.falla(400, 'La OT no está marcada como retrabajo.');
    const d = await get(`SELECT * FROM retrabajos_detalle WHERE ot = ?`, [ot]);
    const origen = o.ot_origen ? await get(`SELECT ot, fecha_apertura FROM ordenes WHERE ot = ?`, [o.ot_origen]) : null;
    const tareasOrigen = o.ot_origen ? await all(`SELECT descripcion FROM actividades WHERE ot = ? ORDER BY id`, [o.ot_origen]) : [];
    return { ...o, detalle: d || null, origen, tareas_origen: tareasOrigen.map(t => t.descripcion), operarios_sugeridos: await sugerirOperarios(o.ot_origen) };
}

async function guardar(ot, d = {}, usuario = '') {
    const o = await get(`SELECT es_retrabajo FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw f.falla(404, 'La OT no existe.');
    if (!o.es_retrabajo) throw f.falla(400, 'La OT no está marcada como retrabajo.');
    const legajo = f.texto(d.operario_legajo, 30) || null;
    if (legajo && !(await get(`SELECT 1 FROM legajos WHERE legajo = ?`, [legajo]))) throw f.falla(400, 'El operario indicado no existe en Legajos.');
    const campos = [f.texto(d.componente, 120), f.texto(d.reparacion_origen, 300), legajo, f.texto(d.causa, 500), f.texto(d.solucion, 800), usuario];
    await run(`INSERT INTO retrabajos_detalle (ot, componente, reparacion_origen, operario_legajo, causa, solucion, actualizado_por) VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(ot) DO UPDATE SET componente = excluded.componente, reparacion_origen = excluded.reparacion_origen, operario_legajo = excluded.operario_legajo,
               causa = excluded.causa, solucion = excluded.solucion, actualizado_por = excluded.actualizado_por, actualizado_en = CURRENT_TIMESTAMP`, [ot, ...campos]);
    return { status: 'Retrabajo actualizado' };
}

async function estadisticas({ desde, hasta } = {}) {
    const fin = hasta || f.hoy(), ini = desde || f.sumarDias(fin, -364);
    const p = [ini, fin];
    const rango = `date(o.fecha_apertura, 'localtime') >= ? AND date(o.fecha_apertura, 'localtime') <= ? AND o.ot != '0000' AND COALESCE(o.anulada,0) = 0`;
    const t = await get(`SELECT COUNT(*) AS ots, SUM(CASE WHEN o.es_retrabajo = 1 THEN 1 ELSE 0 END) AS retrabajos FROM ordenes o WHERE ${rango}`, p);
    const comp = await all(`SELECT COALESCE(NULLIF(r.componente,''), 'Sin clasificar') AS componente, COUNT(*) AS n FROM ordenes o LEFT JOIN retrabajos_detalle r ON r.ot = o.ot
                            WHERE o.es_retrabajo = 1 AND ${rango} GROUP BY 1 ORDER BY n DESC LIMIT 10`, p);
    const oper = await all(`SELECT COALESCE(l.nombre, 'Sin asignar') AS operario, COUNT(*) AS n FROM ordenes o LEFT JOIN retrabajos_detalle r ON r.ot = o.ot LEFT JOIN legajos l ON l.legajo = r.operario_legajo
                            WHERE o.es_retrabajo = 1 AND ${rango} GROUP BY r.operario_legajo ORDER BY n DESC LIMIT 10`, p);
    return { desde: ini, hasta: fin, ots: t.ots || 0, retrabajos: t.retrabajos || 0, pct: t.ots ? Math.round(1000 * (t.retrabajos || 0) / t.ots) / 10 : null, por_componente: comp, por_operario: oper };
}

module.exports = { listar, detalle, guardar, estadisticas };
