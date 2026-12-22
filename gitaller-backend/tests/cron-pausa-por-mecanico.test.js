'use strict';
// Reanudación automática después del almuerzo: la marca "lo pausó el sistema" es de cada mecánico.
// Antes estaba en la actividad y, cuando uno de los dos operarios de una tarea volvía a trabajar, el compañero
// (que había pausado a mano o nunca arrancó) también se activaba solo.
// Se prueba en un proceso aparte con una base temporal, sin tocar la del usuario.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// El proceso aparte crea la base y corre todas las migraciones: con toda la suite en paralelo puede tardar bastante más que en solitario.
jest.setTimeout(90000);

test('al volver del almuerzo solo se reanuda a quien el sistema pausó, no a su compañero de tarea', () => {
    const script = `
        const { get, run, all } = require('./config/database');
        const cron = require('./utils/cron');
        (async () => {
            for (let i = 0; i < 100; i++) { try { await get('SELECT auto_pausa FROM actividad_mecanicos LIMIT 1'); break; } catch (_) { await new Promise(r => setTimeout(r, 100)); } }
            await run("INSERT INTO clientes (nombre) VALUES ('CLI CRON')");
            const cli = (await get("SELECT id FROM clientes WHERE nombre = 'CLI CRON'")).id;
            await run("INSERT INTO unidades (patente, unidad, cliente_id) VALUES ('CR111AA', 'Daily', ?)", [cli]);
            for (const l of ['M1', 'M2', 'M3']) await run("INSERT OR IGNORE INTO legajos (legajo, nombre, rol) VALUES (?, ?, 'mecanico')", [l, 'Mec ' + l]);
            // El legajo ADMIN lo crea el arranque del servidor de forma asíncrona: acá no se espera, se asegura.
            await run("INSERT OR IGNORE INTO legajos (legajo, nombre, rol) VALUES ('ADMIN', 'Admin', 'jefe')");
            await run("INSERT INTO ordenes (ot, patente, asesor_legajo, fecha_apertura) VALUES ('9001', 'CR111AA', 'ADMIN', date('now'))");
            await run("INSERT INTO actividades (ot, descripcion, tiempo_estimado, legajo_mecanico) VALUES ('9001', 'tarea en equipo', 2, 'M1')");
            const act = (await get("SELECT id FROM actividades WHERE ot = '9001'")).id;
            // M1 trabajando; M2 la había pausado él mismo; M3 nunca la arrancó
            await run("INSERT INTO actividad_mecanicos (actividad_id, legajo_mecanico, estado) VALUES (?, 'M1', 'En Curso')", [act]);
            await run("INSERT INTO actividad_mecanicos (actividad_id, legajo_mecanico, estado) VALUES (?, 'M2', 'Pausada')", [act]);
            await run("INSERT INTO actividad_mecanicos (actividad_id, legajo_mecanico, estado) VALUES (?, 'M3', 'Asignada')", [act]);
            await run("INSERT INTO tiempos_actividad (actividad_id, legajo_mecanico, inicio) VALUES (?, 'M1', datetime('now', '-1 hour'))", [act]);

            const estados = async () => Object.fromEntries((await all("SELECT legajo_mecanico l, estado e FROM actividad_mecanicos WHERE actividad_id = ?", [act])).map(r => [r.l, r.e]));
            await cron.procesarPausaAutomatica(true);          // sale a almorzar
            const alAlmuerzo = await estados();
            await cron.procesarReanudacionAutomatica();         // vuelve del almuerzo
            const alVolver = await estados();
            const abiertas = (await all("SELECT legajo_mecanico l FROM tiempos_actividad WHERE actividad_id = ? AND fin IS NULL", [act])).map(r => r.l);
            console.log('RESULTADO:' + JSON.stringify({ alAlmuerzo, alVolver, abiertas }));
            process.exit(0);
        })().catch(e => { console.error(e); process.exit(1); });`;
    let out;
    try { out = execFileSync(process.execPath, ['-e', script], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, APPDATA: fs.mkdtempSync(path.join(os.tmpdir(), 'cron-')), JWT_SECRET: 'x'.repeat(40) },
        encoding: 'utf8', timeout: 80000, stdio: ['ignore', 'pipe', 'pipe']
    }); } catch (e) { throw new Error(`El proceso de prueba falló (${e.signal || e.status}): ${String(e.stderr || '').slice(-1500)}`); }
    const r = JSON.parse(out.split('RESULTADO:')[1].trim());
    expect(r.alAlmuerzo).toEqual({ M1: 'Pausada', M2: 'Pausada', M3: 'Asignada' });
    expect(r.alVolver).toEqual({ M1: 'En Curso', M2: 'Pausada', M3: 'Asignada' });
    expect(r.abiertas).toEqual(['M1']);
});
