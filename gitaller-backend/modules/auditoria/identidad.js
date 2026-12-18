'use strict';
// Identidad desde la sesión (Fase 1): quien actúa es quien inició sesión, no el legajo que se escribe en pantalla.
//  · Con tarea_gestionar_todas (jefe) se puede actuar por cualquier legajo.
//  · Un usuario vinculado a un legajo solo puede actuar como ese legajo.
//  · Un usuario sin legajo propio: se permite (compatibilidad con kioscos compartidos) salvo que
//    cumplimiento_config.identidad_estricta = 1.
const bitacora = require('./bitacora.service');

async function verificarLegajo(req, legajo) {
    const u = req.usuario;
    if (!u) return;
    const perms = u.permisos || [];
    if (perms.includes('tarea_gestionar_todas')) return;
    if (u.legajo) {
        if (legajo && String(legajo) !== String(u.legajo)) {
            throw Object.assign(new Error(`Tu sesión corresponde al legajo ${u.legajo}: no podés registrar acciones a nombre del legajo ${legajo}.`), { status: 403 });
        }
        return;
    }
    if ((await bitacora.config('identidad_estricta', '0')) === '1') {
        throw Object.assign(new Error('Tu usuario no está vinculado a un legajo. Pedile a un administrador que lo vincule.'), { status: 403 });
    }
}

// Middleware: valida body.legajo_mecanico / body.legajo / body.jefe_legajo y params.legajo si existen.
function exigirIdentidad(...campos) {
    return async (req, res, next) => {
        try {
            for (const c of campos) {
                const v = c.startsWith('params.') ? (req.params || {})[c.slice(7)] : (req.body || {})[c];
                if (v) await verificarLegajo(req, v);
            }
            next();
        } catch (e) {
            if (e.status) return res.status(e.status).json({ error: e.message });
            next(e);
        }
    };
}

module.exports = { verificarLegajo, exigirIdentidad };
