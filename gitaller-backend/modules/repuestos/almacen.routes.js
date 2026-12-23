'use strict';
// Rutas de "almacén" del módulo de repuestos: códigos/escáner, ubicaciones, etiquetas, recepciones, proveedores e inventario físico.
// Se montan dentro de repuestos.routes.js (después del control de módulo apagado).
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const codigos = require('./codigos.service');
const ubic = require('./ubicaciones.service');
const rec = require('./recepciones.service');
const inv = require('./inventario.service');
const rpt = require('./reportes.service');

const ver = requireAuth(['repuesto_ver', 'repuesto_gestionar', 'repuesto_solicitar', 'repuesto_cargar', 'repuesto_confirmar']);
const gestionar = requireAuth(['repuesto_gestionar']);

const manejar = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message, ...(e.duplicada ? { duplicada: e.duplicada } : {}) });
        console.error('⚠️ repuestos (almacén):', e);
        res.status(500).json({ error: 'Error interno del servidor.' });
    }
};
const id = (req) => Number(req.params.id);

// ── Escáner y códigos ──
router.get('/escaneo', ver, manejar(async (req, res) => res.json(await codigos.resolver(req.query.codigo))));
router.get('/piezas/:id/codigos', ver, manejar(async (req, res) => res.json(await codigos.listarCodigos(id(req)))));
router.post('/piezas/:id/codigos', gestionar, manejar(async (req, res) => res.json(await codigos.agregarCodigo(id(req), req.body, req.usuario))));
router.delete('/codigos/:id', gestionar, manejar(async (req, res) => res.json(await codigos.quitarCodigo(id(req), req.usuario))));

// ── Depósitos, niveles y ubicaciones ──
router.get('/estructura', ver, manejar(async (req, res) => res.json(await ubic.estructura())));
router.post('/depositos', gestionar, manejar(async (req, res) => res.json(await ubic.crearDeposito(req.body))));
router.put('/depositos/:id', gestionar, manejar(async (req, res) => res.json(await ubic.actualizarDeposito(id(req), req.body))));
router.post('/niveles', gestionar, manejar(async (req, res) => res.json(await ubic.crearNivel(req.body))));
router.put('/niveles/orden', gestionar, manejar(async (req, res) => res.json(await ubic.reordenarNiveles(req.body?.ids))));
router.put('/niveles/:id', gestionar, manejar(async (req, res) => res.json(await ubic.actualizarNivel(id(req), req.body))));
router.get('/ubicaciones', ver, manejar(async (req, res) => res.json(await ubic.listarUbicaciones(req.query))));
router.post('/ubicaciones', gestionar, manejar(async (req, res) => res.json(await ubic.crearUbicacion(req.body))));
router.post('/ubicaciones/generar', gestionar, manejar(async (req, res) => res.json(await ubic.generarUbicaciones(req.body))));
router.put('/ubicaciones/:id', gestionar, manejar(async (req, res) => res.json(await ubic.actualizarUbicacion(id(req), req.body))));
router.get('/ubicaciones/:id/piezas', ver, manejar(async (req, res) => res.json(await ubic.piezasEnUbicacion(id(req)))));
router.get('/piezas/:id/ubicaciones', ver, manejar(async (req, res) => res.json(await ubic.ubicacionesDePieza(id(req)))));
router.put('/piezas/:id/ubicaciones', gestionar, manejar(async (req, res) => res.json(await ubic.asignarUbicaciones(id(req), req.body?.ubicaciones, req.usuario))));

// ── Etiquetas ──
router.get('/config-etiquetas', ver, manejar(async (req, res) => res.json(await ubic.leerEtiquetas())));
router.put('/config-etiquetas', gestionar, manejar(async (req, res) => res.json(await ubic.guardarEtiquetas(req.body))));

// ── Proveedores y recepciones ──
router.get('/proveedores', ver, manejar(async (req, res) => res.json(await rec.listarProveedores(req.query))));
router.post('/proveedores', gestionar, manejar(async (req, res) => res.json(await rec.crearProveedor(req.body, req.usuario))));
router.put('/proveedores/:id', gestionar, manejar(async (req, res) => res.json(await rec.actualizarProveedor(id(req), req.body, req.usuario))));
router.get('/recepciones', ver, manejar(async (req, res) => res.json(await rec.listarRecepciones(req.query))));
router.post('/recepciones', gestionar, manejar(async (req, res) => res.json(await rec.crearRecepcion(req.body, req.usuario))));
router.get('/recepciones/:id', ver, manejar(async (req, res) => res.json(await rec.detalle(id(req)))));
router.put('/recepciones/:id', gestionar, manejar(async (req, res) => res.json(await rec.actualizarRecepcion(id(req), req.body, req.usuario))));
router.post('/recepciones/:id/confirmar', gestionar, manejar(async (req, res) => res.json(await rec.confirmarRecepcion(id(req), req.body, req.usuario))));
router.post('/recepciones/:id/anular', gestionar, manejar(async (req, res) => res.json(await rec.anularRecepcion(id(req), req.body, req.usuario))));

// ── Inventario físico ──
router.get('/conteos', ver, manejar(async (req, res) => res.json(await inv.listar(req.query))));
router.post('/conteos', gestionar, manejar(async (req, res) => res.json(await inv.crear(req.body, req.usuario))));
router.get('/conteos/:id', ver, manejar(async (req, res) => res.json(await inv.detalle(id(req), req.query))));
router.post('/conteos/:id/contar', gestionar, manejar(async (req, res) => res.json(await inv.contar(id(req), req.body, req.usuario))));
router.post('/conteos/:id/aplicar', gestionar, manejar(async (req, res) => res.json(await inv.aplicar(id(req), req.body, req.usuario))));
router.post('/conteos/:id/cancelar', gestionar, manejar(async (req, res) => res.json(await inv.cancelar(id(req), req.usuario))));

// ── Reportes y devoluciones a proveedor ──
router.get('/reportes/reposicion', gestionar, manejar(async (req, res) => res.json(await rpt.reposicion(req.query))));
router.get('/reportes/valorizacion', gestionar, manejar(async (req, res) => res.json(await rpt.valorizacion(req.query))));
router.get('/reportes/rotacion', gestionar, manejar(async (req, res) => res.json(await rpt.rotacion(req.query))));
router.get('/reportes/sin-movimiento', gestionar, manejar(async (req, res) => res.json(await rpt.sinMovimiento(req.query))));
router.get('/devoluciones', gestionar, manejar(async (req, res) => res.json(await rpt.listarDevoluciones(req.query))));
router.get('/devoluciones/:id', gestionar, manejar(async (req, res) => res.json(await rpt.obtenerDevolucion(id(req)))));
router.post('/devoluciones', gestionar, manejar(async (req, res) => res.json(await rpt.crearDevolucion(req.body, req.usuario))));

module.exports = router;
