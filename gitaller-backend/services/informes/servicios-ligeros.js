'use strict';
// ─── SERVICIOS EN PLAZO (métrica de servicios ligeros) ──────────────────────────
// De las tareas que se TERMINARON en el período, cuántas se terminaron dentro del plazo (por defecto 24 h de reloj
// corrido) contado desde que el mecánico la comenzó por primera vez.
//   · Cuentan solo las clases elegidas en Configuración (por defecto 'ligero'); la clase es de cada TAREA.
//   · Se excluyen las tareas internas (OT 0000), las OT anuladas y las de otra marca (es_no_iveco = 1).
//   · Una tarea sin ningún "comenzar" registrado (p. ej. cerrada por el jefe) no se puede medir y no cuenta.
//   · "Terminó" = último fin de sesión de trabajo de la tarea, que debe caer en [inicio, fin).
// Índices que usa: idx_actividades_ot_clase y idx_tiempos_actividad_act (migración 027).
const { getLectura: get } = require('../../db/connection');
const configModulos = require('../../services/config-modulos');

const NOMBRE_NEUTRO = 'Servicios en plazo';

async function calcular(inicio, fin, cfg) {
    cfg = cfg || await configModulos.leer();
    const marcas = cfg.eficiencia_clases.map(() => '?').join(',');
    const r = await get(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN (julianday(t.termino) - julianday(t.comienzo)) * 24 <= ? + 1e-9 THEN 1 ELSE 0 END), 0) AS a_tiempo
         FROM (
            SELECT a.id,
                   (SELECT MIN(ta.inicio) FROM tiempos_actividad ta WHERE ta.actividad_id = a.id) AS comienzo,
                   (SELECT MAX(ta.fin) FROM tiempos_actividad ta WHERE ta.actividad_id = a.id AND ta.fin IS NOT NULL) AS termino
            FROM actividades a JOIN ordenes o ON o.ot = a.ot
            WHERE a.clase_servicio IN (${marcas}) AND a.estado IN ('Finalizada','Cerrada por Jefe')
              AND o.ot != '0000' AND COALESCE(o.anulada,0) = 0 AND o.es_no_iveco = 0
         ) t
         WHERE t.comienzo IS NOT NULL AND t.termino IS NOT NULL AND t.termino >= ? AND t.termino < ?`,
        [cfg.eficiencia_horas, ...cfg.eficiencia_clases, inicio, fin]);
    const total = r.total || 0, aTiempo = r.a_tiempo || 0;
    return { total, a_tiempo: aTiempo, pct: total ? Math.round(1000 * aTiempo / total) / 10 : null };
}

async function resumen(inicio, fin, inicioAnterior, finAnterior) {
    const cfg = await configModulos.leer();
    const actual = await calcular(inicio, fin, cfg);
    const anterior = await calcular(inicioAnterior, finAnterior, cfg);
    return {
        nombre: cfg.eficiencia_nombre || NOMBRE_NEUTRO,
        meta_pct: cfg.eficiencia_meta_pct, horas: cfg.eficiencia_horas, clases: cfg.eficiencia_clases,
        ...actual, cumple: actual.pct === null ? null : actual.pct >= cfg.eficiencia_meta_pct,
        anterior_pct: anterior.pct
    };
}

module.exports = { calcular, resumen, NOMBRE_NEUTRO };
