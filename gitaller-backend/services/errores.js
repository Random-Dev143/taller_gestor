// Errores internos (500): se guardan con su detalle en %APPDATA%\GITaller\errores.log y la pantalla muestra el motivo,
// así un "Error interno del servidor" se puede diagnosticar sin abrir la consola. Nunca se registran cuerpos ni claves.
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_LOG = 512 * 1024;

function archivoLog() {
    const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'GITaller', 'errores.log');
}

function registrar(origen, req, e) {
    try {
        const f = archivoLog();
        fs.mkdirSync(path.dirname(f), { recursive: true });
        try { if (fs.statSync(f).size > MAX_LOG) fs.renameSync(f, f + '.old'); } catch (_) { /* no existe todavía */ }
        const ruta = req ? `${req.method} ${String(req.originalUrl || '').split('?')[0]}` : '';
        const pila = String((e && e.stack) || e).split('\n').slice(0, 6).join('\n');
        fs.appendFileSync(f, `[${new Date().toISOString()}] ${origen} ${ruta}\n${pila}\n\n`);
    } catch (_) { /* el registro nunca debe romper la respuesta */ }
}

// El detalle técnico de un error interno (nombres de tablas, columnas, rutas) solo lo ve quien administra o audita el sistema;
// el resto recibe un mensaje general. Siempre queda completo en el registro del backend.
function puedeVerDetalle(req) {
    const u = req && req.usuario;
    return !!u && (String(u.rol_nombre || u.rol || '').toLowerCase() === 'admin' || (Array.isArray(u.permisos) && u.permisos.includes('auditoria_ver')));
}
const MENSAJE_GENERAL = 'Ocurrió un error interno. Quedó registrado en el sistema; avisá al administrador si se repite.';

// Responde el 500 con el motivo ("Error interno del servidor: no such column…") y lo deja registrado.
function responder500(res, origen, e, req) {
    console.error(`⚠️ ${origen}:`, e);
    registrar(origen, req, e);
    const motivo = String((e && e.message) || '').replace(/\s+/g, ' ').slice(0, 200);
    // Si la base no terminó de actualizarse, esa es la causa de fondo (tablas o columnas que faltan).
    let fondo = '';
    try {
        const f = require('../db/migrator').estado.fallida;
        if (f) fondo = ` — La base no terminó de actualizarse: falló la migración ${f.id} (${String(f.mensaje).replace(/\s+/g, ' ').slice(0, 160)}).`;
    } catch (_) { /* sin dato */ }
    if (!puedeVerDetalle(req)) return res.status(500).json({ error: MENSAJE_GENERAL });
    return res.status(500).json({ error: motivo ? `Error interno del servidor: ${motivo}${fondo}` : `Error interno del servidor.${fondo}` });
}

module.exports = { puedeVerDetalle, MENSAJE_GENERAL, responder500, registrar, archivoLog };
