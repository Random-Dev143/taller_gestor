'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const t = require('./tablero.service');
const compras = require('./compras.service');
const claims = require('./claims.service');
const correo = require('./correo.service');
const indic = require('./indicadores.service');
const { responder500 } = require('../../services/errores');

const ver = requireAuth(['tablero_ver', 'tablero_gestionar']);
const verFacturacion = requireAuth(['tablero_ver', 'tablero_gestionar', 'factura_cargar']);
const gestionar = requireAuth(['tablero_gestionar']);
const cargarRepuestos = requireAuth(['turno_gestionar', 'repuesto_solicitar', 'repuesto_confirmar']);
const verRepuestosTurno = requireAuth(['turno_gestionar', 'turno_ver', 'repuesto_solicitar', 'repuesto_confirmar', 'tablero_ver', 'tablero_gestionar']);
const confirmarRepuestos = requireAuth(['repuesto_confirmar']);
const facturar = requireAuth(['factura_cargar']);
const admin = requireAuth(['usuario_gestionar']);

const manejar = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        return responder500(res, 'tablero', e, req);
    }
};
const num = (v) => Number(v);

router.get('/indicadores', ver, manejar(async (req, res) => res.json(await indic.indicadores(req.usuario, req.query))));
router.put('/indicadores/preferencias', ver, manejar(async (req, res) => res.json(await indic.guardarPreferencias(req.usuario, (req.body || {}).activos))));
router.get('/', ver, manejar(async (req, res) => res.json(await t.tablero())));
router.get('/tarjetas/:id/historial', ver, manejar(async (req, res) => res.json(await t.historial(num(req.params.id)))));
router.post('/tarjetas/:id/entregar', gestionar, manejar(async (req, res) => res.json(await t.entregar(num(req.params.id), req.usuario))));

// Repuestos del turno (vista turno / OT · repuesto · check)
router.get('/repuestos', ver, manejar(async (req, res) => res.json(await t.vistaRepuestos(req.query))));
router.get('/turnos/:id/repuestos', verRepuestosTurno, manejar(async (req, res) => res.json(await t.repuestosDeTurno(num(req.params.id)))));
router.post('/turnos/:id/repuestos', cargarRepuestos, manejar(async (req, res) => res.json(await t.cargarRepuestos(num(req.params.id), req.body, req.usuario))));
router.post('/turnos/:id/repuestos/pedir', cargarRepuestos, manejar(async (req, res) => res.json(await t.reenviarPedido(num(req.params.id), req.usuario))));
router.post('/turnos/:id/repuestos/confirmar-todos', confirmarRepuestos, manejar(async (req, res) => res.json(await t.confirmarTodos(num(req.params.id), req.body, req.usuario))));
router.post('/repuestos/:id/confirmar', confirmarRepuestos, manejar(async (req, res) => res.json(await t.confirmarRepuesto(num(req.params.id), req.body, req.usuario))));
router.delete('/repuestos/:id', cargarRepuestos, manejar(async (req, res) => res.json(await t.quitarRepuesto(num(req.params.id), req.usuario))));

// Diagnóstico
router.post('/turnos/:id/diagnostico', gestionar, manejar(async (req, res) => res.json(await t.marcarDiagnostico(num(req.params.id), req.body, req.usuario))));

// Facturas (vista OT · cliente · CUIT · c/c · factura)
router.get('/facturas', verFacturacion, manejar(async (req, res) => res.json(await t.vistaFacturas(req.query))));
// Facturación de arrastre: OT viejas ya entregadas cuya factura se importa más adelante (no alertan ni suman en «por facturar»).
router.get('/arrastre', verFacturacion, manejar(async (req, res) => res.json(req.query.hasta ? await require('./arrastre.service').vista(req.query.hasta) : await require('./arrastre.service').resumen())));
router.post('/arrastre', facturar, manejar(async (req, res) => res.json(await require('./arrastre.service').marcar((req.body || {}).hasta, req.usuario))));
router.delete('/arrastre/:ot', facturar, manejar(async (req, res) => res.json(await require('./arrastre.service').quitar(req.params.ot))));
router.get('/facturas/resumen', verFacturacion, manejar(async (req, res) => res.json(await t.resumenFacturas())));
router.get('/facturas/:ot', verFacturacion, manejar(async (req, res) => {
    const f = (await t.vistaFacturas({ ot: req.params.ot }))[0];
    if (!f) return res.status(404).json({ error: 'La OT no está finalizada o no existe.' });
    res.json(f);
}));
// «Reclamado»: PDI / garantía sin trabajos a cargo del cliente (se reclama a la marca en lugar de facturar).
router.post('/facturas/:ot/reclamar', requireAuth(['factura_cargar', 'ot_editar']), manejar(async (req, res) => res.json(await require('../../services/reclamable').reclamar(req.params.ot, ((req.usuario && (req.usuario.nombre_completo || req.usuario.email)) || ''), req.body))));
router.post('/facturas/:ot/claim-rechazado', requireAuth(['factura_cargar', 'ot_editar']), manejar(async (req, res) => res.json(await require('../../services/reclamable').rechazar(req.params.ot, (req.body || {}).causa, (req.usuario && (req.usuario.nombre_completo || req.usuario.email)) || ''))));
router.delete('/facturas/:ot/claim-rechazado', requireAuth(['factura_cargar', 'ot_editar']), manejar(async (req, res) => res.json(await require('../../services/reclamable').quitarRechazo(req.params.ot, (req.usuario && (req.usuario.nombre_completo || req.usuario.email)) || ''))));
router.post('/facturas/:ot/extra', facturar, manejar(async (req, res) => res.json(await require('./facturas-extra.service').agregar(req.params.ot, req.body, req.usuario))));
router.delete('/facturas/:ot/extra/:id', facturar, manejar(async (req, res) => res.json(await require('./facturas-extra.service').quitar(req.params.ot, req.params.id, req.usuario))));
router.post('/facturas/:ot/entregar', requireAuth(['tablero_gestionar', 'factura_cargar']), manejar(async (req, res) => res.json(await t.entregarOt(req.params.ot, req.usuario))));
router.get('/facturas/:ot/detalle', verFacturacion, manejar(async (req, res) => res.json(await compras.detalle(req.params.ot))));
router.put('/facturas/:ot/importes', facturar, manejar(async (req, res) => res.json(await compras.guardarImportes(req.params.ot, req.body, req.usuario))));
router.put('/facturas/:ot/claim', facturar, manejar(async (req, res) => res.json(await claims.asignar(req.params.ot, (req.body || {}).numero, req.usuario))));
router.get('/claims', verFacturacion, manejar(async (req, res) => res.json(await claims.listar(req.query.q))));
router.post('/facturas/:ot/compras', facturar, manejar(async (req, res) => res.json(await compras.crear(req.params.ot, req.body, req.usuario))));
router.put('/compras/:id', facturar, manejar(async (req, res) => res.json(await compras.actualizar(num(req.params.id), req.body, req.usuario))));
router.delete('/compras/:id', facturar, manejar(async (req, res) => res.json(await compras.anular(num(req.params.id), (req.body || {}).motivo, req.usuario))));
router.get('/compras/proveedores', verFacturacion, manejar(async (req, res) => res.json(await compras.proveedores(req.query.q))));
router.post('/facturas/:ot', facturar, manejar(async (req, res) => res.json(await t.cargarFactura(req.params.ot, req.body, req.usuario))));
router.delete('/facturas/:ot', facturar, manejar(async (req, res) => res.json(await t.quitarFactura(req.params.ot, req.usuario))));
router.put('/clientes/:id/cuenta-corriente', facturar, manejar(async (req, res) => res.json(await t.cuentaCorriente(num(req.params.id), req.body, req.usuario))));

// Correo del pedido de repuestos (la clave nunca se devuelve)
router.get('/correo', admin, manejar(async (req, res) => res.json(await correo.leer())));
router.put('/correo', admin, manejar(async (req, res) => res.json(await correo.guardar(req.body))));
router.post('/correo/probar', admin, manejar(async (req, res) => res.json(await correo.probar())));

module.exports = router;
