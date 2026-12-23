'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const c = require('./contabilidad.service');
const cierre = require('./cierre.service');
const { manejar } = require('./http');

const ver = requireAuth(['contabilidad_ver', 'contabilidad_gestionar']);
const gestionar = requireAuth(['contabilidad_gestionar']);
const id = (req) => Number(req.params.id);

router.get('/config', ver, manejar(async () => ({ roles: c.ROLES, tipos: c.TIPOS_CUENTA, estado: c.estadoSincronizacion() })));
router.get('/plan', ver, manejar(() => c.listarCuentas()));
router.post('/plan', gestionar, manejar((req) => c.crearCuenta(req.body || {})));
router.put('/plan/:id', gestionar, manejar((req) => c.actualizarCuenta(id(req), req.body || {})));

router.get('/diario', ver, manejar((req) => c.diario(req.query)));
router.get('/asientos/:id', ver, manejar((req) => c.obtenerAsiento(id(req))));
router.post('/asientos', gestionar, manejar((req) => c.crearAsientoManual(req.body || {}, req.usuario)));
router.post('/asientos/:id/contraasentar', gestionar, manejar((req) => c.contraasentar(id(req), req.body || {}, req.usuario)));
router.get('/mayor/:cuenta', ver, manejar((req) => c.mayor({ cuenta_id: Number(req.params.cuenta), desde: req.query.desde, hasta: req.query.hasta })));
router.get('/balance', ver, manejar((req) => c.sumasYSaldos(req.query)));
router.get('/resultados', ver, manejar((req) => c.estadoResultados(req.query)));

router.get('/iva/ventas', ver, manejar((req) => c.libroIvaVentas(req.query.periodo)));
router.get('/iva/compras', ver, manejar((req) => c.libroIvaCompras(req.query.periodo)));
router.get('/iva/posicion', ver, manejar((req) => c.posicionIva(req.query.periodo)));

router.get('/periodos', ver, manejar(() => c.listarPeriodos()));
router.post('/periodos/:periodo/cerrar', gestionar, manejar((req) => c.cerrarPeriodo(req.params.periodo, req.usuario)));
router.post('/periodos/:periodo/reabrir', gestionar, manejar((req) => c.reabrirPeriodo(req.params.periodo, req.body?.motivo, req.usuario)));
router.post('/sincronizar', gestionar, manejar(() => c.sincronizar()));

// Todo lo que el contador necesita de un mes, en una sola respuesta (el cierre mensual en Excel se arma con esto)
router.get('/cierre/:periodo', ver, manejar((req) => cierre.paqueteMensual(req.params.periodo)));

module.exports = router;
