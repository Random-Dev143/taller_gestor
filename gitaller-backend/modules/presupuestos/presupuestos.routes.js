'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const svc = require('./presupuestos.service');

const ver = requireAuth(['turno_ver', 'turno_gestionar']);
const gestionar = requireAuth(['turno_gestionar']);

const manejar = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        return responder500(res, 'presupuestos', e, req);
    }
};

router.get('/clientes/buscar', ver, manejar((req) => svc.buscarClientes(req.query.q)));
router.get('/piezas', ver, manejar((req) => require('../repuestos/repuestos.service').buscar({ q: req.query.q, limite: 15 })));
router.get('/resumen', ver, manejar(() => svc.resumen()));
router.get('/', ver, manejar((req) => svc.listar({ ...req.query, ultimas: req.query.todas !== '1' })));
router.get('/:id', ver, manejar((req) => svc.obtener(Number(req.params.id))));
const finanzas = require('../finanzas/finanzas.service');
const { responder500 } = require('../../services/errores');
router.post('/', gestionar, manejar(async (req) => {
    await finanzas.exigirClienteHabilitado({ cliente_nombre: req.body?.cliente, patente: req.body?.patente }, req.usuario);
    return svc.crear(req.body || {}, req.usuario);
}));
router.put('/:id', gestionar, manejar((req) => svc.actualizar(Number(req.params.id), req.body || {}, req.usuario)));
router.post('/:id/version', gestionar, manejar((req) => svc.nuevaVersion(Number(req.params.id), req.usuario)));
router.post('/:id/estado', gestionar, manejar((req) => svc.cambiarEstado(Number(req.params.id), req.body || {}, req.usuario)));
router.post('/:id/turno', gestionar, manejar((req) => svc.generarTurno(Number(req.params.id), req.body || {}, req.usuario)));
router.post('/:id/pasar-a-ot', gestionar, manejar((req) => svc.pasarARepuestosOT(Number(req.params.id), req.body || {}, req.usuario)));

module.exports = router;
