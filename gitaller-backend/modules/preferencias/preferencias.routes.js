'use strict';
// Preferencias propias del usuario conectado: cada uno lee y cambia solo las suyas.
const express = require('express');
const { run, get } = require('../../config/database');
const { responder500 } = require('../../services/errores');

const router = express.Router();
const MAX_FAVORITOS = 12;
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const ok = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); return responder500(res, 'preferencias', e, req); }
};

async function leerFavoritos(usuarioId) {
    const f = await get(`SELECT valor FROM usuario_preferencias WHERE usuario_id = ? AND clave = 'favoritos'`, [String(usuarioId)]);
    try { const v = JSON.parse(f ? f.valor : '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch (_) { return []; }
}

router.get('/', ok(async (req) => ({ favoritos: await leerFavoritos(req.usuario.id) })));

// Favoritos: lista ordenada de direcciones de pantalla (las del menú). Se guardan tal cual; la pantalla ignora las que ya no existen o no puede ver.
router.put('/favoritos', ok(async (req) => {
    const lista = (req.body || {}).favoritos;
    if (!Array.isArray(lista)) throw fail(400, 'Mandá la lista de favoritos.');
    const limpia = [...new Set(lista.map(x => String(x || '').trim()).filter(x => x.startsWith('/') && x.length <= 120))];
    if (limpia.length > MAX_FAVORITOS) throw fail(400, `Podés marcar hasta ${MAX_FAVORITOS} favoritos.`);
    await run(`INSERT INTO usuario_preferencias (usuario_id, clave, valor, actualizado_en) VALUES (?, 'favoritos', ?, CURRENT_TIMESTAMP)
               ON CONFLICT(usuario_id, clave) DO UPDATE SET valor = excluded.valor, actualizado_en = CURRENT_TIMESTAMP`, [String(req.usuario.id), JSON.stringify(limpia)]);
    return { favoritos: limpia };
}));

module.exports = router;
