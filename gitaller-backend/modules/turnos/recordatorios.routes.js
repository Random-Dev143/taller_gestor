'use strict';
const express = require('express');
const srv = require('./recordatorios.service');
const router = express.Router();
const ok = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
};
router.get('/', ok(() => srv.estado()));
router.put('/', ok((req) => srv.guardar(req.body)));
router.post('/prueba', ok((req) => srv.prueba((req.body || {}).para)));
router.post('/revisar', ok(() => srv.revisar({ forzar: true })));
router.get('/registro', ok((req) => srv.registro({ limite: req.query.limite })));
module.exports = router;
