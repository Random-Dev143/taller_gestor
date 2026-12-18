'use strict';
const express = require('express');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const router = express.Router();
const { run, get, DB_PATH } = require('../config/database');
const { requireAuth } = require('../middlewares/auth');
const { esLoopback } = require('../middlewares/seguridad');
const seg = require('../services/seguridad.service');
const backupCifrado = require('../utils/backup-cifrado');

const dirDatos = () => path.dirname(DB_PATH);

// GET /api/seguridad  → estado general para la pantalla de Configuración.
router.get('/', requireAuth(['usuario_gestionar']), async (req, res) => {
    const cfg = await get(`SELECT backup_cifrado FROM configuracion WHERE id = 1`);
    const admin = await get(`SELECT password_hash FROM usuarios WHERE email = 'admin@gitaller.com'`);
    res.json({
        backup_cifrado: !!(cfg && cfg.backup_cifrado),
        clave_backup_existe: fs.existsSync(path.join(dirDatos(), 'backup.key')),
        // Avisa si el administrador de fábrica todavía tiene la contraseña que viene por defecto.
        admin_con_clave_por_defecto: !!(admin && bcrypt.compareSync('gitaller123', admin.password_hash)),
        bloqueo: { max_fallos: seg.MAX_FALLOS, minutos: seg.BLOQUEO_MIN },
        password_minimo: seg.MIN_PASSWORD
    });
});

// PUT /api/seguridad  { backup_cifrado: true|false }
router.put('/', requireAuth(['usuario_gestionar']), async (req, res) => {
    if (typeof req.body.backup_cifrado !== 'boolean') return res.status(400).json({ error: 'backup_cifrado tiene que ser verdadero o falso.' });
    if (req.body.backup_cifrado) backupCifrado.claveBackup(dirDatos());   // la crea si todavía no existe
    await run(`UPDATE configuracion SET backup_cifrado = ? WHERE id = 1`, [req.body.backup_cifrado ? 1 : 0]);
    await seg.registrarEvento(req.body.backup_cifrado ? 'backup_cifrado_on' : 'backup_cifrado_off', { usuario: req.usuario.email, ip: req.ip });
    res.json({ status: 'Seguridad actualizada', backup_cifrado: req.body.backup_cifrado });
});

// GET /api/seguridad/clave-backup  → la clave viaja por HTTP sin cifrar, por eso sólo se entrega desde la propia PC del taller.
router.get('/clave-backup', requireAuth(['usuario_gestionar']), async (req, res) => {
    if (!esLoopback(req)) return res.status(403).json({ error: 'La clave sólo se puede ver desde la computadora donde corre GITaller.' });
    const clave = backupCifrado.claveBackup(dirDatos());
    await seg.registrarEvento('clave_backup_vista', { usuario: req.usuario.email, ip: req.ip });
    res.json({ clave: clave.toString('hex') });
});

// GET /api/seguridad/eventos
router.get('/eventos', requireAuth(['usuario_gestionar']), async (req, res) => {
    res.json(await seg.listarEventos({ limite: req.query.limite, tipo: req.query.tipo }));
});

module.exports = router;
