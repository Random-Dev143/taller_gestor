'use strict';
// Registro persistente del backend. Dentro del .exe (sidecar de Tauri) la consola no se ve en ningún lado:
// acá todo lo que el backend escribe con console.* —más errores no atrapados, pedidos HTTP fallidos o lentos,
// arranques, cierres y un latido con memoria y demora del proceso— queda en archivos diarios dentro de
// %APPDATA%\GITaller\logs, para poder ver después qué pasó cuando "el back no estaba disponible".
//
// Reglas: nunca se guardan cuerpos de pedidos, tokens ni claves; los mensajes pasan por un filtro que tapa
// "Bearer …", password/clave/token/secret y la query de las URL. Los archivos se conservan 30 días.
const fs = require('fs');
const path = require('path');
const os = require('os');

const RETENCION_DIAS = 30;
const TOPE_ARCHIVO = 20 * 1024 * 1024;      // pasado esto solo se guardan advertencias y errores
const TOPE_MENSAJE = 4000;
const LENTO_MS = 3000;
const LATIDO_MS = 30 * 1000;
const NIVELES = { info: 0, warn: 1, error: 2 };

let dir = null, estadoFile = null, iniciado = false, version = '', puerto = null;
let cola = [], temporizador = null;
const anillo = [];                          // últimos 1000 registros, para verlos sin leer disco
const muestras = [];                        // latidos de la última hora
const ctx = { inicio: null, arranque_previo: null };
const consolaOriginal = {};

const dos = (n) => String(n).padStart(2, '0');
const hoy = (d = new Date()) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const archivoDe = (dia) => path.join(dir, `backend-${dia}.log`);

function tapar(s) {
    return String(s)
        .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ***')
        .replace(/("?(?:password|contrase[ñn]a|clave|token|secret|authorization)[a-z_]*"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}]+)/gi, '$1***')
        .replace(/eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/g, '***jwt***');
}
const aTexto = (args) => args.map((a) => {
    if (a instanceof Error) return a.stack || a.message;
    if (typeof a === 'string') return a;
    try { return JSON.stringify(a); } catch (_) { return String(a); }
}).join(' ');

function volcar(sync = false) {
    if (!dir || !cola.length) return;
    const porDia = new Map();
    for (const r of cola) { const d = r.t.slice(0, 10); (porDia.get(d) || porDia.set(d, []).get(d)).push(r); }
    cola = [];
    for (const [dia, regs] of porDia) {
        const texto = `${regs.map((r) => JSON.stringify(r)).join('\n')}\n`;
        try { sync ? fs.appendFileSync(archivoDe(dia), texto) : fs.appendFile(archivoDe(dia), texto, () => {}); } catch (_) { /* nada */ }
    }
}

// nivel: info | warn | error. origen: backend | http | sistema | cliente.
function registrar(nivel, origen, mensaje, extra) {
    if (!dir) return;
    const d = new Date();
    const r = { t: `${hoy(d)}T${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`, n: nivel, o: origen, m: tapar(mensaje).slice(0, TOPE_MENSAJE) };
    if (extra) r.x = extra;
    anillo.push(r); if (anillo.length > 1000) anillo.shift();
    if (NIVELES[nivel] === 0) { try { if (fs.statSync(archivoDe(r.t.slice(0, 10))).size > TOPE_ARCHIVO) return; } catch (_) { /* aún no existe */ } }
    cola.push(r);
    if (NIVELES[nivel] === 2) volcar(true);   // los errores se escriben ya mismo: si el proceso muere un instante después, igual quedan
}

function limpiarViejos() {
    try {
        const limite = Date.now() - RETENCION_DIAS * 864e5;
        for (const f of fs.readdirSync(dir)) {
            if (!/^backend-\d{4}-\d{2}-\d{2}\.log$/.test(f)) continue;
            const p = path.join(dir, f);
            if (fs.statSync(p).mtimeMs < limite) fs.unlinkSync(p);
        }
    } catch (_) { /* nada */ }
}

const leerEstado = () => { try { return JSON.parse(fs.readFileSync(estadoFile, 'utf8')); } catch (_) { return null; } };
const escribirEstado = (o) => { try { fs.writeFileSync(estadoFile, JSON.stringify(o)); } catch (_) { /* nada */ } };

function latido() {
    const t0 = Date.now();
    return () => {
        const ahora = Date.now();
        const lag = Math.max(0, ahora - t0 - LATIDO_MS);
        const m = process.memoryUsage();
        const rss = Math.round(m.rss / 1048576), heap = Math.round(m.heapUsed / 1048576);
        muestras.push({ t: new Date().toISOString(), rss, heap, lag }); if (muestras.length > 120) muestras.shift();
        if (lag > 2000) registrar('warn', 'sistema', `El proceso estuvo trabado ${lag} ms sin responder (algo bloqueó el backend o la PC se frenó).`);
        if (rss > 1024) registrar('warn', 'sistema', `El backend usa ${rss} MB de memoria.`);
        const e = leerEstado() || {};
        escribirEstado({ ...e, pid: process.pid, inicio: ctx.inicio, ultimo_latido: new Date().toISOString(), cierre_limpio: false });
    };
}

function iniciar({ carpeta, version: v, puerto: p } = {}) {
    if (iniciado || !carpeta) return;
    iniciado = true; version = v || ''; puerto = p || null;
    dir = path.join(carpeta, 'logs'); estadoFile = path.join(dir, 'estado.json');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { dir = null; return; }
    limpiarViejos();

    // Todo lo que va a la consola, también al archivo.
    for (const [metodo, nivel] of [['log', 'info'], ['info', 'info'], ['warn', 'warn'], ['error', 'error']]) {
        consolaOriginal[metodo] = console[metodo].bind(console);
        console[metodo] = (...args) => { consolaOriginal[metodo](...args); registrar(nivel, 'backend', aTexto(args)); };
    }
    process.on('warning', (w) => registrar('warn', 'sistema', `${w.name}: ${w.message}`));
    process.on('unhandledRejection', (motivo) => registrar('error', 'sistema', `Promesa rechazada sin atrapar: ${aTexto([motivo])}`));
    process.on('uncaughtException', (err) => {
        registrar('error', 'sistema', `ERROR FATAL, el backend se detiene: ${aTexto([err])}`);
        volcar(true);
        const e = leerEstado() || {};
        escribirEstado({ ...e, cierre_limpio: false, fatal: String(err && err.message).slice(0, 300), ultimo_latido: new Date().toISOString() });
        process.exit(1);
    });
    const cerrar = (senal) => () => {
        registrar('info', 'sistema', `El backend se cierra con normalidad (${senal}).`); volcar(true);
        escribirEstado({ pid: process.pid, inicio: ctx.inicio, ultimo_latido: new Date().toISOString(), cierre_limpio: true });
        process.exit(0);
    };
    process.once('SIGINT', cerrar('SIGINT')); process.once('SIGTERM', cerrar('SIGTERM'));
    process.on('exit', () => volcar(true));

    ctx.inicio = new Date().toISOString();
    const previo = leerEstado();
    if (previo && previo.cierre_limpio === false) {
        ctx.arranque_previo = { ultimo_latido: previo.ultimo_latido, fatal: previo.fatal || null };
        registrar('warn', 'sistema', `El arranque anterior no registró un cierre normal: pudo ser una caída, un corte de luz o que la app se cerró a la fuerza. Último latido: ${previo.ultimo_latido || 'desconocido'}${previo.fatal ? `. Error fatal: ${previo.fatal}` : ''}.`);
    }
    registrar('info', 'sistema', `Arranque del backend · versión ${version} · pid ${process.pid} · Node ${process.version} · ${os.platform()} ${os.release()} · ${Math.round(os.totalmem() / 1048576)} MB de RAM${puerto ? ` · puerto ${puerto}` : ''}`);
    escribirEstado({ pid: process.pid, inicio: ctx.inicio, ultimo_latido: ctx.inicio, cierre_limpio: false });
    temporizador = setInterval(latido(), LATIDO_MS); temporizador.unref();
    setInterval(() => { volcar(false); }, 1000).unref();
    setInterval(limpiarViejos, 6 * 3600 * 1000).unref();
}

// Middleware: deja constancia de los pedidos que fallan (5xx) o tardan. Sin cuerpo, sin query, sin cabeceras.
function middlewareHttp(req, res, next) {
    const t0 = Date.now();
    res.on('finish', () => {
        const ms = Date.now() - t0;
        const ruta = String(req.originalUrl || req.url).split('?')[0].replace(/\/\d{3,}/g, '/:n');
        const quien = req.usuario ? ` usuario ${req.usuario.id}` : '';
        if (res.statusCode >= 500) registrar('error', 'http', `${req.method} ${ruta} → ${res.statusCode} en ${ms} ms${quien}`);
        else if (ms >= LENTO_MS && !/\/(stream|cambios)/.test(ruta)) registrar('warn', 'http', `Pedido lento: ${req.method} ${ruta} → ${res.statusCode} en ${ms} ms${quien}`);
    });
    res.on('close', () => { if (!res.writableEnded) registrar('warn', 'http', `El cliente cortó el pedido ${req.method} ${String(req.originalUrl).split('?')[0]} antes de recibir la respuesta`); });
    next();
}

// ── Lectura ──
function dias() {
    if (!dir) return [];
    try { return fs.readdirSync(dir).map((f) => (f.match(/^backend-(\d{4}-\d{2}-\d{2})\.log$/) || [])[1]).filter(Boolean).sort().reverse(); } catch (_) { return []; }
}
function leerDia(dia, maxBytes = 8 * 1024 * 1024) {
    if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return [];
    volcar(true);
    let fd;
    try {
        const p = archivoDe(dia); const { size } = fs.statSync(p);
        fd = fs.openSync(p, 'r'); const n = Math.min(size, maxBytes); const b = Buffer.alloc(n);
        fs.readSync(fd, b, 0, n, size - n);
        const lineas = b.toString('utf8').split('\n'); if (size > n) lineas.shift();
        return lineas.filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
    } catch (_) { return []; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch (_) { /* nada */ } }
}
function consultar({ dia, nivel, q, origen, limite = 300 } = {}) {
    const minimo = NIVELES[nivel] || 0;
    const texto = String(q || '').trim().toLowerCase();
    const lim = Math.max(1, Math.min(Number(limite) || 300, 1000));
    const todos = leerDia(dia || hoy());
    const fil = todos.filter((r) => (NIVELES[r.n] || 0) >= minimo && (!origen || r.o === origen) && (!texto || r.m.toLowerCase().includes(texto)));
    return { total: fil.length, registros: fil.slice(-lim).reverse() };
}
function rutaDia(dia) { if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null; volcar(true); const p = archivoDe(dia); return fs.existsSync(p) ? p : null; }

function resumen() {
    const m = process.memoryUsage();
    const ultimos = leerDia(hoy());
    return {
        version, pid: process.pid, node: process.version, puerto, inicio: ctx.inicio, uptime_seg: Math.round(process.uptime()),
        memoria_mb: Math.round(m.rss / 1048576), heap_mb: Math.round(m.heapUsed / 1048576), ram_total_mb: Math.round(os.totalmem() / 1048576), ram_libre_mb: Math.round(os.freemem() / 1048576),
        arranque_previo: ctx.arranque_previo, carpeta_logs: dir, dias_disponibles: dias(),
        errores_hoy: ultimos.filter((r) => r.n === 'error').length, advertencias_hoy: ultimos.filter((r) => r.n === 'warn').length,
        arranques: dias().slice(0, 7).reduce((acc, d) => { acc[d] = leerDia(d).filter((r) => r.o === 'sistema' && /^Arranque del backend/.test(r.m)).length; return acc; }, {}),
        latidos: muestras.slice(-60)
    };
}

module.exports = { iniciar, registrar, middlewareHttp, consultar, resumen, rutaDia, dias, hoy, tapar };
