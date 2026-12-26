'use strict';
// Estado de las migraciones de la base (pantalla Configuración › "Estado de la base y migraciones").
// Responde: qué migraciones corrieron, cuáles faltan, si alguna falló y por qué, qué tablas esperadas no existen y qué errores
// internos se registraron. Así un "no such table" se diagnostica desde la app, sin consola ni scripts.
const fs = require('fs');
const path = require('path');
const { all, get, run, withTransaction, db } = require('../db/connection');
const migrator = require('../db/migrator');
const { archivoLog } = require('./errores');

const DIR = path.join(__dirname, '..', 'db', 'migrations');
const archivos = () => fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).sort();

// Tablas que las migraciones crean con CREATE TABLE (se leen de su propio código, así la lista nunca queda vieja).
function tablasEsperadas() {
    const salida = [];
    for (const f of archivos()) {
        const txt = fs.readFileSync(path.join(DIR, f), 'utf8');
        for (const m of txt.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_0-9]+)\s*\(/gi)) salida.push({ tabla: m[1], migracion: f.replace('.js', '') });
    }
    return salida;
}

function errores(max = 15) {
    let txt = '';
    try {
        const f = archivoLog();
        const { size } = fs.statSync(f);
        const fd = fs.openSync(f, 'r');
        const len = Math.min(size, 96 * 1024);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, size - len);
        fs.closeSync(fd);
        txt = buf.toString('utf8');
    } catch (_) { return []; }
    return txt.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
        const [cab, ...resto] = b.split('\n');
        const m = cab.match(/^\[([^\]]+)\]\s+(.*)$/);
        return m ? { cuando: m[1], titulo: m[2], detalle: resto.slice(0, 4).join('\n') } : null;
    }).filter(Boolean).slice(-max).reverse();
}

async function estado() {
    const aplicadas = await all(`SELECT id, aplicada_en FROM schema_migrations ORDER BY id DESC`);
    const ids = new Set(aplicadas.map((r) => r.id));
    const pendientes = archivos().map((f) => f.replace('.js', '')).filter((id) => !ids.has(id));
    const existentes = new Set((await all(`SELECT name FROM sqlite_master WHERE type = 'table'`)).map((r) => r.name));
    const faltantes = tablasEsperadas().filter((t) => !existentes.has(t.tabla));
    let version = null;
    try { version = require('../package.json').version; } catch (_) { /* empaquetado sin package.json */ }
    return {
        version,
        total_aplicadas: aplicadas.length,
        ultimas: aplicadas.slice(0, 12),
        pendientes,
        fallida: migrator.estado.fallida,
        tablas_faltantes: faltantes,
        errores: errores(),
        ok: !pendientes.length && !faltantes.length && !migrator.estado.fallida
    };
}

// Reintenta lo pendiente y vuelve a evaluar la reparación de Finanzas (idempotente: lo que existe no se toca).
async function reintentar() {
    migrator.estado.fallida = null;
    await migrator.migrar();
    await require('../db/migrations/054_reparar_finanzas').up({ db, run, all, get, withTransaction });
    return estado();
}

module.exports = { estado, reintentar, tablasEsperadas };
