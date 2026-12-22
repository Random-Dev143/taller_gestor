const express = require('express');
const router = express.Router();
const { all } = require('../config/database');

// Avisos en vivo para la pantalla pública: solo el contador de OT (ningún dato), para que recargue cuando haya algo nuevo.
router.get('/stream', (req, res) => require('../services/cambios-stream').conectar(req, res, { publico: true }));

router.get('/', async (req, res) => {
    res.json(await all(`
        SELECT o.ot, u.unidad, o.patente, o.estado_actual, o.fecha_apertura, o.fecha_cierre, c.nombre AS cliente,
               COALESCE((SELECT SUM(tiempo_estimado) FROM actividades WHERE ot = o.ot), 0) as tiempo_asignado_horas,
               COALESCE((SELECT SUM(tiempo_real) FROM actividades WHERE ot = o.ot), 0) as tiempo_empleado_horas,
               (SELECT e.tipo FROM ot_esperas e WHERE e.ot = o.ot AND e.hasta IS NULL) as espera_tipo,
               (SELECT e.fecha_estimada FROM ot_esperas e WHERE e.ot = o.ot AND e.hasta IS NULL) as espera_fecha,
               (SELECT l.nombre FROM asignaciones a JOIN legajos l ON a.legajo_mecanico = l.legajo WHERE a.ot = o.ot ORDER BY a.id DESC LIMIT 1) as mecanico,
               (SELECT ta.inicio FROM tiempos_actividad ta JOIN actividades a ON ta.actividad_id = a.id WHERE a.ot = o.ot AND ta.fin IS NULL ORDER BY ta.id DESC LIMIT 1) as inicio_curso
        FROM ordenes o
        JOIN unidades u ON o.patente = u.patente
        JOIN clientes c ON u.cliente_id = c.id
        WHERE o.ot != '0000' AND COALESCE(o.anulada,0) = 0
          -- La pantalla solo muestra las OT abiertas y las cerradas hoy. Se piden las cerradas en los últimos 2 días
          -- (margen por zona horaria; la pantalla aplica el filtro exacto) en vez de todo el historial.
          AND (o.estado_actual != 'Finalizada' OR o.fecha_cierre >= datetime('now', '-2 days'))
        ORDER BY CAST(o.ot AS INTEGER) DESC, o.fecha_apertura DESC
    `));
});

module.exports = router;
