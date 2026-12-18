'use strict';
// ─── "MI PRODUCCIÓN": LO QUE HIZO CADA UNO ───────────────────────────────────────
// Sirve para talleres con más de un asesor de servicio (o para que el gerente vea solo lo suyo). Cruza por el nombre de
// la persona (así quedan guardados turnos y presupuestos) y por su legajo (OT abiertas, encuestas).
const { all, get } = require('../../config/database');
const f = require('./fechas');

async function deUsuario(u, ini, fin) {
    const nombres = [u.nombre_completo, u.email].filter(Boolean);
    const en = nombres.map(() => '?').join(',');
    const rango = (col) => `date(${col}, 'localtime') >= ? AND date(${col}, 'localtime') <= ?`;
    const t = await get(`SELECT COUNT(*) AS creados, SUM(CASE WHEN estado = 'ot_creada' THEN 1 ELSE 0 END) AS con_ot, SUM(CASE WHEN estado = 'no_asistio' THEN 1 ELSE 0 END) AS no_asistio
                         FROM turnos WHERE creado_por IN (${en}) AND ${rango('creado_en')}`, [...nombres, ini, fin]);
    const pre = await get(`SELECT COUNT(*) AS subidos, COALESCE(SUM(monto), 0) AS monto,
                                  SUM(CASE WHEN estado_presupuesto IN ('aprobado','aprobado_parcial') THEN 1 ELSE 0 END) AS aprobados,
                                  COALESCE(SUM(CASE WHEN estado_presupuesto IN ('aprobado','aprobado_parcial') THEN monto END), 0) AS monto_aprobado
                           FROM ot_documentos WHERE tipo = 'presupuesto' AND borrado_en IS NULL AND subido_por IN (${en}) AND ${rango('subido_en')}`, [...nombres, ini, fin]);
    const ot = u.legajo ? await get(`SELECT COUNT(*) AS abiertas, SUM(CASE WHEN controlada = 1 THEN 1 ELSE 0 END) AS controladas,
                                            COALESCE(SUM(monto_mano_obra + monto_repuestos), 0) AS facturado
                                     FROM ordenes WHERE asesor_legajo = ? AND ot != '0000' AND COALESCE(anulada,0) = 0 AND ${rango('fecha_apertura')}`, [u.legajo, ini, fin]) : { abiertas: 0, controladas: 0, facturado: 0 };
    const seg = await get(`SELECT COUNT(*) AS llamadas, SUM(CASE WHEN resultado = 'agendo' THEN 1 ELSE 0 END) AS agendados FROM seguimiento_contactos WHERE usuario IN (${en}) AND resultado != 'encuesta' AND ${rango('fecha')}`, [...nombres, ini, fin]);
    const enc = await get(`SELECT COUNT(*) AS n FROM encuestas_respuestas WHERE cargada_por IN (${en}) AND ${rango('fecha')}`, [...nombres, ini, fin]);
    const rec = await get(`SELECT COUNT(*) AS n FROM reclamos WHERE creado_por IN (${en}) AND ${rango('creado_en')}`, [...nombres, ini, fin]);
    return {
        usuario: { id: u.id, nombre: u.nombre_completo, legajo: u.legajo || null },
        turnos: { creados: t.creados || 0, con_ot: t.con_ot || 0, no_asistio: t.no_asistio || 0 },
        presupuestos: { subidos: pre.subidos || 0, monto: pre.monto, aprobados: pre.aprobados || 0, monto_aprobado: pre.monto_aprobado },
        ordenes: { abiertas: ot.abiertas || 0, controladas: ot.controladas || 0, facturado: ot.facturado || 0 },
        llamadas: { realizadas: seg.llamadas || 0, agendados: seg.agendados || 0 },
        encuestas_cargadas: enc.n, reclamos_cargados: rec.n
    };
}

// persona: id de usuario | 'todos'. Quien no puede ver a otros solo se ve a sí mismo (lo decide la ruta).
async function consultar({ persona, desde, hasta }, yo) {
    const fin = hasta || f.hoy(), ini = desde || f.hoy().slice(0, 8) + '01';
    if (persona === 'todos') {
        const us = await all(`SELECT id, nombre_completo, email, legajo FROM usuarios WHERE estado = 'aprobado' ORDER BY nombre_completo`);
        const filas = [];
        for (const u of us) filas.push(await deUsuario(u, ini, fin));
        return { desde: ini, hasta: fin, personas: filas };
    }
    const u = persona && persona !== String(yo.id) ? await get(`SELECT id, nombre_completo, email, legajo FROM usuarios WHERE id = ?`, [persona]) : yo;
    if (!u) throw f.falla(404, 'El usuario no existe.');
    return { desde: ini, hasta: fin, ...(await deUsuario(u, ini, fin)) };
}

const personas = () => all(`SELECT id, nombre_completo AS nombre, legajo FROM usuarios WHERE estado = 'aprobado' ORDER BY nombre_completo`);

module.exports = { consultar, personas };
