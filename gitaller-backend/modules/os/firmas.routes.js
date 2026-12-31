'use strict';
const express = require('express');
const multer = require('multer');
const { requireAuth } = require('../../middlewares/auth');
const srv = require('./firmas.service');
const docs = require('../turnos/documentos.service');
const { get } = require('../../config/database');
const { responder500 } = require('../../services/errores');

const router = express.Router();
const ok = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); return responder500(res, 'firmas', e, req); }
};
const subida = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

// Configuración (solo se lee para saber si mostrar los botones; se cambia con permiso de administración de usuarios/configuración).
router.get('/config', requireAuth(), ok(() => srv.config()));
router.put('/config', requireAuth(['usuario_gestionar']), ok((req) => srv.guardarConfig(req.body, req.usuario)));

// Asesor: estado de las dos firmas de una OT, pedir, cancelar, registrar sin firma, ver la firma.
router.get('/ot/:ot', requireAuth(['firma_solicitar', 'ot_ver_detalle']), ok((req) => srv.estado(req.params.ot, req.usuario)));
router.post('/ot/:ot/:tipo/solicitar', requireAuth(['firma_solicitar']), ok((req) => srv.solicitar(req.params.ot, req.params.tipo, req.body, req.usuario)));
router.post('/solicitudes/:id/cancelar', requireAuth(['firma_solicitar']), ok((req) => srv.cancelar(Number(req.params.id), req.usuario)));
router.post('/ot/:ot/:tipo/omitir', requireAuth(['firma_omitir']), ok((req) => srv.omitir(req.params.ot, req.params.tipo, req.body, req.usuario)));
router.get('/ot/:ot/:tipo/firma', requireAuth(['firma_solicitar', 'ot_ver_detalle', 'firma_pantalla']), ok((req) => srv.firmaVigente(req.params.ot, req.params.tipo, req.usuario)));

// Pantalla del cliente.
router.get('/pantalla/pendiente', requireAuth(['firma_pantalla']), ok((req) => srv.pendiente(req.query.pantalla)));
router.get('/pantalla/:id', requireAuth(['firma_pantalla']), ok((req) => srv.documentoDePedido(Number(req.params.id), req.usuario)));
router.post('/pantalla/:id/firmar', requireAuth(['firma_pantalla']), ok((req) => srv.firmar(Number(req.params.id), req.body, req.usuario, req.ip)));
// El PDF ya firmado (armado en la pantalla) queda en el legajo de la OT. Una sola vez por firma.
router.post('/pantalla/firma/:firmaId/pdf', requireAuth(['firma_pantalla']), subida.single('archivo'), ok(async (req) => {
    const f = await get(`SELECT id, ot, tipo, estado FROM firmas_cliente WHERE id = ?`, [Number(req.params.firmaId)]);
    if (!f || f.estado !== 'firmada') { const e = new Error('La firma no existe.'); e.status = 404; throw e; }
    if (await get(`SELECT 1 AS x FROM firmas_pdf WHERE firma_id = ?`, [f.id])) { const e = new Error('Esa firma ya tiene su PDF en el legajo.'); e.status = 409; throw e; }
    const r = await docs.subir(f.ot, req.file, { tipo: 'ot', nota: `${f.tipo === 'ingreso' ? 'OT de apertura' : 'Orden de cierre'} firmada por el cliente` }, req.usuario);
    await srv.vincularPdf(f.id, r.id);
    return r;
}));

module.exports = router;
