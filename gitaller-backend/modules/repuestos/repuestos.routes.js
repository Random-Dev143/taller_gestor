'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const rep = require('./repuestos.service');
const configModulos = require('../../services/config-modulos');

const ver = requireAuth(['repuesto_ver', 'repuesto_gestionar', 'repuesto_solicitar', 'repuesto_cargar', 'repuesto_confirmar']);
const cargar = requireAuth(['repuesto_cargar', 'repuesto_gestionar']);
const gestionar = requireAuth(['repuesto_gestionar']);
const solicitar = requireAuth(['repuesto_solicitar']);
const confirmar = requireAuth(['repuesto_confirmar']);
const anular = requireAuth(['repuesto_solicitar', 'repuesto_confirmar']);

// Con el módulo apagado (Configuración) no responde nada: el taller funciona igual sin repuestos.
router.use(async (req, res, next) => {
    try {
        if ((await configModulos.leer()).repuestos_modo === 'apagado') return res.status(409).json({ error: 'El módulo de repuestos está desactivado en Configuración.' });
        next();
    } catch (e) { next(e); }
});

// Códigos/escáner, ubicaciones, etiquetas, recepciones, proveedores e inventario físico.
router.use(require('./almacen.routes'));

const manejar = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        console.error('⚠️ repuestos:', e);
        res.status(500).json({ error: 'Error interno del servidor.' });
    }
};

// ── Catálogo y stock ──
router.get('/buscar', ver, manejar(async (req, res) => res.json(await rep.buscar(req.query))));
router.get('/stock-bajo', ver, manejar(async (req, res) => res.json(await rep.stockBajo())));
router.post('/piezas', cargar, manejar(async (req, res) => res.json(await rep.crearPieza(req.body, req.usuario))));
router.get('/piezas/:id', ver, manejar(async (req, res) => res.json(await rep.obtenerPieza(Number(req.params.id)))));
router.put('/piezas/:id', gestionar, manejar(async (req, res) => res.json(await rep.actualizarPieza(Number(req.params.id), req.body, req.usuario))));
router.get('/piezas/:id/kardex', ver, manejar(async (req, res) => res.json(await rep.kardex(Number(req.params.id), req.query))));
router.post('/piezas/:id/ingreso', gestionar, manejar(async (req, res) => res.json(await rep.ingresar(Number(req.params.id), req.body, req.usuario))));
router.post('/piezas/:id/ajuste-negativo', gestionar, manejar(async (req, res) => res.json(await rep.ajustarNegativo(Number(req.params.id), req.body, req.usuario))));

// ── Pedidos de repuestos a las OT ──
router.get('/pendientes', confirmar, manejar(async (req, res) => res.json(await rep.pendientes())));
router.get('/pendientes/resumen', ver, manejar(async (req, res) => res.json(await rep.resumenPendientes())));
router.get('/ot/:ot', ver, manejar(async (req, res) => res.json(await rep.listarPorOt(req.params.ot))));
router.post('/ot/:ot/solicitar', solicitar, manejar(async (req, res) => res.json(await rep.solicitar(req.params.ot, req.body, req.usuario))));
router.post('/cargos/:id/confirmar', confirmar, manejar(async (req, res) => res.json(await rep.confirmar(Number(req.params.id), req.body, req.usuario))));
router.post('/cargos/:id/codigo', confirmar, manejar(async (req, res) => res.json(await rep.completarCodigo(Number(req.params.id), req.body, req.usuario))));
router.post('/cargos/:id/rechazar', confirmar, manejar(async (req, res) => res.json(await rep.rechazar(Number(req.params.id), req.body, req.usuario))));
router.post('/cargos/:id/anular', anular, manejar(async (req, res) => res.json(await rep.anular(Number(req.params.id), req.body, req.usuario))));

module.exports = router;
