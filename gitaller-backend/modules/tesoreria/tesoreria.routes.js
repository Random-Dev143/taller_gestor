'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const t = require('./tesoreria.service');
const conta = require('../contabilidad/contabilidad.service');
const { manejar } = require('../contabilidad/http');

const ver = requireAuth(['tesoreria_ver', 'tesoreria_gestionar', 'contabilidad_ver']);
const gestionar = requireAuth(['tesoreria_gestionar']);
const id = (req) => Number(req.params.id);

router.get('/', ver, manejar((req) => t.listarTesorerias({ incluir_inactivas: req.query.todas === '1' })));
router.post('/', gestionar, manejar((req) => t.crearTesoreria(req.body || {})));
router.put('/:id', gestionar, manejar((req) => t.actualizarTesoreria(id(req), req.body || {})));
router.get('/libro/:id', ver, manejar(async (req) => { const x = await t.obtenerTesoreria(id(req), false); return conta.mayor({ cuenta_id: x.cuenta_id, desde: req.query.desde, hasta: req.query.hasta }); }));

router.get('/movimientos', ver, manejar((req) => t.listarMovimientos(req.query)));
router.post('/movimientos', gestionar, manejar((req) => t.crearMovimiento(req.body || {}, req.usuario)));
router.post('/movimientos/:id/anular', gestionar, manejar((req) => t.anularMovimiento(id(req), req.body || {}, req.usuario)));

router.get('/arqueos', ver, manejar((req) => t.listarArqueos(req.query)));
router.post('/arqueos', gestionar, manejar((req) => t.crearArqueo(req.body || {}, req.usuario)));

router.get('/extracto/:id', ver, manejar((req) => t.listarExtracto({ ...req.query, tesoreria_id: id(req) })));
router.post('/extracto/:id/importar', gestionar, manejar((req) => t.importarExtracto(id(req), req.body?.filas)));
router.post('/extracto/:id/auto', gestionar, manejar((req) => t.autoConciliar(id(req), { dias: Number(req.body?.dias) || 3 }, req.usuario)));
router.get('/extracto/:id/resumen', ver, manejar((req) => t.resumenConciliacion(id(req), req.query)));
router.get('/extractos/:id/candidatos', ver, manejar((req) => t.candidatos(id(req))));
router.post('/extractos/:id/conciliar', gestionar, manejar((req) => t.conciliar(id(req), req.body?.linea_id, req.usuario)));
router.post('/extractos/:id/desconciliar', gestionar, manejar((req) => t.desconciliar(id(req))));
router.post('/extractos/:id/movimiento', gestionar, manejar((req) => t.crearMovimientoDesdeExtracto(id(req), req.body || {}, req.usuario)));

router.get('/cheques', ver, manejar((req) => t.listarCheques(req.query)));
router.get('/cheques/resumen', ver, manejar(() => t.resumenCheques()));
router.post('/cheques/:id/depositar', gestionar, manejar((req) => t.depositarCheque(id(req), req.body || {})));
router.post('/cheques/:id/debitar', gestionar, manejar((req) => t.debitarCheque(id(req), req.body || {})));
router.post('/cheques/:id/rechazar', gestionar, manejar((req) => t.rechazarCheque(id(req), req.body || {}, req.usuario)));

module.exports = router;
