'use strict';
const { run, all, get } = require('../config/database');

const MAX_FALLOS = 5;
const VENTANA_MIN = 15;     // los fallos se cuentan dentro de esta ventana
const BLOQUEO_MIN = 15;
const RETENCION_DIAS = 180;
const MIN_PASSWORD = 8;

const norm = (email) => String(email || '').trim().toLowerCase().slice(0, 200);
const sqlTs = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

// No se guardan contraseñas ni datos personales: sólo tipo, email de login, IP y un detalle corto.
async function registrarEvento(tipo, { usuario = null, ip = null, detalle = null } = {}) {
    try {
        await run(`INSERT INTO seguridad_eventos (ts, tipo, usuario, ip, detalle) VALUES (?, ?, ?, ?, ?)`,
            [sqlTs(new Date()), tipo, usuario ? norm(usuario) : null, ip ? String(ip).slice(0, 64) : null, detalle ? String(detalle).slice(0, 300) : null]);
    } catch (e) { console.error('[SEGURIDAD] no se pudo registrar el evento:', e.message); }
}

async function estaBloqueado(email) {
    const f = await get(`SELECT bloqueado_hasta FROM login_intentos WHERE email = ?`, [norm(email)]);
    if (!f || !f.bloqueado_hasta) return 0;
    const resta = new Date(f.bloqueado_hasta.replace(' ', 'T') + 'Z').getTime() - Date.now();
    return resta > 0 ? Math.ceil(resta / 60000) : 0;   // minutos que faltan
}

async function registrarFallo(email) {
    const e = norm(email);
    const ahora = new Date();
    const f = await get(`SELECT * FROM login_intentos WHERE email = ?`, [e]);
    const venc = f && f.primer_fallo ? new Date(f.primer_fallo.replace(' ', 'T') + 'Z').getTime() + VENTANA_MIN * 60000 : 0;
    const fallos = f && venc > ahora.getTime() ? f.fallos + 1 : 1;
    const primero = fallos === 1 ? sqlTs(ahora) : f.primer_fallo;
    const bloqueo = fallos >= MAX_FALLOS ? sqlTs(new Date(ahora.getTime() + BLOQUEO_MIN * 60000)) : null;
    await run(`INSERT INTO login_intentos (email, fallos, primer_fallo, bloqueado_hasta) VALUES (?, ?, ?, ?)
               ON CONFLICT(email) DO UPDATE SET fallos = excluded.fallos, primer_fallo = excluded.primer_fallo, bloqueado_hasta = excluded.bloqueado_hasta`,
        [e, fallos, primero, bloqueo]);
    return { fallos, bloqueado: !!bloqueo };
}

async function limpiarFallos(email) {
    await run(`DELETE FROM login_intentos WHERE email = ?`, [norm(email)]);
}

async function listarEventos({ limite = 100, tipo } = {}) {
    const lim = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 500);
    return tipo
        ? all(`SELECT * FROM seguridad_eventos WHERE tipo = ? ORDER BY id DESC LIMIT ?`, [tipo, lim])
        : all(`SELECT * FROM seguridad_eventos ORDER BY id DESC LIMIT ?`, [lim]);
}

async function purgar() {
    const corte = sqlTs(new Date(Date.now() - RETENCION_DIAS * 86400000));
    await run(`DELETE FROM seguridad_eventos WHERE ts < ?`, [corte]);
    await run(`DELETE FROM login_intentos WHERE bloqueado_hasta IS NULL AND primer_fallo < ?`, [sqlTs(new Date(Date.now() - VENTANA_MIN * 60000))]);
}

function validarPassword(p) {
    if (typeof p !== 'string' || p.length < MIN_PASSWORD) return `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`;
    return null;
}

module.exports = { MAX_FALLOS, BLOQUEO_MIN, MIN_PASSWORD, registrarEvento, estaBloqueado, registrarFallo, limpiarFallos, listarEventos, purgar, validarPassword };
