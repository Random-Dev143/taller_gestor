'use strict';
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middlewares/auth');
const xlsx = require('../services/exportar-xlsx');

// POST /api/exportar/xlsx  { titulo, subtitulo, nombre, hojas: [{ nombre, columnas: [{ titulo, tipo }], filas: [[...]] }] }
// Convierte en planilla lo que la pantalla ya muestra. Alcanza con estar logueado: los datos
// vienen de pantallas que la persona ya pudo ver.
router.post('/xlsx', requireAuth([]), async (req, res) => {
    try {
        const buf = await xlsx.generar(req.body || {});
        const nombre = String((req.body && req.body.nombre) || 'exportacion').replace(/[^\w.\- áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 80);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(nombre)}.xlsx`);
        res.send(Buffer.from(buf));
    } catch (e) {
        res.status(e.status || 500).json({ error: e.status ? e.message : 'No se pudo armar la planilla.' });
    }
});

module.exports = router;
