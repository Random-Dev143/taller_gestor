'use strict';
// Auditoría automática de todo cambio hecho por la API (Fase 1) + guardia de OT cerradas/selladas.
//  · guardia: antes de ejecutar una modificación sobre una OT, exige causa (OT controlada) o habilitación (OT sellada).
//  · auditar: toma una foto del estado ANTES y DESPUÉS de cada POST/PUT/PATCH/DELETE exitoso y lo asienta en la bitácora.
//    En las bajas, la foto previa conserva todo lo borrado (baja con respaldo).
const { get, all } = require('../../config/database');
const { requireAuth } = require('../../middlewares/auth');
const bitacora = require('./bitacora.service');
const sellos = require('../os/sellos.service');

const MUTA = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const EXCLUIDAS = /^\/(auth|exportar|cumplimiento|sala|sistema\/ping)(\/|$)/;

// ── OT afectada por una petición ────────────────────────────────────────────
async function otDe(req) {
    const ruta = req.path;
    let m = ruta.match(/^\/ordenes\/([^/]+)/);
    if (m && !['aportes', 'garantias', 'esperas', 'historial'].includes(m[1])) return decodeURIComponent(m[1]);
    m = ruta.match(/^\/ordenes\/aportes\/(\d+)/);
    if (m) { const a = await get('SELECT ot FROM aportes WHERE id = ?', [m[1]]); return a ? a.ot : null; }
    m = ruta.match(/^\/actividades\/orden\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    m = ruta.match(/^\/actividades\/tiempos\/(\d+)/);
    if (m) { const t = await get('SELECT a.ot FROM tiempos_actividad t JOIN actividades a ON a.id = t.actividad_id WHERE t.id = ?', [m[1]]); return t ? t.ot : null; }
    m = ruta.match(/^\/actividades\/(\d+)/);
    if (m) { const a = await get('SELECT ot FROM actividades WHERE id = ?', [m[1]]); return a ? a.ot : null; }
    return null;
}

const causaDe = (req) => {
    const crudo = String(req.headers['x-causa'] || (req.body && req.body.causa_cambio) || '');
    try { return decodeURIComponent(crudo).trim(); } catch (_) { return crudo.trim(); } // el frontend la manda codificada
};

// ── Guardia ─────────────────────────────────────────────────────────────────
async function guardia(req, res, next) {
    try {
        if (!MUTA.has(req.method) || EXCLUIDAS.test(req.path)) return next();
        if (/\/controlar$/.test(req.path)) return next(); // el cierre mismo no es una modificación posterior
        const ot = await otDe(req);
        if (!ot) return next();
        const orden = await get('SELECT ot, controlada, estado_actual FROM ordenes WHERE ot = ?', [ot]);
        if (!orden) return next();
        const sello = await sellos.estadoSello(ot);
        if (!sello && !orden.controlada) return next();

        await new Promise((ok) => requireAuth([])(req, res, ok)); // identifica al usuario (si falla, ya respondió)
        if (res.headersSent) return;
        req.auditoria = req.auditoria || {};

        if (sello) {
            const h = await sellos.vigente(ot);
            if (!h) return res.status(423).json({ error: `La OT ${ot} está sellada. Para modificarla pedí una habilitación (dos aprobaciones, con causa).`, sellada: true, ot });
            await sellos.consumir(h.id); // se gasta al autorizar (evita usos simultáneos); un pedido rechazado también la gasta
            req.auditoria.habilitacion = h;
            req.auditoria.causa = h.causa;
            return next();
        }
        if ((await bitacora.config('causa_obligatoria_cerradas', '1')) === '1') {
            const causa = causaDe(req);
            if (causa.length < 5) return res.status(428).json({ error: `La OT ${ot} ya fue controlada: indicá la causa de la modificación.`, requiere_causa: true, ot });
            req.auditoria.causa = causa;
        }
        next();
    } catch (e) { next(e); }
}

// ── Fotos del estado ────────────────────────────────────────────────────────
async function fotoOrden(ot) {
    const orden = await get('SELECT * FROM ordenes WHERE ot = ?', [ot]);
    if (!orden) return null;
    const acts = await all('SELECT * FROM actividades WHERE ot = ? ORDER BY id', [ot]);
    for (const a of acts) {
        a.equipo = await all('SELECT legajo_mecanico, estado, tiempo_real, informe FROM actividad_mecanicos WHERE actividad_id = ? ORDER BY legajo_mecanico', [a.id]);
        a.tiempos = await all('SELECT id, legajo_mecanico, inicio, fin FROM tiempos_actividad WHERE actividad_id = ? ORDER BY id', [a.id]);
    }
    return { orden, actividades: acts, aportes: await all('SELECT * FROM aportes WHERE ot = ? ORDER BY id', [ot]) };
}

// Devuelve { entidad, id, foto: async () => objeto|null } o null si no hay un recurso conocido.
async function resolver(req) {
    const ot = await otDe(req);
    if (ot) return { entidad: 'orden', id: ot, foto: () => fotoOrden(ot) };
    let m;
    if ((m = req.path.match(/^\/unidades\/(\d+)/))) return { entidad: 'unidad', id: m[1], foto: () => get('SELECT * FROM unidades WHERE id = ?', [m[1]]) };
    if ((m = req.path.match(/^\/legajos\/(?!excepciones)([^/]+)/))) return { entidad: 'legajo', id: decodeURIComponent(m[1]), foto: async () => get('SELECT * FROM legajos WHERE legajo = ?', [decodeURIComponent(m[1])]) };
    if ((m = req.path.match(/^\/usuarios\/([^/]+)/))) return { entidad: 'usuario', id: m[1], foto: () => get('SELECT id, email, nombre_completo, estado, rol_id, legajo FROM usuarios WHERE id = ?', [m[1]]) };
    if ((m = req.path.match(/^\/roles\/([^/]+)/))) return { entidad: 'rol', id: m[1], foto: async () => {
        const r = await get('SELECT * FROM roles WHERE id = ?', [m[1]]);
        return r ? { ...r, permisos: (await all('SELECT permiso_clave FROM rol_permisos WHERE rol_id = ? ORDER BY permiso_clave', [m[1]])).map((x) => x.permiso_clave) } : null;
    } };
    return null;
}

const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function auditar(req, res, next) {
    if (!MUTA.has(req.method) || EXCLUIDAS.test(req.path)) return next();
    const rutaApi = req.path; // se captura ahora: más adelante los routers anidados le recortan el prefijo
    (async () => {
        let recurso = null, antes = null;
        try { recurso = await resolver(req); antes = recurso ? await recurso.foto() : null; } catch (_) { /* la auditoría nunca debe tumbar el pedido */ }
        res.on('finish', async () => {
            if (res.statusCode >= 400 || !req.usuario) return;
            try {
                let entidad, id, despues = null;
                if (recurso) {
                    entidad = recurso.entidad; id = recurso.id;
                    try { despues = await recurso.foto(); } catch (_) { /* ignora */ }
                    // Alta: el id nace en el pedido (p. ej. POST /ordenes con body.ot).
                } else {
                    const seg = rutaApi.split('/').filter(Boolean);
                    entidad = seg[0] || 'api'; id = seg[1] || '';
                    despues = { cuerpo: req.body && Object.keys(req.body).length ? req.body : undefined };
                }
                if (!recurso && req.method === 'POST' && rutaApi === '/ordenes' && req.body && req.body.ot) {
                    entidad = 'orden'; id = String(req.body.ot); despues = await fotoOrden(id).catch(() => null);
                }
                if (iguales(antes, despues) && req.method !== 'DELETE') despues = { sin_cambios: true, ...(recurso ? {} : { cuerpo: req.body }) };
                const u = req.usuario;
                await bitacora.registrar({
                    entidad, entidad_id: id, accion: `${req.method} ${rutaApi}`,
                    antes, despues: recurso ? despues : { ...despues, cuerpo: despues && despues.cuerpo },
                    causa: (req.auditoria && req.auditoria.causa) || causaDe(req),
                    usuario: u.nombre_completo || u.email, usuario_id: u.id, legajo: u.legajo || '',
                    canal: req.headers['x-canal'] || 'web', ip: req.ip || '', ruta: req.originalUrl
                });
            } catch (e) { console.error('⚠️ No se pudo asentar en la bitácora:', e.message); }
        });
        next();
    })().catch(next);
}

module.exports = { guardia, auditar, otDe };
