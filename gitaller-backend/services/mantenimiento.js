'use strict';
// ─── MANTENIMIENTO AUTOMÁTICO DE LA BASE (fuera del horario laboral) ─
// Corre desde el tick del cron (utils/cron.js), SOLO cuando el taller está cerrado según la Configuración (horas de apertura/cierre,
// sábados, domingos siempre cerrado) y a lo sumo una vez por día. El checkpoint del WAL ya se hace cada 3 minutos (server.js) y el
// backup en el almuerzo y al cierre (cron), así que acá solo va lo que falta:
//   · todos los días ........ PRAGMA optimize (actualiza estadísticas del planificador solo donde hace falta; es liviano)
//   · cada 7 días ........... quick_check (integridad, por la conexión de lectura: no frena nada) + ANALYZE
//   · cada 30 días .......... VACUUM, solo si la base tiene mucho espacio libre sin usar (si no, no tiene sentido y bloquea la base)
// Cada corrida queda en `mantenimiento_log` para verla en Configuración → Diagnóstico.
const { run, get, all, getLectura, allLectura } = require('../db/connection');

const UMBRAL_VACUUM = { ratio: 0.25, bytes: 20 * 1024 * 1024 };
const DIAS = { quick_check: 7, vacuum: 30 };

const { fueraDeHorario } = require('../utils/cronSchedule');

const hoyLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const diasDesde = (fechaISO, hoy) => Math.round((Date.parse(hoy + 'T00:00:00') - Date.parse(fechaISO + 'T00:00:00')) / 86400000);

async function registrar(fecha, tarea, ok, ms, detalle) {
    await run(`INSERT INTO mantenimiento_log (fecha, tarea, ok, duracion_ms, detalle) VALUES (?,?,?,?,?)`,
        [fecha, tarea, ok ? 1 : 0, ms, typeof detalle === 'string' ? detalle : JSON.stringify(detalle || {})]);
    // El registro no crece sin límite: se conservan las últimas 200 corridas.
    await run(`DELETE FROM mantenimiento_log WHERE id <= (SELECT MAX(id) FROM mantenimiento_log) - 200`);
}
async function conTiempo(fecha, tarea, fn) {
    const t0 = Date.now();
    try { const d = await fn(); await registrar(fecha, tarea, true, Date.now() - t0, d); return { tarea, ok: true, detalle: d }; }
    catch (e) { await registrar(fecha, tarea, false, Date.now() - t0, e.message); return { tarea, ok: false, error: e.message }; }
}

async function espacio() {
    const pc = (await get(`PRAGMA page_count`)).page_count, fl = (await get(`PRAGMA freelist_count`)).freelist_count, ps = (await get(`PRAGMA page_size`)).page_size;
    return { paginas: pc, libres: fl, bytes: pc * ps, bytes_libres: fl * ps, ratio_libre: pc ? fl / pc : 0 };
}

// `forzar` (para pruebas / botón manual): ignora el horario y los intervalos y corre todo, salvo el VACUUM, que sigue pidiendo el umbral.
async function ejecutar({ ahora = new Date(), forzar = false } = {}) {
    const cfg = await get(`SELECT hora_apertura, hora_cierre, trabaja_sabados, sabado_hora_apertura, sabado_hora_cierre FROM configuracion LIMIT 1`);
    if (!forzar && !fueraDeHorario(ahora, cfg)) return { corrio: false, motivo: 'horario laboral' };
    const hoy = hoyLocal(ahora);
    const ultima = async (tarea) => (await get(`SELECT fecha FROM mantenimiento_log WHERE tarea = ? AND ok = 1 ORDER BY id DESC LIMIT 1`, [tarea]))?.fecha;
    const ultOptimize = await ultima('optimize');
    if (!forzar && ultOptimize === hoy) return { corrio: false, motivo: 'ya corrió hoy' };

    const hechas = [];
    hechas.push(await conTiempo(hoy, 'optimize', async () => { await run('PRAGMA optimize'); return {}; }));

    const uq = await ultima('quick_check');
    if (forzar || !uq || diasDesde(uq, hoy) >= DIAS.quick_check) {
        hechas.push(await conTiempo(hoy, 'quick_check', async () => {
            const filas = await allLectura('PRAGMA quick_check');
            const msg = filas.map(f => f.quick_check);
            if (msg.length !== 1 || msg[0] !== 'ok') throw new Error('La base tiene inconsistencias: ' + msg.slice(0, 5).join(' | '));
            return { resultado: 'ok' };
        }));
        hechas.push(await conTiempo(hoy, 'analyze', async () => { await run('ANALYZE'); return {}; }));
    }

    const uv = await ultima('vacuum');
    if (forzar || !uv || diasDesde(uv, hoy) >= DIAS.vacuum) {
        const e = await espacio();
        if (e.ratio_libre >= UMBRAL_VACUUM.ratio && e.bytes_libres >= UMBRAL_VACUUM.bytes) {
            hechas.push(await conTiempo(hoy, 'vacuum', async () => { await run('VACUUM'); return { antes: e, despues: await espacio() }; }));
        } else if (!uv || diasDesde(uv, hoy) >= DIAS.vacuum) {
            // No hacía falta: se anota igual para no volver a evaluarlo todos los días.
            await registrar(hoy, 'vacuum', true, 0, { omitido: 'poco espacio libre', ...e });
        }
    }
    return { corrio: true, hechas };
}

async function ultimas(n = 20) {
    return all(`SELECT id, fecha, creado_en, tarea, ok, duracion_ms, detalle FROM mantenimiento_log ORDER BY id DESC LIMIT ?`, [n]);
}

module.exports = { ejecutar, fueraDeHorario, espacio, ultimas, hoyLocal };
