'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const f = require('./finanzas.service');

const ver = requireAuth(['finanzas_ver', 'finanzas_gestionar', 'finanzas_cobrar', 'finanzas_bloquear', 'finanzas_configurar', 'factura_cargar']);
const gestionar = requireAuth(['finanzas_gestionar']);
const cobrar = requireAuth(['finanzas_cobrar', 'finanzas_gestionar']);
const bloquear = requireAuth(['finanzas_bloquear']);
const configurar = requireAuth(['finanzas_configurar']);

const { manejar } = require('../contabilidad/http');
const id = (req) => Number(req.params.id);

// Configuración y datos de referencia (tipos, condiciones de IVA, medios de cobro)
router.get('/config', ver, manejar(async () => ({ config: await f.leerConfig(), tipos: f.TIPOS, condiciones_iva: f.CONDICIONES_IVA, medios: f.MEDIOS })));
router.put('/config', configurar, manejar((req) => f.guardarConfig(req.body || {})));
router.get('/resumen', ver, manejar(() => f.resumen()));

// Comprobantes
router.get('/comprobantes', ver, manejar((req) => f.listarComprobantes(req.query)));
router.post('/comprobantes', gestionar, manejar(async (req) => {
    const d = req.body || {};
    if (d.tipo === 'X' && d.emitir) return f.registrarX(d, req.usuario);
    if (d.registrar_externo) return f.registrarExterno(d, req.usuario);
    return f.crearComprobante(d, req.usuario);
}));
router.post('/comprobantes/consolidar', gestionar, manejar((req) => f.consolidarX(req.body || {}, req.usuario)));
router.get('/comprobantes/:id', ver, manejar((req) => f.obtenerComprobante(id(req))));
router.put('/comprobantes/:id', gestionar, manejar((req) => f.actualizarBorrador(id(req), req.body || {}, req.usuario)));
router.post('/comprobantes/:id/emitir', gestionar, manejar(async (req) => {
    const c = await f.obtenerComprobante(id(req));
    return c.tipo === 'X' ? f.emitirX(c.id, req.usuario) : f.emitirExterno(c.id, req.body || {}, req.usuario);
}));
router.post('/comprobantes/:id/anular', gestionar, manejar((req) => f.anularComprobante(id(req), req.body || {}, req.usuario)));

// Cobranzas
router.get('/cobranzas', ver, manejar((req) => f.listarCobranzas(req.query)));
router.post('/cobranzas', cobrar, manejar((req) => f.crearCobranza(req.body || {}, req.usuario)));
router.get('/cobranzas/:id', ver, manejar((req) => f.obtenerCobranza(id(req))));
router.post('/cobranzas/:id/anular', cobrar, manejar((req) => f.anularCobranza(id(req), req.body || {}, req.usuario)));

// Clientes: cuenta corriente, deuda y bloqueo
router.get('/deudores', ver, manejar((req) => f.deudores({ solo_alertas: req.query.alertas === '1' })));
router.get('/clientes/buscar', ver, manejar((req) => f.buscarClientes(req.query.q)));
router.get('/clientes/:id/cuenta', ver, manejar((req) => f.cuentaCorriente(id(req), req.query)));
router.get('/clientes/:id/deuda', requireAuth([]), manejar((req) => f.estadoDeuda(id(req))));
router.put('/clientes/:id', gestionar, manejar((req) => f.actualizarClienteFinanzas(id(req), req.body || {})));
router.post('/clientes/:id/bloqueo', bloquear, manejar((req) => f.bloquearCliente(id(req), req.body || {}, req.usuario)));

// Venta de mostrador (repuestos sin OT)
const mostrador = require('./mostrador.service');
const vender = requireAuth(['mostrador_vender', 'finanzas_gestionar']);
router.get('/mostrador/piezas', vender, manejar((req) => require('../repuestos/repuestos.service').buscar({ q: req.query.q, limite: 15 })));
router.get('/mostrador', ver, manejar((req) => mostrador.listar(req.query)));
router.post('/mostrador', vender, manejar((req) => mostrador.vender(req.body || {}, req.usuario)));
router.get('/mostrador/:id', ver, manejar((req) => mostrador.obtener(id(req))));
router.post('/mostrador/:id/anular', vender, manejar((req) => mostrador.anular(id(req), req.body || {}, req.usuario)));

// Rentabilidad por OT, cliente, tipo de servicio o mes
router.get('/rentabilidad', ver, manejar((req) => require('./rentabilidad.service').rentabilidad(req.query)));

module.exports = router;
