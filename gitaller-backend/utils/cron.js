const fs = require('fs');
const path = require('path');
const { all, get, run, recalcularTiempoEmpleado, sincronizarEstadoOT, sincronizarEstadoActividad, DB_PATH } = require('../config/database');
const { decidirAccionCron } = require('./cronSchedule');
const backupCifrado = require('./backup-cifrado');

// [FIX] Antes esto era path.join(__dirname, '..', 'backups'). __dirname, cuando
// el backend corre empaquetado como .exe con `pkg`, apunta adentro del
// "snapshot" virtual de solo lectura que pkg mete dentro del ejecutable
// (por eso el error "Cannot mkdir in a snapshot. Try mountpoints instead.").
// La base de datos ya vive en una carpeta real y escribible (%APPDATA%\GITaller),
// así que los backups van al lado de ella, no al lado del código empaquetado.
const BACKUPS_DIR = path.join(path.dirname(DB_PATH), 'backups');
const MAX_BACKUPS = 14;

let ultimaAccionAutomatica = null;
let cronEjecutando = false; 

// Pausa/reanudación automática (mediodía): opera POR MECÁNICO, no por actividad completa.
// Si dos mecánicos comparten una tarea, cada uno se pausa/reanuda de forma independiente
// según lo que él mismo tenía en curso, no lo que tenía su compañero.
async function procesarPausaAutomatica(esAlmuerzo) {
    console.log(`[SISTEMA] Ejecutando corte automático. ¿Es almuerzo?: ${esAlmuerzo}`);
    try {
        const enCurso = await all(`SELECT actividad_id, legajo_mecanico FROM actividad_mecanicos WHERE estado = 'En Curso'`);
        const actividadesAfectadas = new Set();

        for (const m of enCurso) {
            const sesion = await get(
                `SELECT id, inicio FROM tiempos_actividad WHERE actividad_id = ? AND legajo_mecanico = ? AND fin IS NULL ORDER BY id DESC LIMIT 1`,
                [m.actividad_id, m.legajo_mecanico]
            );

            if (sesion) {
                const ahora = new Date();
                const inicioUTC = new Date(sesion.inicio.replace(' ', 'T') + 'Z');
                let horas = (ahora - inicioUTC) / (1000 * 60 * 60);
                if (horas < 0) horas = 0;

                await run(`UPDATE tiempos_actividad SET fin = CURRENT_TIMESTAMP WHERE id = ?`, [sesion.id]);
                await run(
                    `UPDATE actividad_mecanicos SET tiempo_real = tiempo_real + ?, estado = 'Pausada', auto_pausa = ? WHERE actividad_id = ? AND legajo_mecanico = ?`,
                    [horas, esAlmuerzo ? 1 : 0, m.actividad_id, m.legajo_mecanico]
                );
                // auto_pausa es de cada mecánico ("lo pausó el sistema, hay que reanudarlo solo"): un compañero
                // de la misma tarea que no estaba trabajando no se reanuda cuando vuelven del almuerzo.

                actividadesAfectadas.add(m.actividad_id);
                const actividad = await get(`SELECT ot FROM actividades WHERE id = ?`, [m.actividad_id]);
                if (actividad) await recalcularTiempoEmpleado(actividad.ot);
            }
        }

        for (const actividadId of actividadesAfectadas) {
            await sincronizarEstadoActividad(actividadId);
        }
    } catch (error) {
        console.error('[SISTEMA] Error en corte automático:', error.message);
    }
}

async function hacerBackupDB() {
    console.log('[SISTEMA] Ejecutando backup automático seguro...');
    try {
        if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });

        // Restos de un backup interrumpido (por ejemplo, la app se cerró a la mitad): se borran los
        // .tmp de más de 1 hora. Los más recientes se respetan: pueden ser de un backup en curso.
        for (const f of fs.readdirSync(BACKUPS_DIR)) {
            if (!f.startsWith('taller_') || !/\.db(\.enc)?\.tmp$/.test(f)) continue;
            const ruta = path.join(BACKUPS_DIR, f);
            try { if (Date.now() - fs.statSync(ruta).mtimeMs > 60 * 60 * 1000) fs.unlinkSync(ruta); } catch (_) { /* otro proceso lo borró */ }
        }

        const ahora = new Date();
        const stamp = ahora.toISOString().replace(/[:.]/g, '-');
        const destino = path.join(BACKUPS_DIR, `taller_${stamp}.db`);
        const temporal = `${destino}.tmp`;

        // VACUUM INTO escribe directo al archivo destino: si el proceso se corta a mitad (cierre de la
        // app, corte de luz) quedaría un .db incompleto que la rotación contaría como "el más nuevo" y
        // desplazaría a un backup bueno. Por eso se escribe en un .tmp y SOLO al terminar se renombra
        // (el renombrado es atómico): un backup con nombre .db siempre está completo.
        try {
            await run(`VACUUM INTO '${temporal.replace(/'/g, "''")}'`);
            fs.renameSync(temporal, destino);
        } catch (e) {
            try { if (fs.existsSync(temporal)) fs.unlinkSync(temporal); } catch (_) { /* nada más que hacer */ }
            throw e;
        }
        console.log(`[SISTEMA] Backup creado: ${destino}`);

        // Backup cifrado (opcional, Configuración → Seguridad): el .db común se reemplaza por su versión .db.enc.
        const cfg = await get(`SELECT backup_cifrado FROM configuracion WHERE id = 1`).catch(() => null);
        if (cfg && cfg.backup_cifrado) {
            const cifrado = `${destino}.enc`;
            try {
                await backupCifrado.cifrarArchivo(destino, `${cifrado}.tmp`, backupCifrado.claveBackup(path.dirname(DB_PATH)));
                fs.renameSync(`${cifrado}.tmp`, cifrado);
                fs.unlinkSync(destino);
                console.log(`[SISTEMA] Backup cifrado: ${cifrado}`);
            } catch (e) {
                // Si falla el cifrado se conserva el backup común: es mejor tener copia sin cifrar que no tener ninguna.
                try { if (fs.existsSync(`${cifrado}.tmp`)) fs.unlinkSync(`${cifrado}.tmp`); } catch (_) { /* nada más que hacer */ }
                console.error('[SISTEMA] No se pudo cifrar el backup (queda sin cifrar):', e.message);
            }
        }

        const archivos = fs.readdirSync(BACKUPS_DIR)
            .filter(f => /^taller_.*\.db(\.enc)?$/.test(f))
            .map(f => ({ nombre: f, ruta: path.join(BACKUPS_DIR, f), mtime: fs.statSync(path.join(BACKUPS_DIR, f)).mtimeMs }))
            .sort((a, b) => b.mtime - a.mtime);

        for (const viejo of archivos.slice(MAX_BACKUPS)) {
            fs.unlinkSync(viejo.ruta);
            console.log(`[SISTEMA] Backup antiguo eliminado por rotación: ${viejo.nombre}`);
        }
        await require('../services/seguridad.service').purgar().catch(() => {});
    } catch (error) {
        console.error('[SISTEMA] Error generando backup automático:', error.message);
    }
}

async function procesarReanudacionAutomatica() {
    console.log(`[SISTEMA] Ejecutando reanudación automática post-almuerzo.`);
    try {
        // Solo reanuda a quienes el sistema pausó automáticamente (auto_pausa=1 en su propia fila) y que
        // efectivamente seguían "Pausada" (si alguien ya arrancó otra cosa o finalizó su parte mientras
        // tanto, no lo tocamos). Los compañeros de la tarea que no estaban trabajando quedan como estaban.
        const paraReanudar = await all(`
            SELECT actividad_id, legajo_mecanico FROM actividad_mecanicos
            WHERE estado = 'Pausada' AND auto_pausa = 1
        `);

        const actividadesAfectadas = new Set();
        for (const m of paraReanudar) {
            await run(`UPDATE actividad_mecanicos SET estado = 'En Curso', auto_pausa = 0 WHERE actividad_id = ? AND legajo_mecanico = ?`, [m.actividad_id, m.legajo_mecanico]);
            await run(`INSERT INTO tiempos_actividad (actividad_id, legajo_mecanico, inicio) VALUES (?, ?, CURRENT_TIMESTAMP)`, [m.actividad_id, m.legajo_mecanico]);
            actividadesAfectadas.add(m.actividad_id);
        }
        // Marcas viejas que ya no corresponden (el mecánico no quedó pausado): se limpian.
        await run(`UPDATE actividad_mecanicos SET auto_pausa = 0 WHERE auto_pausa = 1 AND estado != 'Pausada'`);

        for (const actividadId of actividadesAfectadas) {
            await sincronizarEstadoActividad(actividadId);
        }
    } catch (error) {
        console.error('[SISTEMA] Error en reanudación automática:', error.message);
    }
}

const { verificarInformeAutomatico } = require('../services/informe-automatico.service');

function iniciarCron() {
    console.log('⏱️ Cron job de automatización iniciado.');
    
    setInterval(async () => {
        if (cronEjecutando) return; 
        
        cronEjecutando = true;
        try {
            // Informe NPS quincenal: independiente del horario laboral y de la
            // deduplicación por hora de las pausas, por eso va antes de ambos.
            await verificarInformeAutomatico();

            // Mantenimiento de la base: solo con el taller cerrado y a lo sumo una vez por día (ver services/mantenimiento.js).
            // Falla en silencio hacia el log: nunca debe frenar las pausas/backups de más abajo.
            try { await require('../services/mantenimiento').ejecutar(); }
            catch (e) { console.error('[SISTEMA] Error en el mantenimiento de la base:', e.message); }

            const ahora = new Date();
            const horaActual = ahora.getHours();
            const timeKey = `${ahora.getFullYear()}-${ahora.getMonth()}-${ahora.getDate()}-${horaActual}`;

            if (ultimaAccionAutomatica === timeKey) return; 

            // Se trae la config real de la base en cada tick (una SELECT
            // liviana cada 60s, sin costo relevante) en vez de cachearla
            // al arrancar el proceso: si alguien cambia el horario desde
            // Configuración, el cron lo empieza a respetar sin necesitar
            // reiniciar el backend.
            const config = await get(`SELECT hora_apertura, hora_cierre, hora_almuerzo_inicio, hora_almuerzo_fin, trabaja_corrido, trabaja_sabados, sabado_hora_apertura, sabado_hora_cierre FROM configuracion WHERE id = 1`);
            const accion = decidirAccionCron(ahora, config);
            if (accion === 'almuerzo') {
                await hacerBackupDB();
                await procesarPausaAutomatica(true);
                ultimaAccionAutomatica = timeKey;
            } else if (accion === 'reanudacion') {
                await procesarReanudacionAutomatica();
                ultimaAccionAutomatica = timeKey;
            } else if (accion === 'cierre') {
                await hacerBackupDB();
                await procesarPausaAutomatica(false);
                ultimaAccionAutomatica = timeKey;
            }
        } catch (error) {
            // BUG CORREGIDO: antes este bloque era try/finally SIN catch.
            // Si `get(...)` (o cualquier otro paso de acá arriba) tiraba una
            // excepción, se propagaba como una promesa rechazada sin
            // manejar — y en Node moderno eso tumba TODO el proceso por
            // default. Como este tick corre cada 60 segundos, tarde o
            // temprano un error transitorio (lock de SQLite, I/O, lo que
            // sea) terminaba cayéndose el servidor entero, sin ningún aviso
            // más allá del log. Ahora el error queda contenido acá: se
            // loguea y el cron simplemente reintenta en el siguiente tick.
            console.error('[SISTEMA] Error en el tick del cron (no debería tumbar el servidor):', error.message);
        } finally {
            cronEjecutando = false;
        }
    }, 60000);
}

// hacerBackupDB y decidirAccionCron también se usan fuera del cron (ver
// routes/sistema.js checkpoint-seguro, y tests/cron.test.js), así que se
// cuelgan como propiedades de la función exportada en vez de cambiar
// `module.exports` a un objeto — server.js hace
// `const iniciarCron = require('./utils/cron'); iniciarCron();`, así que
// el export tiene que seguir siendo invocable directamente.
module.exports = iniciarCron;
module.exports.hacerBackupDB = hacerBackupDB;
module.exports.procesarPausaAutomatica = procesarPausaAutomatica;
module.exports.procesarReanudacionAutomatica = procesarReanudacionAutomatica;
module.exports.decidirAccionCron = decidirAccionCron;