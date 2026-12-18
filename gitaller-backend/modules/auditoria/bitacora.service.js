'use strict';
// Bitácora inalterable (Fase 1). Solo se agrega; cada fila lleva el hash de la anterior, de modo que
// modificar, borrar o intercalar una fila rompe la cadena y verificar() lo detecta. Además, la base
// tiene triggers que se niegan a modificar o borrar (migración 200).
const crypto = require('crypto');
const { run, all, get } = require('../../config/database');

const GENESIS = '0'.repeat(64);
const CLAVES_SECRETAS = /pass|token|secret|clave|authorization/i;
const CAMPOS = ['creado_en', 'entidad', 'entidad_id', 'accion', 'antes', 'despues', 'causa', 'usuario', 'usuario_id', 'legajo', 'canal', 'ip', 'ruta'];

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const calcularHash = (hashPrev, f) => sha(hashPrev + '|' + JSON.stringify(CAMPOS.map((c) => String(f[c] == null ? '' : f[c]))));

// Quita contraseñas, tokens y similares (a cualquier profundidad) antes de guardar nada.
function redactar(valor, prof = 0) {
    if (valor == null || prof > 6) return valor;
    if (Array.isArray(valor)) return valor.map((v) => redactar(v, prof + 1));
    if (typeof valor === 'object') {
        const salida = {};
        for (const [k, v] of Object.entries(valor)) salida[k] = CLAVES_SECRETAS.test(k) ? '[oculto]' : redactar(v, prof + 1);
        return salida;
    }
    return valor;
}
const aTexto = (v) => (v == null ? null : JSON.stringify(redactar(v)));

// Cola en proceso: las altas se hacen de a una, para que la cadena no se bifurque.
let cola = Promise.resolve();

function registrar({ entidad, entidad_id = '', accion, antes = null, despues = null, causa = '', usuario = '', usuario_id = '', legajo = '', canal = 'web', ip = '', ruta = '' }) {
    const tarea = cola.then(async () => {
        const ultimo = await get('SELECT hash FROM bitacora ORDER BY id DESC LIMIT 1');
        const fila = {
            creado_en: new Date().toISOString(), entidad: String(entidad), entidad_id: String(entidad_id || ''), accion: String(accion),
            antes: aTexto(antes), despues: aTexto(despues), causa: String(causa || ''), usuario: String(usuario || ''),
            usuario_id: String(usuario_id || ''), legajo: String(legajo || ''), canal: String(canal || ''), ip: String(ip || ''), ruta: String(ruta || '')
        };
        const hashPrev = ultimo ? ultimo.hash : GENESIS;
        const hash = calcularHash(hashPrev, fila);
        const r = await run(
            `INSERT INTO bitacora (${CAMPOS.join(',')}, hash_prev, hash) VALUES (${CAMPOS.map(() => '?').join(',')}, ?, ?)`,
            [...CAMPOS.map((c) => fila[c]), hashPrev, hash]
        );
        return { id: r.lastID, hash };
    });
    cola = tarea.catch(() => {});
    return tarea;
}

// Recorre toda la cadena. Devuelve { ok, total, primera_rota } sin detenerse en errores de lectura.
async function verificar() {
    let previo = GENESIS, previoId = 0, total = 0, desde = 0;
    for (;;) {
        const lote = await all('SELECT * FROM bitacora WHERE id > ? ORDER BY id LIMIT 500', [desde]);
        if (!lote.length) break;
        for (const f of lote) {
            total++;
            if (f.hash_prev !== previo) return { ok: false, total, primera_rota: { id: f.id, motivo: 'La fila no encaja con la anterior: falta, sobra o se cambió algún registro.' } };
            if (calcularHash(f.hash_prev, f) !== f.hash) return { ok: false, total, primera_rota: { id: f.id, motivo: 'El contenido de la fila no coincide con su sello: fue modificada.' } };
            previo = f.hash; previoId = f.id; desde = f.id;
        }
    }
    // Las anclas detectan que se recortó el final de la cadena.
    const anclas = await all('SELECT * FROM bitacora_anclas ORDER BY fecha');
    for (const a of anclas) {
        const f = await get('SELECT hash FROM bitacora WHERE id = ?', [a.ultimo_id]);
        if (!f || f.hash !== a.hash) return { ok: false, total, primera_rota: { id: a.ultimo_id, motivo: `El ancla del ${a.fecha} no coincide con la bitácora: se recortó o cambió el final.` } };
    }
    return { ok: true, total, ultimo_id: previoId, ultimo_hash: previo, anclas: anclas.length };
}

const fechaLocal = (d) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10); // Argentina, UTC-3

// Crea el ancla de cada día ya terminado que todavía no la tiene (hash de la última fila de ese día).
async function anclarPendientes() {
    const hoy = fechaLocal(new Date());
    const filas = await all(`SELECT date(datetime(creado_en, '-3 hours')) AS dia, MAX(id) AS ultimo FROM bitacora GROUP BY dia`);
    let creadas = 0;
    for (const f of filas) {
        if (!f.dia || f.dia >= hoy) continue;
        const ya = await get('SELECT 1 FROM bitacora_anclas WHERE fecha = ?', [f.dia]);
        if (ya) continue;
        const fila = await get('SELECT hash FROM bitacora WHERE id = ?', [f.ultimo]);
        await run('INSERT INTO bitacora_anclas (fecha, ultimo_id, hash) VALUES (?, ?, ?)', [f.dia, f.ultimo, fila.hash]);
        creadas++;
    }
    return creadas;
}

// Estado actual de la cadena, para guardar fuera del equipo (papel, correo, otra PC).
async function cabeza() {
    const u = await get('SELECT id, hash, creado_en FROM bitacora ORDER BY id DESC LIMIT 1');
    return { generado: new Date().toISOString(), ultimo_id: u ? u.id : 0, hash: u ? u.hash : GENESIS, ultimo_registro: u ? u.creado_en : null };
}

async function listar({ entidad, entidad_id, usuario, accion, desde, hasta, q, pagina = 1, por_pagina = 50 } = {}) {
    const w = [], p = [];
    if (entidad) { w.push('entidad = ?'); p.push(entidad); }
    if (entidad_id) { w.push('entidad_id = ?'); p.push(String(entidad_id)); }
    if (usuario) { w.push('(usuario LIKE ? OR usuario_id = ? OR legajo = ?)'); p.push(`%${usuario}%`, usuario, usuario); }
    if (accion) { w.push('accion LIKE ?'); p.push(`%${accion}%`); }
    if (desde) { w.push('creado_en >= ?'); p.push(new Date(`${desde}T00:00:00-03:00`).toISOString()); }
    if (hasta) { w.push('creado_en < ?'); p.push(new Date(new Date(`${hasta}T00:00:00-03:00`).getTime() + 86400000).toISOString()); }
    if (q) { w.push('(causa LIKE ? OR ruta LIKE ? OR entidad_id LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    const donde = w.length ? 'WHERE ' + w.join(' AND ') : '';
    const pp = Math.min(Math.max(parseInt(por_pagina) || 50, 1), 1000), pg = Math.max(parseInt(pagina) || 1, 1);
    const { n } = await get(`SELECT COUNT(*) n FROM bitacora ${donde}`, p);
    const filas = await all(`SELECT * FROM bitacora ${donde} ORDER BY id DESC LIMIT ? OFFSET ?`, [...p, pp, (pg - 1) * pp]);
    const parse = (t) => { try { return t == null ? null : JSON.parse(t); } catch (_) { return t; } };
    return { total: n, pagina: pg, por_pagina: pp, filas: filas.map((f) => ({ ...f, antes: parse(f.antes), despues: parse(f.despues) })) };
}

async function config(clave, defecto = '') {
    const f = await get('SELECT valor FROM cumplimiento_config WHERE clave = ?', [clave]);
    return f ? f.valor : defecto;
}
async function setConfig(clave, valor) {
    await run('INSERT INTO cumplimiento_config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [clave, String(valor)]);
}

module.exports = { registrar, verificar, anclarPendientes, cabeza, listar, config, setConfig, redactar, calcularHash, GENESIS };
