'use strict';
// Hora del taller: Argentina (GMT-3, sin horario de verano). Se fija antes de usar cualquier fecha para que no dependa de la configuración del equipo.
process.env.TZ = 'America/Argentina/Buenos_Aires';
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');

// ─── JWT_SECRET: generado localmente por instalación, nunca distribuido ───
// IMPORTANTE (seguridad): este secret firma las sesiones de los usuarios.
// NO debe hardcodearse en el código ni distribuirse igual en cada instalador,
// porque el .exe está compilado con `pkg` y es reversible: cualquiera que
// consiga el instalador podría extraer un secret compartido y forjar tokens
// válidos para CUALQUIER instalación del sistema, no solo la suya.
//
// En vez de eso: en el primer arranque de cada PC se genera un secret
// aleatorio de 512 bits y se guarda en %APPDATA%\GITaller\secret.key (la
// misma carpeta donde ya vive taller.db). En arranques siguientes se
// reutiliza el mismo archivo, así las sesiones no se invalidan cada vez que
// el watchdog reinicia el backend. Este archivo nunca sale de la PC del
// cliente: no viaja en el instalador, no está en el código fuente ni en git.
const appDataPath = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const APP_DIR = path.join(appDataPath, 'GITaller');
if (!fs.existsSync(APP_DIR)) fs.mkdirSync(APP_DIR, { recursive: true });

// Registro persistente (archivos diarios en %APPDATA%\GITaller\logs): se arranca antes que nada para no perder ni el primer mensaje.
const registroSistema = require('./utils/registro-sistema');
registroSistema.iniciar({ carpeta: APP_DIR, version: (() => { try { return require('./package.json').version; } catch (_) { return ''; } })() });

const SECRET_FILE = path.join(APP_DIR, 'secret.key');

function obtenerOGenerarSecret() {
    if (fs.existsSync(SECRET_FILE)) {
        const existente = fs.readFileSync(SECRET_FILE, 'utf8').trim();
        if (existente) return existente;
    }
    const nuevoSecret = crypto.randomBytes(64).toString('hex'); // 512 bits
    fs.writeFileSync(SECRET_FILE, nuevoSecret, { mode: 0o600 });
    console.log('🔑 Nuevo JWT_SECRET generado para esta instalación:', SECRET_FILE);
    return nuevoSecret;
}

// Se define ANTES de requerir cualquier otro módulo (como middlewares/auth.js),
// porque ese módulo lee process.env.JWT_SECRET apenas se carga.
process.env.JWT_SECRET = obtenerOGenerarSecret();

// Cargamos igual un .env opcional (junto al propio ejecutable) para otras
// variables no sensibles, como PORT. Ya no se usa para JWT_SECRET.
const exeDir = path.dirname(process.pkg ? process.execPath : __filename);
// quiet: true evita que dotenv imprima sus "tips" promocionales (incluye
// anuncios de servicios de terceros) en cada arranque del servidor.
require('dotenv').config({ path: path.join(exeDir, '.env'), quiet: true });

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser'); // 2. Manejador de cookies
const rateLimit = require('express-rate-limit'); // 3. Límite de peticiones

const iniciarCron = require('./utils/cron');
const { requireAuth } = require('./middlewares/auth'); // 4. Middleware de seguridad

const app = express();
// Último recurso si la consulta a `configuracion.puerto_servidor` fallara
// por completo (no es el puerto por defecto de una instalación nueva — ese
// se define en el esquema, ver db/migrations/001_schema_inicial.js). Se
// deja en 5881 a propósito: es el puerto histórico de producción, así que
// ante un error de lectura de la config es la apuesta más segura.
const PORT = process.env.PORT || 5881;
const FIRMAS_DIR = path.join(APP_DIR, 'firmas');

if (!fs.existsSync(FIRMAS_DIR)) {
    fs.mkdirSync(FIRMAS_DIR, { recursive: true });
}

// ─── SEGURIDAD: LIMITADORES DE PETICIONES (RATE LIMIT) ─────────────
// Límite general: Máximo 100 peticiones por minuto por IP
const limiterGeneral = rateLimit({
    windowMs: 1 * 60 * 1000, 
    max: 100,
    message: { error: 'Demasiadas peticiones. Por favor, espere un momento.' },
    standardHeaders: true,
    legacyHeaders: false,
    // Solo en la suite de tests (globalSetup arranca el server con NODE_ENV=test):
    // la suite hace >100 peticiones/min desde una sola IP y recibía 429 al azar.
    // En producción NODE_ENV no vale 'test', así que el límite sigue activo.
    skip: () => process.env.NODE_ENV === 'test',
});

// Límite estricto para Sala de Espera: Máximo 15 peticiones por minuto por IP
// (El frontend actualiza cada 30 segundos, por lo que 2 peticiones/minuto es lo normal)
const limiterSala = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: 15,
    message: { error: 'Límite de recargas excedido para la sala de espera.' }
});

// ─── MIDDLEWARES BASE ─────────────────────────────────────────────
app.use(require('./middlewares/seguridad').cabecerasSeguridad);
// Las exportaciones a Excel mandan tablas completas: ese único endpoint admite un cuerpo más grande.
const jsonNormal = express.json(), jsonGrande = express.json({ limit: '8mb' });
app.use((req, res, next) => (req.path === '/api/exportar/xlsx' ? jsonGrande : jsonNormal)(req, res, next));
app.use(cookieParser());
app.use(registroSistema.middlewareHttp);
app.use(limiterGeneral); // Aplicamos el límite general a todo el servidor

// Un origen rechazado por CORS se ve en el navegador como "no se pudo conectar": se deja constancia (una vez cada 10 min por origen).
const corsAvisados = new Map();
function avisarCors(origen) {
    const ahora = Date.now();
    if (ahora - (corsAvisados.get(origen) || 0) < 600000) return;
    corsAvisados.set(origen, ahora);
    registroSistema.registrar('warn', 'http', `CORS rechazó un pedido que venía de ${String(origen).slice(0, 120)}. Si es un equipo de la red, el navegador va a mostrar «no se pudo conectar con el servidor».`);
}

// Configuración estricta de CORS para red local
const corsOptions = {
    origin: function (origin, callback) {
        if (!origin) return callback(null, true);

        // Se añaden los esquemas nativos de Tauri (Mac/Linux y Windows)
        const allowedOrigins = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$|^tauri:\/\/localhost$|^http:\/\/tauri\.localhost$/;

        if (allowedOrigins.test(origin)) {
            callback(null, true);
        } else {
            avisarCors(origin);
            callback(new Error('Acceso denegado por políticas de CORS. Origen no autorizado.'));
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // X-Causa: causa de la modificación de una OT controlada. X-Canal: origen del pedido (auditoría).
    // Sin estar acá el navegador/Tauri bloquea el pedido en el preflight ("No se pudo conectar con el servidor").
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Causa', 'X-Canal']
};
app.use(cors(corsOptions));

// ─── ARCHIVOS ESTÁTICOS ───────────────────────────────────────────
// El logo del taller es público (lo muestra la pantalla de ingreso). Las firmas de los legajos pide sesión: como una etiqueta <img>
// no puede mandar el encabezado Authorization, el frontend agrega el token en ?t= (solo para esta carpeta).
app.use('/firmas', async (req, res, next) => {
    if (/^\/logo_taller[^/]*$/i.test(req.path)) return next();
    try {
        const jwt = require('jsonwebtoken');
        const { obtenerUsuarioConPermisos, JWT_SECRET, extraerToken } = require('./middlewares/auth');
        const token = extraerToken(req) || (typeof req.query.t === 'string' ? req.query.t : '');
        if (!token) return res.status(401).end();
        const usuario = await obtenerUsuarioConPermisos(jwt.verify(token, JWT_SECRET).id);
        if (!usuario || usuario.estado !== 'aprobado') return res.status(401).end();
        res.set('Cache-Control', 'private, max-age=300');
        return next();
    } catch (_) { return res.status(401).end(); }
}, express.static(FIRMAS_DIR));
// (El frontend/dist se registra MÁS ABAJO, después de todas las rutas
// /api — ver comentario junto a sincronizarDist(). Si se registra acá
// arriba, su catch-all intercepta también las peticiones GET a /api/*
// y las deja colgadas sin respuesta, porque el handler no llama a next()
// cuando el path empieza con /api.)

// ─── RUTAS PÚBLICAS (No requieren token) ──────────────────────────
app.get('/status', (req, res) => {
    res.json({ status: 'API IVEMAR activa', version: '3.0 - Segura' });
});

// Fase 1 · Identidad y auditoría: guardia de OT controladas/selladas + bitácora de todo cambio.
{
    const { guardia, auditar } = require('./modules/auditoria/auditoria.middleware');
    app.use('/api', require('./services/cambios-stream').alEscribir);   // tras cada escritura avisa a las pantallas abiertas
    app.use('/api', require('./services/diagnostico').medir);   // cronometra las peticiones en memoria (pantalla Diagnóstico)
    app.use('/api', guardia, auditar);
    app.use('/api', require('./modules/tablero/tablero.service').alFinalizarCambio);   // el tablero se pone al día tras cada cambio
    app.use('/api/cumplimiento', require('./modules/auditoria/cumplimiento.routes'));
}
app.use('/api/auth/register', rateLimit({
    windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Se hicieron demasiados registros desde este equipo. Probá más tarde.' },
    skip: () => process.env.NODE_ENV === 'test',
}));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/tablero', require('./modules/tablero/tablero.routes'));
app.use('/api/finanzas', require('./modules/finanzas/finanzas.routes'));
app.use('/api/compras', require('./modules/compras/compras.routes'));
app.use('/api/tesoreria', require('./modules/tesoreria/tesoreria.routes'));
app.use('/api/contabilidad', require('./modules/contabilidad/contabilidad.routes'));
// Avisos en vivo (SSE): la pantalla abre UNA conexión y recibe los contadores cuando cambian. Se autentica con el header Authorization
// (nunca con el token en la URL: las URL quedan en los logs). Si la sesión vence, el servidor cierra y el navegador vuelve a entrar.
app.get('/api/cambios/stream', requireAuth(), (req, res) => {
    const exp = (() => { try { return (require('jsonwebtoken').decode(String(req.headers.authorization || '').slice(7)) || {}).exp || 0; } catch { return 0; } })();
    require('./services/cambios-stream').conectar(req, res, { vence: exp ? exp * 1000 : 0 });
});
// ¿Hay algo nuevo? Contadores por tema (ver migración 042): unos pocos bytes. Las pantallas piden los datos pesados solo si cambian.
app.get('/api/cambios', requireAuth(), async (req, res) => res.json(await require('./services/cambios').versiones()));
app.use('/api/sala', limiterSala, require('./routes/sala')); // Sala blindada con su propio limitador
app.use('/api/configuracion', require('./routes/configuracion'));


// ─── RUTAS PROTEGIDAS (Requieren sesión válida y permisos específicos) ───

// Agenda y Contactos
// La ficha (legajo) de la unidad también la puede abrir quien trabaja desde la vista del taller o las OT.
app.get('/api/unidades/:patente/legajo', requireAuth(['agenda_ver', 'agenda_gestionar', 'turno_ver', 'turno_gestionar', 'ot_ver_detalle']), async (req, res) => {
    try { res.json(await require('./services/legajo-unidad').obtener(req.params.patente.toUpperCase())); }
    catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
app.use('/api/unidades', requireAuth(['agenda_ver', 'agenda_gestionar']), require('./routes/unidades'));

// RRHH y Legajos
app.use('/api/legajos', requireAuth(['legajo_ver', 'legajo_gestionar']), require('./routes/legajos'));

// Órdenes de Trabajo (Si tiene al menos uno de estos permisos, pasa)
app.use('/api/ordenes', requireAuth(['ot_ver_lista', 'ot_crear', 'ot_editar']), require('./modules/ordenes/ordenes.routes'));

// Turnos (agenda del asesor) y legajo digital de la OT (PDFs). Cada endpoint exige
// además su permiso específico dentro del router; acá solo se pide estar habilitado
// para alguna de las funciones.
app.use('/api/registro-backend', requireAuth(), require('./modules/registro-backend/registro.routes'));
app.use('/api/preferencias', requireAuth(), require('./modules/preferencias/preferencias.routes'));
app.use('/api/firmas', require('./modules/os/firmas.routes'));
app.use('/api/recordatorios', requireAuth(['usuario_gestionar']), require('./modules/turnos/recordatorios.routes'));
app.use('/api/turnos', requireAuth(['turno_ver', 'turno_gestionar', 'ot_ver_detalle']), require('./modules/turnos/turnos.routes'));
app.use('/api/analitica', requireAuth(['ot_ver_lista', 'turno_ver', 'tarea_gestionar_todas', 'informe_operativo', 'informe_financiero']), require('./modules/analitica/analitica.routes'));
app.use('/api/presupuestos', requireAuth(['turno_ver', 'turno_gestionar']), require('./modules/presupuestos/presupuestos.routes'));
app.use('/api/ot-documentos', requireAuth(['turno_ver', 'turno_gestionar', 'ot_ver_detalle', 'ot_documento_subir', 'ot_foto_subir']), require('./modules/turnos/documentos.routes'));

// Repuestos (catálogo, stock, pedidos a las OT) y catálogo SRT. Cada endpoint exige su permiso específico en el router.
app.use('/api/repuestos', requireAuth(['repuesto_ver', 'repuesto_gestionar', 'repuesto_solicitar', 'repuesto_confirmar']), require('./modules/repuestos/repuestos.routes'));
app.use('/api/crm', requireAuth(['crm_ver', 'crm_gestionar']), require('./modules/crm/crm.routes'));
app.use('/api/srt', requireAuth(['srt_ver', 'srt_cargar', 'srt_gestionar', 'ot_editar', 'tarea_gestionar_todas']), require('./modules/srt/srt.routes'));

// Tareas Operativas
app.use('/api/actividades', requireAuth(['tarea_ver_propias', 'tarea_gestionar_todas']), require('./modules/actividades/actividades.routes'));

// Feriados y Excepciones
app.use('/api/feriados', requireAuth(['ausencia_justificar', 'rol_gestionar']), require('./routes/feriados'));

// Informes y Estadísticas
app.use('/api/informes', requireAuth(['informe_financiero', 'informe_operativo', 'informe_taller']), require('./routes/informes'));

// Planilla quincenal de NPS (permiso propio: incluye datos de contacto de clientes)
app.use('/api/reporte-nps', requireAuth(['informe_nps']), require('./routes/reporte-nps'));

// Importación de clientes/unidades desde planillas Excel (con aprobación de cambios)
app.use('/api/importacion', requireAuth(['agenda_importar']), require('./modules/importacion/importacion.routes'));

// Configuración y Administración del Sistema
app.use('/api/usuarios', requireAuth(['usuario_gestionar']), require('./routes/usuarios'));
app.use('/api/roles', requireAuth(['rol_gestionar']), require('./routes/roles')); // <-- NUEVA RUTA PARA ROLES

// Mantenimiento del sistema (checkpoint seguro del WAL + backup antes de
// cerrar). La propia ruta exige estar logueado (requireAuth([]) por
// endpoint), así que no se envuelve acá con un requireAuth adicional.
app.use('/api/sistema', require('./routes/sistema'));
app.use('/api/seguridad', require('./routes/seguridad'));
app.use('/api/exportar', require('./routes/exportar'));

// --- SERVIR EL FRONTEND A LA RED LOCAL (TV, Celulares) ---
// IMPORTANTE: este bloque va DESPUÉS de todas las rutas /api. Si se
// registra antes, su catch-all intercepta también los GET a /api/* y los
// deja colgados sin respuesta (el handler no llama a next() para esos
// paths), lo que hace que el frontend nunca reciba respuesta de /auth/me
// y quede con una pantalla en blanco esperando para siempre.
//
// El dist viaja EMBEBIDO dentro del .exe (ver pkg.assets en package.json).
// __dirname acá apunta al snapshot virtual de pkg, no a disco real —eso
// está bien, es justo de ahí de donde lo leemos para copiarlo una sola vez
// a %APPDATA%\GITaller\dist, que es carpeta real y persistente, y queda
// fuera de la carpeta de instalación (no al lado del .exe).
const distSourcePath = path.join(__dirname, 'dist');
const distPath = path.join(APP_DIR, 'dist'); // %APPDATA%\GITaller\dist

// La app corre sin consola visible (sidecar de Tauri), así que dejamos
// constancia en un archivo de log dentro de APP_DIR. Es la única forma
// práctica de diagnosticar esto en una instalación real del cliente.
const DIST_LOG_FILE = path.join(APP_DIR, 'dist-sync.log');
function logDist(msg) {
    const linea = `[${new Date().toISOString()}] ${msg}\n`;
    try { fs.appendFileSync(DIST_LOG_FILE, linea); } catch (_) { /* no-op */ }
}

// fs.cpSync (y en general las variantes "nativas" de copiado que dependen
// de lstat con paths largos \\?\...) NO son compatibles con el filesystem
// virtual que pkg monta para leer el snapshot embebido en el .exe.
// readdirSync / readFileSync / mkdirSync / writeFileSync sí lo son, así que
// copiamos a mano recorriendo el árbol con esas.
function copiarRecursivoDesdeSnapshot(origen, destino) {
    fs.mkdirSync(destino, { recursive: true });
    const entradas = fs.readdirSync(origen, { withFileTypes: true });
    for (const entrada of entradas) {
        const origenPath = path.join(origen, entrada.name);
        const destinoPath = path.join(destino, entrada.name);
        if (entrada.isDirectory()) {
            copiarRecursivoDesdeSnapshot(origenPath, destinoPath);
        } else {
            const contenido = fs.readFileSync(origenPath);
            fs.writeFileSync(destinoPath, contenido);
        }
    }
}

function sincronizarDist() {
    logDist(`__dirname = ${__dirname}`);
    logDist(`distSourcePath = ${distSourcePath}`);
    logDist(`distPath (destino) = ${distPath}`);

    if (!fs.existsSync(distSourcePath)) {
        logDist('ERROR: no se encontró dist embebido en el paquete (distSourcePath no existe). La UI de red no estará disponible.');
        return false;
    }
    try {
        const archivos = fs.readdirSync(distSourcePath);
        logDist(`dist embebido encontrado con ${archivos.length} entradas: ${archivos.join(', ')}`);

        // Se sobreescribe en cada arranque: así %APPDATA% siempre refleja
        // la versión del .exe que está corriendo, sin mezclar versiones viejas.
        fs.rmSync(distPath, { recursive: true, force: true });
        copiarRecursivoDesdeSnapshot(distSourcePath, distPath);
        logDist('OK: dist copiado correctamente a APPDATA.');
        return true;
    } catch (err) {
        logDist(`ERROR copiando dist a AppData: ${err.stack || err}`);
        return false;
    }
}

if (sincronizarDist()) {
    // 1. Sirve los archivos estáticos compilados (JS, CSS, imágenes)
    app.use(express.static(distPath));

    // 2. Redirige cualquier otra ruta de la red al index.html para que funcione Vue Router
    // NOTA: Express 5 (path-to-regexp v8) ya no acepta '*' como string suelto,
    // hay que usar una regex equivalente. Como este bloque ya está DESPUÉS
    // de todas las rutas /api, cualquier GET a /api/* que no matcheó arriba
    // ya cayó en un 404 real de Express antes de llegar acá — no hace falta
    // el chequeo de req.path.startsWith('/api') para "no hacer nada", pero
    // lo dejamos igual como capa extra de seguridad explícita.
    app.get(/.*/, (req, res) => {
        if (!req.path.startsWith('/api') && !req.path.startsWith('/firmas')) {
            res.sendFile(path.join(distPath, 'index.html'));
        } else {
            res.status(404).json({ error: 'Recurso de API no encontrado' });
        }
    });
}

// ─── MANEJO GLOBAL DE ERRORES ──────────────────────────────────────
// Va al final, después de TODAS las rutas (Express lo reconoce como
// manejador de errores por tener 4 parámetros). Cualquier error lanzado
// (o promesa rechazada) dentro de un handler async de cualquier ruta
// /api/* cae acá — ver middlewares/errorHandler.js para el detalle.
const errorHandler = require('./middlewares/errorHandler');
app.use(errorHandler);

// ─── INICIAR TAREAS PROGRAMADAS ────────────────────────────────────
iniciarCron();
require('./modules/turnos/recordatorios.service').iniciar();
// Anclas de la bitácora: al arrancar y cada hora (cierran los días ya terminados).
{
    const { anclarPendientes } = require('./modules/auditoria/bitacora.service');
    const anclar = () => anclarPendientes().catch((e) => console.error('⚠️ Anclas de bitácora:', e.message));
    setTimeout(anclar, 5000).unref();
    setInterval(anclar, 3600 * 1000).unref();
}

// ─── CHECKPOINT PERIÓDICO DEL WAL (independiente del cron por hora) ──
// Motivo: cerrar la ventana de la app mata el sidecar de Node a la fuerza
// (ver src-tauri/src/lib.rs, child.kill()), sin darle chance de terminar
// limpio. Confiar en que el cierre haga el checkpoint es frágil — si esa
// llamada llega a fallar o demorar, la ventana puede quedar sin poder
// cerrarse (bug real que ya pasó). La solución robusta es la contraria:
// que el WAL NUNCA llegue a crecer mucho en primer lugar, sin depender
// del cierre para nada. Por eso se vuelca a disco solo, cada pocos
// minutos, sin importar si la app se cierra bien, mal, o se corta la luz.
//
// PASSIVE vuelca el contenido del WAL a la base, pero NO achica el
// archivo -wal en disco — solo TRUNCATE lo hace. Como el problema real
// reportado era justamente "WAL enorme" (tamaño en disco creciendo sin
// control), acá se usa TRUNCATE. Es seguro llamarlo periódicamente: si en
// ese instante hay una lectura en curso que todavía necesita datos del
// WAL, SQLite simplemente no llega a truncar del todo esa vez (no tira
// error) y se vuelve a intentar en el siguiente tick, 3 minutos después.
const CHECKPOINT_PERIODICO_MS = 3 * 60 * 1000; // cada 3 minutos
setInterval(async () => {
    try {
        const { run } = require('./config/database'); // cacheado por Node, no vuelve a ejecutar el módulo
        await run('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (error) {
        // No debe tumbar el servidor por esto — se reintenta solo en el
        // próximo tick. Ver utils/cron.js para el mismo criterio (con su
        // propio catch agregado tras un bug real de proceso caído).
        console.error('[SISTEMA] Error en checkpoint periódico del WAL:', error.message);
    }
}, CHECKPOINT_PERIODICO_MS);

// ─── ARRANQUE DINÁMICO ─────────────────────────────────────────────
const { get } = require('./config/database');
const { appFolder } = require('./db/connection');
const fsSync = require('fs');

// Levanta el servidor en el puerto indicado, manejando explícitamente el
// error EADDRINUSE (puerto ocupado). Antes este error no se manejaba y,
// si un proceso backend anterior seguía vivo/colgado ocupando el puerto
// (por ejemplo tras un reinicio del watchdog de Tauri), el proceso nuevo
// moría en el acto de forma silenciosa y el watchdog nunca lograba
// "revivir" el backend. Ahora reintenta unas cuantas veces antes de rendirse.
function iniciarServidor(port, intento = 1) {
    const MAX_INTENTOS = 5;
    require('./modules/tablero/tablero.service').iniciarPeriodico();
    const server = app.listen(port, '0.0.0.0', () => {
        console.log(`🚀 API Taller Segura activa en http://0.0.0.0:${port}`);
        console.log(`📁 Firmas y Logos: ${FIRMAS_DIR}`);

        // Publicamos el puerto REAL en el que quedamos escuchando en un archivo
        // dentro de %APPDATA%\GITaller (o su equivalente de dev, ver
        // db/connection.js), para que el frontend de Tauri lo pueda leer al
        // arrancar y arme la URL de la API contra el puerto correcto sin
        // necesitar recompilar el frontend. Ver src/runtimePort.js.
        try {
            const runtimePortFile = path.join(appFolder, 'runtime-port.json');
            fsSync.writeFileSync(runtimePortFile, JSON.stringify({
                port,
                actualizado_en: new Date().toISOString()
            }));
        } catch (error) {
            console.error('⚠️ No se pudo escribir runtime-port.json (el frontend puede quedar apuntando a un puerto viejo):', error.message);
        }
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            if (intento >= MAX_INTENTOS) {
                console.error(`❌ Puerto ${port} sigue ocupado tras ${MAX_INTENTOS} intentos. Abortando.`);
                process.exit(1);
                return;
            }
            console.error(`⚠️ Puerto ${port} ocupado (intento ${intento}/${MAX_INTENTOS}). Reintentando en 1.5s...`);
            setTimeout(() => iniciarServidor(port, intento + 1), 1500);
        } else {
            console.error('❌ Error al iniciar servidor:', err);
            process.exit(1);
        }
    });
}

// Esperamos a que database.js termine de crear/migrar las tablas.
// Se mantiene un pequeño margen (500ms) en vez de 1.5s fijos, ya que en la
// mayoría de los arranques la migración termina mucho antes; esto agiliza
// el arranque general y ayuda a que el frontend cargue la configuración
// en el primer intento en vez de tener que reintentar varias veces.
setTimeout(async () => {
    try {
        const conf = await get(`SELECT puerto_servidor FROM configuracion WHERE id = 1`);
        const PORT_FINAL = (conf && conf.puerto_servidor) ? conf.puerto_servidor : PORT;
        iniciarServidor(PORT_FINAL);
    } catch (error) {
        // Fallback de emergencia
        iniciarServidor(PORT);
    }
}, 500);
