'use strict';
// ─── AVISOS EN VIVO (Server-Sent Events) ────────────────────────────
// La base no puede avisarle a un navegador (es un archivo): quien avisa es este servidor. Un ÚNICO chequeo compartido lee los
// contadores de `cambios` (5 filas) y, si alguno subió, lo envía a todas las pantallas abiertas por una conexión que queda
// abierta (SSE). Sin pantallas abiertas no hay chequeo. Las pantallas no consultan por reloj: reciben el aviso y recién ahí piden datos.
//  · Tras cualquier escritura (POST/PUT/PATCH/DELETE) se revisa enseguida; además hay un chequeo de respaldo cada 2 s por si el cambio
//    lo hizo otro proceso (cron, importación).
//  · Latido cada 25 s para que ningún proxy cierre la conexión por inactividad.
//  · Solo viajan NOMBRES DE TEMA y números de versión: ningún dato de clientes ni de OT.
const { versiones } = require('./cambios');

const REVISION_MS = 2000, LATIDO_MS = 25000, MAX_AUTENTICADAS = 150, MAX_PUBLICAS = 30, MAX_PUBLICAS_POR_IP = 3;
const clientes = new Set();           // { res, publico, ip, vence }
let ultimas = null, timerRevision = null, timerLatido = null, revisando = false;

const escribir = (c, texto) => { try { c.res.write(texto); } catch { cerrar(c); } };
const evento = (v, publico) => `event: cambios\ndata: ${JSON.stringify(publico ? { ot: v.ot || 0 } : v)}\n\n`;

function cerrar(c) {
    if (!clientes.delete(c)) return;
    try { c.res.end(); } catch { /* ya cerrada */ }
    if (!clientes.size) detener();
}
function detener() { clearInterval(timerRevision); clearInterval(timerLatido); timerRevision = timerLatido = null; ultimas = null; }

async function revisar() {
    if (revisando || !clientes.size) return;
    revisando = true;
    try {
        const v = await versiones();
        const cambio = ultimas && Object.keys(v).some(t => v[t] !== ultimas[t]);
        const antes = ultimas; ultimas = v;
        if (cambio) {
            const ahora = Date.now();
            for (const c of [...clientes]) {
                if (c.vence && ahora >= c.vence) { cerrar(c); continue; }   // sesión vencida: el navegador se vuelve a autenticar
                const hay = c.publico ? (v.ot || 0) !== ((antes && antes.ot) || 0) : true;
                if (hay) escribir(c, evento(v, c.publico));
            }
        }
    } catch { /* se reintenta en el próximo chequeo */ } finally { revisando = false; }
}

function arrancar() {
    if (timerRevision) return;
    timerRevision = setInterval(revisar, REVISION_MS); timerRevision.unref();
    timerLatido = setInterval(() => {
        const ahora = Date.now();
        for (const c of [...clientes]) { if (c.vence && ahora >= c.vence) cerrar(c); else escribir(c, ': latido\n\n'); }
    }, LATIDO_MS);
    timerLatido.unref();
}

// Abre la conexión. `opts.publico`: sala de espera (sin sesión, solo el tema ot). `opts.vence`: ms epoch en que vence la sesión.
async function conectar(req, res, { publico = false, vence = 0 } = {}) {
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
    if (publico) {
        const publicas = [...clientes].filter(c => c.publico);
        if (publicas.length >= MAX_PUBLICAS || publicas.filter(c => c.ip === ip).length >= MAX_PUBLICAS_POR_IP) return res.status(429).json({ error: 'Demasiadas conexiones abiertas.' });
    } else if ([...clientes].filter(c => !c.publico).length >= MAX_AUTENTICADAS) {
        return res.status(429).json({ error: 'Demasiadas conexiones abiertas.' });
    }
    req.socket.setTimeout(0); req.socket.setNoDelay(true); req.socket.setKeepAlive(true);
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const c = { res, publico, ip, vence };
    clientes.add(c);
    req.on('close', () => cerrar(c));
    res.write('retry: 5000\n\n');
    try {
        const v = await versiones();
        if (!ultimas) ultimas = v;
        escribir(c, evento(v, publico));          // estado inicial: la pantalla arranca sabiendo en qué versión está
    } catch { /* el próximo chequeo lo completa */ }
    arrancar();
}

// Middleware: tras cualquier escritura exitosa, revisa enseguida (con un mínimo de 150 ms entre revisiones).
let ultimaRevisionYa = 0;
function alEscribir(req, res, next) {
    if (clientes.size && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
        res.on('finish', () => {
            const t = Date.now();
            if (t - ultimaRevisionYa < 150) return;
            ultimaRevisionYa = t; setTimeout(revisar, 50).unref();
        });
    }
    next();
}

const conectadas = () => ({ autenticadas: [...clientes].filter(c => !c.publico).length, publicas: [...clientes].filter(c => c.publico).length });
module.exports = { conectar, alEscribir, conectadas, revisar };
