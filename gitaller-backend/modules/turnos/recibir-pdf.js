'use strict';
const multer = require('multer');

// PDFs en memoria (se validan y se escriben en la carpeta configurada); tope de 15 MB.
const subida = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        const esPdf = file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '');
        cb(esPdf ? null : Object.assign(new Error('Solo se aceptan archivos PDF.'), { status: 400 }), esPdf);
    }
});
const recibirPdf = (req, res, next) => subida.single('archivo')(req, res, (err) => {
    if (!err) return next();
    const mensaje = err.code === 'LIMIT_FILE_SIZE' ? 'El PDF supera el máximo de 15 MB.' : err.message;
    res.status(err.status || 400).json({ error: mensaje });
});

module.exports = { recibirPdf };


// Legajo de la OT: PDF o foto (JPG/PNG/WebP). El contenido real se verifica en documentos.service según el tipo.
const subidaLegajo = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        const ok = file.mimetype === 'application/pdf' || /^image\/(jpeg|png|webp)$/.test(file.mimetype) || /\.(pdf|jpe?g|png|webp)$/i.test(file.originalname || '');
        cb(ok ? null : Object.assign(new Error('Solo se aceptan PDF o fotos JPG, PNG o WebP.'), { status: 400 }), ok);
    }
});
const recibirArchivoLegajo = (req, res, next) => subidaLegajo.single('archivo')(req, res, (err) => {
    if (!err) return next();
    const mensaje = err.code === 'LIMIT_FILE_SIZE' ? 'El archivo supera el máximo de 15 MB.' : err.message;
    res.status(err.status || 400).json({ error: mensaje });
});
module.exports.recibirArchivoLegajo = recibirArchivoLegajo;
