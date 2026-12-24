'use strict';
// /api/crm — seguimientos (calendario de llamadas), encuestas/NPS, reclamos, retrabajos y producción por persona.
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const seg = require('./seguimientos.service');
const proximo = require('./proximo-servicio.service');
const encuestas = require('./encuestas.service');
const reclamos = require('./reclamos.service');
const retrabajos = require('./retrabajos.service');
const produccion = require('./produccion.service');
const inactivos = require('./clientes-inactivos.service');
const tableros = require('./tableros.service');
const f = require('./fechas');
const { responder500 } = require('../../services/errores');

const quien = (req) => (req.usuario && (req.usuario.nombre_completo || req.usuario.email)) || '';
const GESTIONA = requireAuth(['crm_gestionar']);
const manejar = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        return responder500(res, 'crm', e, req);
    }
};

// Seguimientos
router.get('/resumen', manejar((req) => seg.resumen({ forzar: req.query.forzar === '1' })));
router.get('/seguimientos', manejar((req) => seg.listar({ ...req.query, asignado: req.query.mios === '1' ? quien(req) : req.query.asignado })));
router.get('/calendario', manejar((req) => seg.calendario({ ...req.query, asignado: req.query.mios === '1' ? quien(req) : req.query.asignado })));
router.get('/seguimientos/:id', manejar((req) => seg.obtener(Number(req.params.id))));
router.get('/seguimientos/:id/historial', manejar((req) => seg.historial(Number(req.params.id))));
router.post('/seguimientos/:id/contacto', GESTIONA, manejar((req) => seg.registrarContacto(Number(req.params.id), req.body || {}, quien(req))));
router.post('/seguimientos/:id/tomar', GESTIONA, manejar((req) => seg.tomar(Number(req.params.id), quien(req))));
router.get('/proximos-servicios/repuestos', manejar((req) => require('./repuestos-sugeridos.service').sugerir(req.query.patente)));
router.get('/proximos-servicios', manejar(async (req) => {
    const todos = await proximo.calcular(req.query.patente ? { patente: String(req.query.patente) } : {});
    const lim = Number(req.query.dias);
    const tope = Number.isFinite(lim) ? f.sumarDias(f.hoy(), lim) : null;
    return todos.filter(x => !tope || x.vence <= tope).sort((a, b) => a.vence.localeCompare(b.vence)).slice(0, 500);
}));

// Encuestas / NPS
router.get('/nps', manejar((req) => encuestas.resumen(req.query)));
router.get('/encuestas/otra-marca', manejar(() => encuestas.pendientesOtraMarca()));
router.post('/encuestas/descartar-otra-marca', GESTIONA, manejar((req) => encuestas.descartarOtraMarca(quien(req))));
router.get('/encuestas/:id/motivo-sugerido', manejar((req) => encuestas.motivoSugerido(Number(req.params.id))));
router.post('/encuestas/:id/descartar', GESTIONA, manejar((req) => encuestas.descartar(Number(req.params.id), req.body || {}, quien(req))));
router.post('/encuestas/:id/respuesta', GESTIONA, manejar((req) => encuestas.cargar(Number(req.params.id), req.body || {}, quien(req))));

// Reclamos
router.get('/reclamos/resumen', manejar(() => reclamos.resumen()));
router.get('/reclamos', manejar((req) => reclamos.listar(req.query)));
router.get('/reclamos/:id', manejar((req) => reclamos.detalle(Number(req.params.id))));
router.post('/reclamos', GESTIONA, manejar((req) => reclamos.crear(req.body || {}, quien(req))));
router.post('/reclamos/:id/acciones', GESTIONA, manejar((req) => reclamos.agregarAccion(Number(req.params.id), req.body || {})));
router.post('/reclamos/acciones/:id/cumplir', GESTIONA, manejar((req) => reclamos.cumplirAccion(Number(req.params.id), req.body || {}, quien(req))));
router.post('/reclamos/:id/resolver', GESTIONA, manejar((req) => reclamos.resolver(Number(req.params.id), req.body || {}, quien(req))));

// Retrabajos
router.get('/retrabajos/estadisticas', manejar((req) => retrabajos.estadisticas(req.query)));
router.get('/retrabajos', manejar((req) => retrabajos.listar(req.query)));
router.get('/retrabajos/:ot', manejar((req) => retrabajos.detalle(req.params.ot)));
router.put('/retrabajos/:ot', GESTIONA, manejar((req) => retrabajos.guardar(req.params.ot, req.body || {}, quien(req))));

// Clientes que dejaron de venir
router.get('/inactivos', manejar((req) => inactivos.listar(req.query)));
router.post('/inactivos/:clienteId/seguimiento', GESTIONA, manejar((req) => inactivos.crearSeguimiento(Number(req.params.clienteId))));

// Tableros: la plata de la gerencia solo la ven quienes tienen permiso de informes financieros.
router.get('/tablero/gerencia', requireAuth(['informe_financiero']), manejar((req) => tableros.gerencia(req.query)));
router.get('/tablero/repuestos', requireAuth(['informe_financiero', 'repuesto_ver', 'repuesto_gestionar']), manejar((req) => tableros.repuestos(req.query)));

// Producción por persona: ver a otros requiere crm_ver_todos.
router.get('/personas', manejar(async (req) => ((req.usuario.permisos || []).includes('crm_ver_todos')
    ? produccion.personas() : [{ id: req.usuario.id, nombre: req.usuario.nombre_completo, legajo: req.usuario.legajo }])));
router.get('/produccion', manejar((req) => {
    const verTodos = (req.usuario.permisos || []).includes('crm_ver_todos');
    const persona = verTodos ? String(req.query.persona || req.usuario.id) : String(req.usuario.id);
    return produccion.consultar({ persona, desde: req.query.desde, hasta: req.query.hasta }, req.usuario);
}));

module.exports = router;
