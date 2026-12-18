'use strict';
// Horas reales de cada mecánico en una OT. aportes.horas NO sirve: el aporte se guarda con horas = 0 al finalizar la tarea;
// el tiempo real vive en actividad_mecanicos.tiempo_real (y en actividades.tiempo_real para actividades viejas sin equipo).
const { all } = require('../../config/database');

async function tiemposMecanicos(ot) {
    return all(`
        SELECT t.legajo, l.nombre, ROUND(SUM(t.horas), 4) AS horas,
               MIN(t.aux) AS es_auxiliar  -- 1 solo si fue auxiliar en TODAS sus actividades de la OT
        FROM (
            SELECT am.legajo_mecanico AS legajo, am.tiempo_real AS horas, am.es_auxiliar AS aux
            FROM actividad_mecanicos am JOIN actividades a ON a.id = am.actividad_id
            WHERE a.ot = ?
            UNION ALL
            SELECT a.legajo_mecanico AS legajo, a.tiempo_real AS horas, 0 AS aux
            FROM actividades a
            WHERE a.ot = ? AND a.legajo_mecanico IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM actividad_mecanicos am WHERE am.actividad_id = a.id)
        ) t
        LEFT JOIN legajos l ON l.legajo = t.legajo
        GROUP BY t.legajo, l.nombre
        ORDER BY l.nombre
    `, [ot, ot]);
}

// Completa `horas` de cada aporte con lo que el mecánico trabajó de verdad en la OT. Si un mecánico dejó varios aportes,
// las horas van en el primero (el resto queda en 0) para que no se cuenten dos veces. Sin tiempo real se conserva lo guardado.
function conHorasReales(aportes, tiempos) {
    const porLegajo = new Map(tiempos.map((t) => [t.legajo, t.horas]));
    const usados = new Set();
    return aportes.map((a) => {
        if (!porLegajo.has(a.legajo) || usados.has(a.legajo)) return a;
        usados.add(a.legajo);
        const real = Math.round((porLegajo.get(a.legajo) || 0) * 100) / 100;
        return real > 0 ? { ...a, horas: real } : a;
    });
}

module.exports = { tiemposMecanicos, conHorasReales };
