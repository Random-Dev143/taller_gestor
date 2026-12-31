'use strict';
// /api/cumplimiento/* — Fase 1: bitácora, verificación, anclas, sellos y habilitaciones.
const express = require('express');
const { requireAuth } = require('../../middlewares/auth');
const bitacora = require('./bitacora.service');
const sellos = require('../os/sellos.service');
const osDatos = require('../os/os-datos.service');
const { all, get } = require('../../config/database');

const router = express.Router();
const conErrores = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
};
const auth = (...p) => requireAuth(p);
// Igual que conErrores, pero devuelve también los datos que el frontend necesita para reaccionar (causa requerida, OT sellada, lo que falta).
const conDetalle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) {
        if (!e.status) throw e;
        const { requiere_causa, sellada, ot, faltantes } = e;
        res.status(e.status).json({ error: e.message, ...(requiere_causa ? { requiere_causa } : {}), ...(sellada ? { sellada } : {}), ...(ot ? { ot } : {}), ...(faltantes ? { faltantes } : {}) });
    }
};
const causaDe = (req) => { const c = String(req.headers['x-causa'] || (req.body && req.body.causa_cambio) || ''); try { return decodeURIComponent(c).trim(); } catch (_) { return c.trim(); } };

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
const CLAVES = ['identidad_estricta', 'causa_obligatoria_cerradas', 'bloqueo_inactividad_min', 'habilitacion_minutos', 'habilitacion_usos', 'garantia_exigir_datos', 'garantia_plazo_reclamo_dias', 'garantia_plazo_conservar_dias', 'garantia_alerta_dias'];
const DEFECTO_CLAVE = { habilitacion_usos: '1', garantia_exigir_datos: '1', garantia_plazo_reclamo_dias: '30', garantia_plazo_conservar_dias: '90', garantia_alerta_dias: '7' };
router.get('/config', auth('auditoria_ver', 'auditoria_verificar', 'rol_gestionar'), conErrores(async () => {
    const o = {};
    for (const k of CLAVES) o[k] = await bitacora.config(k, DEFECTO_CLAVE[k] || '0');
    return o;
}));
router.put('/config', auth('rol_gestionar'), conErrores(async (req) => {
    for (const [k, v] of Object.entries(req.body || {})) {
        if (!CLAVES.includes(k)) continue;
        const n = String(v).trim();
        if (!/^\d{1,4}$/.test(n)) throw Object.assign(new Error(`Valor inválido para ${k}.`), { status: 400 });
        if ((k === 'garantia_plazo_reclamo_dias' || k === 'garantia_plazo_conservar_dias') && Number(n) < 1) throw Object.assign(new Error('Los plazos de reclamo y de conservación tienen que ser de al menos 1 día.'), { status: 400 });
        const antes = await bitacora.config(k, '');
        await bitacora.setConfig(k, n);
        await bitacora.registrar({ entidad: 'cumplimiento_config', entidad_id: k, accion: 'CONFIG', antes: { valor: antes }, despues: { valor: n }, usuario: req.usuario.nombre_completo || req.usuario.email, usuario_id: req.usuario.id, legajo: req.usuario.legajo || '', ip: req.ip, ruta: req.originalUrl });
    }
    const o = {};
    for (const k of CLAVES) o[k] = await bitacora.config(k, DEFECTO_CLAVE[k] || '0');
    return o;
}));
// Técnicos (legajos de mecánico) que todavía no tienen un usuario propio vinculado.
router.get('/identidad/sin-usuario', auth('rol_gestionar', 'usuario_gestionar'), conErrores(() => all(
    `SELECT l.legajo, l.nombre FROM legajos l WHERE l.rol = 'mecanico' AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.legajo = l.legajo) ORDER BY l.nombre`)));

// ── Fase 2 · OT extendida y Orden de Cierre ──
router.get('/os/:ot', auth('os_ver', 'ot_ver_detalle', 'ot_ver_lista'), conDetalle((req) => osDatos.ver(req.params.ot)));
router.put('/os/:ot', auth('os_editar', 'ot_editar'), conDetalle((req) => osDatos.guardar(req.params.ot, req.body, req.usuario, { causa: causaDe(req), ip: req.ip })));
router.get('/os/:ot/documento/:tipo', auth('os_imprimir', 'os_ver', 'ot_ver_detalle'), conDetalle((req) => osDatos.documento(req.params.ot, req.params.tipo, req.usuario, { ip: req.ip, registrar: req.query.vista !== '1' })));

router.get('/verificar', auth('os_ver', 'os_imprimir', 'ot_ver_detalle', 'ot_ver_lista'), conErrores((req) => osDatos.verificar(req.query.codigo)));

// ── Fase 3 · plazos de garantía ──
router.get('/garantia/alertas', auth('os_ver', 'ot_ver_detalle', 'ot_ver_lista'), conErrores((req) => require('../os/garantia-plazos.service').alertas({ dias: req.query.dias })));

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
