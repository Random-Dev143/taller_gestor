'use strict';
// ─── DIAGNÓSTICO DE RENDIMIENTO Y ESTADO DE LA BASE ─────────────────
// Dos partes:
//  1) `medir` (middleware): cuenta y cronometra cada petición /api en MEMORIA (no escribe nada en disco, no guarda querystrings ni cuerpos:
//     nunca tokens ni datos de clientes). Se pierde al reiniciar, a propósito: es para ver "cómo anda hoy".
//  2) `estado()`: tamaños de archivos y tablas (dbstat si el SQLite lo trae), espacio libre, último mantenimiento y memoria del proceso.
const fs = require('fs');
const { get, all, allLectura, DB_PATH } = require('../db/connection');
const mantenimiento = require('./mantenimiento');

const MAX_RUTAS = 300, MUESTRAS = 200, MAX_LENTAS = 15;
const rutas = new Map();
let lentas = [];
const desde = Date.now();

const clave = (req) => {
    const base = req.baseUrl || '';
    const ruta = req.route && req.route.path ? req.route.path : '';
    const k = `${req.method} ${base}${ruta === '/' ? '' : ruta}` || `${req.method} (otra)`;
    return k.replace(/\/\d+(?=\/|$)/g, '/:n').slice(0, 120);   // ids numéricos sueltos se agrupan
};

function medir(req, res, next) {
    if (/\/stream$/.test(req.path)) return next();   // las conexiones de avisos en vivo duran horas: no son una "petición lenta"
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
        try {
            const ms = Number(process.hrtime.bigint() - t0) / 1e6;
            const k = clave(req);
            let r = rutas.get(k);
            if (!r) { if (rutas.size >= MAX_RUTAS) return; r = { n: 0, total: 0, max: 0, bytes: 0, errores: 0, m: [], i: 0 }; rutas.set(k, r); }
            r.n++; r.total += ms; if (ms > r.max) r.max = ms;
            r.bytes += Number(res.getHeader('content-length')) || 0;
            if (res.statusCode >= 500) r.errores++;
            if (r.m.length < MUESTRAS) r.m.push(ms); else { r.m[r.i] = ms; r.i = (r.i + 1) % MUESTRAS; }
            if (ms > 150 && (lentas.length < MAX_LENTAS || ms > lentas[lentas.length - 1].ms)) {
                lentas.push({ ruta: k, ms: Math.round(ms), estado: res.statusCode, bytes: Number(res.getHeader('content-length')) || 0, cuando: new Date().toISOString() });
                lentas.sort((a, b) => b.ms - a.ms); lentas = lentas.slice(0, MAX_LENTAS);
            }
        } catch { /* medir nunca debe romper una respuesta */ }
    });
    next();
}

const p95 = (m) => { if (!m.length) return 0; const s = [...m].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]; };
const r1 = (x) => Math.round(x * 10) / 10;

function peticiones() {
    const lista = [...rutas.entries()].map(([ruta, r]) => ({
        ruta, cantidad: r.n, promedio_ms: r1(r.total / r.n), p95_ms: r1(p95(r.m)), max_ms: r1(r.max),
        kb_promedio: r.n ? r1(r.bytes / r.n / 1024) : 0, errores: r.errores, tiempo_total_ms: Math.round(r.total)
    }));
    lista.sort((a, b) => b.tiempo_total_ms - a.tiempo_total_ms);    // las que más tiempo del servidor consumen, primero
    return { desde: new Date(desde).toISOString(), rutas: lista.slice(0, 40), lentas };
}

const tam = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };

async function tablas() {
    let porTabla = null;
    try { porTabla = await allLectura(`SELECT name, SUM(pgsize) AS bytes FROM dbstat WHERE aggregate = TRUE GROUP BY name ORDER BY bytes DESC LIMIT 25`); } catch { porTabla = null; }
    if (!porTabla) {
        const nombres = (await allLectura(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)).map(t => t.name);
        porTabla = nombres.map(name => ({ name, bytes: null }));
    }
    const out = [];
    for (const t of porTabla.slice(0, 25)) {
        let filas = null;
        if (/^[A-Za-z0-9_]+$/.test(t.name) && !String(t.name).startsWith('sqlite_')) {
            try { filas = (await allLectura(`SELECT COUNT(*) AS n FROM "${t.name}"`))[0].n; } catch { filas = null; }
        }
        out.push({ tabla: t.name, bytes: t.bytes, filas });
    }
    return out;
}

async function estado() {
    const [esp, tabs, ult, vers] = await Promise.all([
        mantenimiento.espacio(), tablas(), mantenimiento.ultimas(15),
        get(`SELECT sqlite_version() AS v`)
    ]);
    const mem = process.memoryUsage();
    const ultimo = (tarea) => ult.find(u => u.tarea === tarea) || null;
    return {
        generado: new Date().toISOString(),
        base: { bytes: tam(DB_PATH), wal_bytes: tam(DB_PATH + '-wal'), ...esp, sqlite: vers.v },
        tablas: tabs,
        mantenimiento: { ultimas: ult, optimize: ultimo('optimize'), quick_check: ultimo('quick_check'), vacuum: ultimo('vacuum') },
        proceso: { uptime_s: Math.round(process.uptime()), rss_mb: Math.round(mem.rss / 1048576), heap_mb: Math.round(mem.heapUsed / 1048576), node: process.version }
    };
}

function reiniciarMedicion() { rutas.clear(); lentas = []; }

module.exports = { medir, peticiones, estado, reiniciarMedicion };
