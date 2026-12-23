'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const c = require('./compras.service');
const rec = require('../repuestos/recepciones.service');
const { manejar } = require('../contabilidad/http');

const ver = requireAuth(['compras_gestionar', 'compras_pagar', 'finanzas_ver', 'contabilidad_ver']);
const gestionar = requireAuth(['compras_gestionar']);
const pagar = requireAuth(['compras_pagar', 'compras_gestionar']);
const id = (req) => Number(req.params.id);

router.get('/config', ver, manejar(async () => ({ tipos: c.TIPOS, medios: c.MEDIOS })));
router.get('/resumen', ver, manejar(() => c.resumenCompras()));
router.get('/agenda', ver, manejar((req) => c.agendaPagos(req.query)));
// Los proveedores son los mismos de Repuestos, pero acá se pueden consultar y dar de alta aunque el módulo de repuestos esté apagado.
router.get('/proveedores', ver, manejar((req) => rec.listarProveedores(req.query)));
router.post('/proveedores', gestionar, manejar((req) => rec.crearProveedor(req.body || {}, req.usuario)));
router.get('/proveedores/saldos', ver, manejar(() => c.proveedoresConSaldo()));
router.get('/proveedores/:id/cuenta', ver, manejar((req) => c.cuentaProveedor(id(req))));
router.get('/comprobantes', ver, manejar((req) => c.listarCompras(req.query)));
router.post('/comprobantes', gestionar, manejar((req) => c.crearCompra(req.body || {}, req.usuario)));
router.get('/comprobantes/:id', ver, manejar((req) => c.obtenerCompra(id(req))));
router.post('/comprobantes/:id/anular', gestionar, manejar((req) => c.anularCompra(id(req), req.body || {}, req.usuario)));
router.get('/pagos', ver, manejar((req) => c.listarPagos(req.query)));
router.post('/pagos', pagar, manejar((req) => c.crearPago(req.body || {}, req.usuario)));
router.get('/pagos/:id', ver, manejar((req) => c.obtenerPago(id(req))));
router.post('/pagos/:id/anular', pagar, manejar((req) => c.anularPago(id(req), req.body || {}, req.usuario)));

module.exports = router;
