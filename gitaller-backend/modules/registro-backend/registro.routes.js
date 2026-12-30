'use strict';
// Registro del backend (archivos del disco) y estado del proceso. Se complementa con routes/sistema.js (rendimiento y base). Solo quien gestiona usuarios o ve auditoría.
const express = require('express');
const fs = require('fs');
const path = require('path');
const registro = require('../../utils/registro-sistema');
const { appFolder } = require('../../db/connection');

const router = express.Router();
const PERMISOS = ['usuario_gestionar', 'rol_gestionar', 'auditoria_ver'];
const puede = (req, res, next) => ((req.usuario.permisos || []).some((p) => PERMISOS.includes(p)) ? next() : res.status(403).json({ error: 'No tiene los permisos necesarios para ver el registro del backend.' }));
const tam = (f) => { try { return fs.statSync(f).size; } catch (_) { return 0; } };
const mb = (b) => Math.round((b / 1048576) * 10) / 10;
const limpio = (s, n) => String(s === undefined || s === null ? '' : s).replace(/[\r\n\t]+/g, ' ').slice(0, n);

router.get('/resumen', puede, (req, res) => {
    const db = path.join(appFolder, 'taller.db');
    res.json({ ...registro.resumen(), base_mb: mb(tam(db)), wal_mb: mb(tam(`${db}-wal`)) });
});
router.get('/registros', puede, (req, res) => {
    const { dia, nivel, q, origen, limite } = req.query;
    res.json(registro.consultar({ dia: /^\d{4}-\d{2}-\d{2}$/.test(dia || '') ? dia : undefined, nivel, q, origen, limite }));
});
router.get('/descargar', puede, (req, res) => {
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(req.query.dia || '') ? req.query.dia : registro.hoy();
    const lineas = registro.consultar({ dia, limite: 1000 }).registros.reverse();
    // Texto legible, una línea por registro, listo para mandar por mail.
    const txt = lineas.map((r) => `${r.t.replace('T', ' ')} [${r.n.toUpperCase().padEnd(5)}] ${r.o}: ${r.m}`).join('\n');
    res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="registro-backend-${dia}.txt"` }).send(txt || 'Sin registros ese día.');
});

// Los equipos avisan cuando recuperan la conexión: así queda constancia del corte aunque el backend no pudiera anotarlo.
const reportes = new Map();
router.post('/cliente', (req, res) => {
    const clave = req.usuario.id; const ahora = Date.now();
    const antes = (reportes.get(clave) || []).filter((t) => ahora - t < 60000);
    if (antes.length >= 10) return res.json({ ok: true });
    reportes.set(clave, [...antes, ahora]);
    const b = req.body || {};
    const seg = Math.max(0, Math.min(Number(b.segundos) || 0, 86400 * 7));
    registro.registrar('warn', 'cliente', `Un equipo (${limpio(req.ip, 60)}) estuvo ${seg} s sin poder comunicarse con el backend. Desde ${limpio(b.desde, 40)} hasta ${limpio(b.hasta, 40)}. Pantalla: ${limpio(b.pantalla, 80)}. Motivo: ${limpio(b.motivo, 160) || 'sin respuesta'}.`);
    res.json({ ok: true });
});

module.exports = router;
