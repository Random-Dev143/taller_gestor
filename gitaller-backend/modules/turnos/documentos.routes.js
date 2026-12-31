'use strict';
const express = require('express');
const multer = require('multer');
const router = express.Router();
const { requireAuth } = require('../../middlewares/auth');
const docs = require('./documentos.service');
const { responder500 } = require('../../services/errores');

const { recibirArchivoLegajo } = require('./recibir-pdf');

const tiene = (req, p) => (req.usuario.permisos || []).includes(p);
// Quien solo tiene el permiso de fotos (mecánico) ve únicamente las fotos: nada de presupuestos ni montos.
const soloFotos = (req) => !['turno_ver', 'turno_gestionar', 'ot_ver_detalle', 'ot_documento_subir'].some(p => tiene(req, p));

const manejar = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
        if (e.status) return res.status(e.status).json({ error: e.message });
        return responder500(res, 'ot-documentos', e, req);
    }
};

// Rutas con "item" primero para que no se confundan con /:ot.
router.get('/item/:id/archivo', manejar(async (req, res) => {
    const { abs, nombre, mime, tipo } = await docs.rutaArchivo(Number(req.params.id));
    if (soloFotos(req) && tipo !== 'foto') return res.status(403).json({ error: 'No tenés permiso para ver este documento.' });
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(nombre)}"`);
    res.sendFile(abs);
}));

// Ubicación del archivo en la carpeta de documentos (para abrirla en el explorador de la PC donde está la carpeta).
router.get('/item/:id/ubicacion', manejar(async (req, res) => {
    const { abs, tipo } = await docs.rutaArchivo(Number(req.params.id));
    if (soloFotos(req) && tipo !== 'foto') return res.status(403).json({ error: 'No tenés permiso para ver este documento.' });
    res.json({ ruta: abs });
}));

router.put('/item/:id', requireAuth(['ot_documento_subir']), manejar(async (req, res) => {
    res.json(await docs.actualizarPresupuesto(Number(req.params.id), req.body, req.usuario));
}));

router.delete('/item/:id', requireAuth(['ot_documento_borrar']), manejar(async (req, res) => {
    res.json(await docs.borrar(Number(req.params.id), req.body && req.body.motivo, req.usuario));
}));

// Documentos de un turno (todavía sin OT): los presupuestos se pueden cargar desde el turno.
router.get('/turno/:id', manejar(async (req, res) => {
    if (soloFotos(req)) return res.status(403).json({ error: 'No tenés permiso para ver los documentos del turno.' });
    const veBorrados = (req.usuario.permisos || []).includes('ot_documento_borrar');
    res.json(await docs.listarDeTurno(Number(req.params.id), { incluirBorrados: veBorrados }));
}));

router.post('/turno/:id', requireAuth(['ot_documento_subir']), recibirArchivoLegajo, manejar(async (req, res) => {
    res.json(await docs.subirATurno(Number(req.params.id), req.file, req.body, req.usuario));
}));

// Legajo completo en un .zip (todas las PC pueden descargarlo, también las que no son el servidor).
const enviarZip = (res, { zip, nombre }) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(nombre)}"`);
    res.send(zip);
};
router.get('/unidad/:patente/zip', manejar(async (req, res) => {
    enviarZip(res, await docs.zipDeLegajo({ patente: String(req.params.patente), soloFotos: soloFotos(req) }));
}));
router.get('/:ot/zip', manejar(async (req, res) => {
    enviarZip(res, await docs.zipDeLegajo({ ot: String(req.params.ot), soloFotos: soloFotos(req) }));
}));

router.get('/:ot', manejar(async (req, res) => {
    // Los borrados solo los ve quien puede darlos de baja (auditoría).
    const veBorrados = (req.usuario.permisos || []).includes('ot_documento_borrar');
    const lista = await docs.listar(req.params.ot, { incluirBorrados: veBorrados });
    res.json(soloFotos(req) ? lista.filter(d => d.tipo === 'foto') : lista);
}));

// Regenerar los documentos del sistema (los arma la pantalla): reemplaza los de la carpeta, salvo los firmados.
const camposRegenerar = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 3 } })
    .fields([{ name: 'ingreso', maxCount: 1 }, { name: 'cierre', maxCount: 1 }, { name: 'garantia', maxCount: 1 }]);
router.post('/:ot/regenerar', requireAuth(['ot_documento_subir']), (req, res, next) => camposRegenerar(req, res, (e) => (e ? res.status(400).json({ error: e.message }) : next())), manejar(async (req, res) => {
    if (!tiene(req, 'ot_documento_borrar')) return res.status(403).json({ error: 'Regenerar reemplaza documentos de la carpeta: hace falta el permiso para darlos de baja.' });
    res.json(await docs.regenerar(req.params.ot, req.files, req.usuario));
}));

// Las fotos las puede subir quien tenga el permiso de fotos o el de documentos; el resto de los tipos, solo el de documentos.
router.post('/:ot', requireAuth(['ot_documento_subir', 'ot_foto_subir']), recibirArchivoLegajo, manejar(async (req, res) => {
    if ((req.body && req.body.tipo) !== 'foto' && !tiene(req, 'ot_documento_subir')) {
        return res.status(403).json({ error: 'Con tu perfil solo podés subir fotos.' });
    }
    res.json(await docs.subir(req.params.ot, req.file, req.body, req.usuario));
}));

module.exports = router;
