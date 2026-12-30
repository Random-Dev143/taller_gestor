const express = require('express');
const router = express.Router();
const actividadesService = require('./actividades.service');
const { requireAuth } = require('../../middlewares/auth');
const { exigirIdentidad } = require('../auditoria/identidad');
const { exigir } = require('../../middlewares/permisos');
// Armar, corregir o borrar tareas y tiempos de cualquier OT es del jefe o de quien edita OT; el mecánico solo opera las suyas (estado, informe, tiempos propios).
const gestiona = exigir('tarea_gestionar_todas', 'ot_editar');

function manejarError(error, res) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    throw error;
}

// Vista del jefe de taller: qué hace cada mecánico ahora, qué tiene pendiente y cuántas horas lleva hoy. Solo quien gestiona las tareas.
router.get('/equipo', requireAuth(['tarea_gestionar_todas']), async (req, res) => {
    res.json(await actividadesService.equipo());
});

router.post('/orden/:ot', gestiona, async (req, res) => {
    try {
        res.json(await actividadesService.asignarAOrden(req.params.ot, req.body));
    } catch (error) { manejarError(error, res); }
});

router.put('/tiempos/:id', gestiona, async (req, res) => {
    res.json(await actividadesService.corregirTiempo(req.params.id, req.body));
});

// POST /:id/estado — POR MECÁNICO: cada integrante del equipo tiene su propio
// play/pausa/finalizar, totalmente independiente del resto.
router.post('/:id/estado', exigirIdentidad('legajo_mecanico'), async (req, res) => {
    try {
        res.json(await actividadesService.cambiarEstadoMiembro(req.params.id, req.body));
    } catch (error) { manejarError(error, res); }
});

router.post('/:id/cerrar-jefe', gestiona, async (req, res) => {
    res.json(await actividadesService.cerrarPorJefe(req.params.id));
});

router.post('/:id/informe', exigirIdentidad('legajo_mecanico'), async (req, res) => {
    try {
        res.json(await actividadesService.guardarInforme(req.params.id, req.body));
    } catch (error) { manejarError(error, res); }
});

router.delete('/:id', gestiona, async (req, res) => {
    res.json(await actividadesService.eliminar(req.params.id));
});

// Avisos de espera vencida para un mecánico (llegó el repuesto, volvió el trabajo de terceros...).
// La fecha se conserva: el aviso sigue hasta que alguien acepta el cambio en la OT.
router.get('/mecanico/:legajo/esperas', exigirIdentidad('params.legajo'), async (req, res) => {
    res.json(await require('../../services/ot-esperas.service').listarVigentes({ soloVencidas: true, legajo: req.params.legajo }));
});

router.get('/mecanico/:legajo', exigirIdentidad('params.legajo'), async (req, res) => {
    res.json(await actividadesService.listarPorMecanico(req.params.legajo));
});

router.post('/:id/tiempos', exigirIdentidad('legajo_mecanico'), async (req, res) => {
    try {
        res.json(await actividadesService.agregarTiempo(req.params.id, req.body));
    } catch (error) { manejarError(error, res); }
});

router.delete('/tiempos/:id', gestiona, async (req, res) => {
    res.json(await actividadesService.eliminarTiempo(req.params.id));
});

router.put('/:id', gestiona, async (req, res) => {
    res.json(await actividadesService.actualizar(req.params.id, req.body));
});

module.exports = router;
