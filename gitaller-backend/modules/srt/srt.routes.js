'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const srt = require('./srt.service');

const ver = requireAuth(['srt_ver', 'srt_cargar', 'srt_gestionar', 'ot_editar', 'tarea_gestionar_todas']);
const cargar = requireAuth(['srt_cargar', 'srt_gestionar']);
const gestionar = requireAuth(['srt_gestionar']);

const manejar = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        console.error('⚠️ srt:', e);
        res.status(500).json({ error: 'Error interno del servidor.' });
    }
};

router.get('/buscar', ver, manejar(async (req, res) => res.json(await srt.buscar(req.query))));
router.get('/:id', ver, manejar(async (req, res) => res.json(await srt.obtener(Number(req.params.id)))));
router.post('/', cargar, manejar(async (req, res) => res.json(await srt.crear(req.body, req.usuario))));
router.put('/:id', gestionar, manejar(async (req, res) => res.json(await srt.actualizar(Number(req.params.id), req.body, req.usuario))));
router.post('/:id/uso', ver, manejar(async (req, res) => res.json(await srt.registrarUso(Number(req.params.id)))));
router.post('/importar', gestionar, manejar(async (req, res) => res.json(await srt.importar(req.body?.filas, req.usuario))));

module.exports = router;
