'use strict';
// ─── CONDICIONES COMPARTIDAS DE "OT QUE REQUIEREN ATENCIÓN" ─────────────────────
// Las usan dos lugares y tienen que ser idénticas:
//   · el panel de Inicio (analitica.service) las CUENTA para las tarjetas, y
//   · el listado de órdenes (ordenes.service) las FILTRA cuando se toca una tarjeta.
// Así el número de la tarjeta siempre coincide con las filas que se ven al hacer clic.
// Todas se escriben contra el alias `o` de la tabla ordenes y solo aplican a OT abiertas
// (sin la interna '0000' y sin las anuladas).

const UMBRAL_DIAS_ESTANCADA = 7;

const OT_VIVA = `o.ot != '0000' AND COALESCE(o.anulada,0) = 0`;
const ABIERTA = `${OT_VIVA} AND o.estado_actual != 'Finalizada'`;

const CONDICIONES = {
    // Abierta hace más de N días.
    estancadas: `${ABIERTA} AND julianday('now') - julianday(o.fecha_apertura) > ${UMBRAL_DIAS_ESTANCADA}`,
    // Todas sus tareas terminadas y todavía sin controlar por el jefe.
    listas: `${ABIERTA} AND COALESCE(o.controlada,0) = 0
        AND (SELECT COUNT(*) FROM actividades WHERE ot = o.ot) > 0
        AND (SELECT COUNT(*) FROM actividades WHERE ot = o.ot AND estado != 'Finalizada') = 0`,
    // Ningún mecánico tiene tareas en la OT.
    sin_tareas: `${ABIERTA} AND NOT EXISTS (SELECT 1 FROM actividades a WHERE a.ot = o.ot)`,
    // Esperas (repuesto, terceros, cliente) cuya fecha estimada ya llegó y nadie aceptó que la situación cambió.
    esperas_vencidas: `${ABIERTA} AND EXISTS (SELECT 1 FROM ot_esperas e WHERE e.ot = o.ot AND e.hasta IS NULL
        AND e.fecha_estimada IS NOT NULL AND e.fecha_estimada <= date('now','localtime'))`
};

// Filtros por estado que se piden por nombre corto desde la interfaz.
const ESTADOS_POR_FILTRO = {
    en_proceso: 'En Proceso',
    en_espera: 'En Espera',
    repuestos: 'Espera de Repuestos',
    terceros: 'Trabajos de Terceros'
};

module.exports = { CONDICIONES, ESTADOS_POR_FILTRO, OT_VIVA, ABIERTA, UMBRAL_DIAS_ESTANCADA };
