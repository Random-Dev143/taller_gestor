'use strict';
// /api/cumplimiento/* — Fase 1: bitácora, verificación, anclas, sellos y habilitaciones.
const express = require('express');
const { requireAuth } = require('../../middlewares/auth');
const bitacora = require('./bitacora.service');
const sellos = require('../os/sellos.service');
const { all, get } = require('../../config/database');

const router = express.Router();
const conErrores = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
};
const auth = (...p) => requireAuth(p);

// ── Bitácora ──
router.get('/auditoria/bitacora', auth('auditoria_ver'), conErrores((req) => bitacora.listar(req.query)));
router.get('/os/:ot/revisiones', auth('auditoria_ver', 'ot_ver_detalle', 'ot_editar'), conErrores((req) => bitacora.listar({ entidad: 'orden', entidad_id: req.params.ot, por_pagina: 500 })));
router.get('/auditoria/verificar', auth('auditoria_verificar'), conErrores(async (req) => {
    const r = await bitacora.verificar();
    await bitacora.registrar({ entidad: 'bitacora', accion: 'VERIFICAR', despues: { ok: r.ok, total: r.total, primera_rota: r.primera_rota || null }, usuario: req.usuario.nombre_completo || req.usuario.email, usuario_id: req.usuario.id, legajo: req.usuario.legajo || '', ip: req.ip, ruta: req.originalUrl });
    return r;
}));
router.get('/auditoria/anclas', auth('auditoria_verificar'), conErrores(async () => {
    await bitacora.anclarPendientes();
    return { anclas: await all('SELECT * FROM bitacora_anclas ORDER BY fecha DESC LIMIT 400'), cabeza: await bitacora.cabeza() };
}));
// Texto plano para guardar fuera del equipo (papel, correo, otra PC).
router.get('/auditoria/anclas.txt', auth('auditoria_verificar'), async (req, res) => {
    await bitacora.anclarPendientes();
    const anclas = await all('SELECT * FROM bitacora_anclas ORDER BY fecha');
    const c = await bitacora.cabeza();
    const lineas = ['GITaller · anclas de la bitácora', `Generado: ${c.generado}`, '', 'fecha;ultimo_id;hash', ...anclas.map((a) => `${a.fecha};${a.ultimo_id};${a.hash}`), '', `HOY;${c.ultimo_id};${c.hash}`];
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="anclas-bitacora.txt"');
    res.send(lineas.join('\n') + '\n');
});

// ── Configuración de cumplimiento ──
const CLAVES = ['identidad_estricta', 'causa_obligatoria_cerradas', 'bloqueo_inactividad_min', 'habilitacion_minutos', 'habilitacion_usos'];
router.get('/config', auth('auditoria_ver', 'auditoria_verificar', 'rol_gestionar'), conErrores(async () => {
    const o = {};
    for (const k of CLAVES) o[k] = await bitacora.config(k, k === 'habilitacion_usos' ? '1' : '0');
    return o;
}));
router.put('/config', auth('rol_gestionar'), conErrores(async (req) => {
    for (const [k, v] of Object.entries(req.body || {})) {
        if (!CLAVES.includes(k)) continue;
        const n = String(v).trim();
        if (!/^\d{1,4}$/.test(n)) throw Object.assign(new Error(`Valor inválido para ${k}.`), { status: 400 });
        const antes = await bitacora.config(k, '');
        await bitacora.setConfig(k, n);
        await bitacora.registrar({ entidad: 'cumplimiento_config', entidad_id: k, accion: 'CONFIG', antes: { valor: antes }, despues: { valor: n }, usuario: req.usuario.nombre_completo || req.usuario.email, usuario_id: req.usuario.id, legajo: req.usuario.legajo || '', ip: req.ip, ruta: req.originalUrl });
    }
    const o = {};
    for (const k of CLAVES) o[k] = await bitacora.config(k, '0');
    return o;
}));
// Técnicos (legajos de mecánico) que todavía no tienen un usuario propio vinculado.
router.get('/identidad/sin-usuario', auth('rol_gestionar', 'usuario_gestionar'), conErrores(() => all(
    `SELECT l.legajo, l.nombre FROM legajos l WHERE l.rol = 'mecanico' AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.legajo = l.legajo) ORDER BY l.nombre`)));

// ── Sellos y habilitaciones ──
router.get('/os/:ot/sello', auth('os_ver', 'ot_ver_detalle', 'ot_ver_lista', 'auditoria_ver'), conErrores(async (req) => ({
    sello: await sellos.estadoSello(req.params.ot), habilitacion: await sellos.vigente(req.params.ot), habilitaciones: await sellos.listar({ ot: req.params.ot })
})));
router.post('/os/:ot/sellar', auth('os_sellar'), conErrores((req) => sellos.sellar(req.params.ot, req.usuario, req.ip)));
router.get('/sellos', auth('auditoria_ver', 'os_sellar', 'os_habilitar_a', 'os_habilitar_b'), conErrores(() => sellos.listarSellos()));
router.get('/habilitaciones', auth('auditoria_ver', 'os_sellar', 'os_habilitar_a', 'os_habilitar_b'), conErrores((req) => sellos.listar(req.query)));
router.post('/os/:ot/habilitaciones', auth('ot_editar', 'os_editar', 'os_sellar', 'os_habilitar_a', 'os_habilitar_b'), conErrores((req) => sellos.solicitar(req.params.ot, (req.body || {}).causa, req.usuario, req.ip)));
router.post('/habilitaciones/:id/aprobar', auth('os_habilitar_a', 'os_habilitar_b'), conErrores((req) => sellos.aprobar(req.params.id, (req.body || {}).password, req.usuario, req.ip)));
router.post('/habilitaciones/:id/rechazar', auth('os_habilitar_a', 'os_habilitar_b', 'ot_editar'), conErrores((req) => sellos.rechazar(req.params.id, req.usuario, req.ip)));

module.exports = router;
