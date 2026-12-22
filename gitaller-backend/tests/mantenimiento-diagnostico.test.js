'use strict';
// Mantenimiento fuera de horario + diagnóstico + conexión de solo lectura.
// La parte de base de datos se prueba en un proceso aparte con una base temporal (nunca la del usuario).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { fueraDeHorario } = require('../utils/cronSchedule');
const { get, post, loginAdmin } = require('./helpers/api');

jest.setTimeout(90000);

const cfg = { hora_apertura: 8, hora_cierre: 17, trabaja_sabados: 1, sabado_hora_apertura: 8, sabado_hora_cierre: 13 };
const f = (iso) => new Date(iso);   // hora local

describe('fueraDeHorario (puro)', () => {
    test('lunes a viernes: dentro de horario no corre; de noche y de madrugada sí', () => {
        expect(fueraDeHorario(f('2026-12-16T10:00:00'), cfg)).toBe(false);   // miércoles
        expect(fueraDeHorario(f('2026-12-16T16:59:00'), cfg)).toBe(false);
        expect(fueraDeHorario(f('2026-12-16T17:00:00'), cfg)).toBe(true);
        expect(fueraDeHorario(f('2026-12-16T03:30:00'), cfg)).toBe(true);
        expect(fueraDeHorario(f('2026-12-16T07:59:00'), cfg)).toBe(true);
    });
    test('sábado con y sin jornada; domingo siempre cerrado', () => {
        expect(fueraDeHorario(f('2026-12-19T10:00:00'), cfg)).toBe(false);   // sábado trabajando
        expect(fueraDeHorario(f('2026-12-19T14:00:00'), cfg)).toBe(true);
        expect(fueraDeHorario(f('2026-12-19T10:00:00'), { ...cfg, trabaja_sabados: 0 })).toBe(true);
        expect(fueraDeHorario(f('2026-12-20T11:00:00'), cfg)).toBe(true);    // domingo
    });
    test('sin configuración no se arriesga a correr en horario laboral', () => {
        expect(fueraDeHorario(f('2026-12-16T10:00:00'), null)).toBe(false);
    });
});

describe('mantenimiento y lectura (proceso aparte, base temporal)', () => {
    test('corre una vez por día, deja registro, no corre en horario laboral y la lectura ve lo escrito', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-mant-'));
        const script = `
            (async () => {
                const db = require('./db/connection');
                const { migrar } = require('./db/migrator');
                await migrar();
                await db.run('INSERT OR IGNORE INTO configuracion (id) VALUES (1)');   // lo que hace db/seed.js al arrancar el servidor
                const m = require('./services/mantenimiento');
                const noche = new Date('2026-12-16T22:00:00'), dia = new Date('2026-12-16T11:00:00');
                const out = {};
                out.enHorario = await m.ejecutar({ ahora: dia });
                out.primera = await m.ejecutar({ ahora: noche });
                out.segunda = await m.ejecutar({ ahora: noche });
                out.log = (await m.ultimas(20)).map(x => x.tarea + ':' + x.ok);
                // La conexión de lectura ve lo que escribe la principal (WAL) y no deja escribir.
                await db.run("CREATE TABLE IF NOT EXISTS t_lec (a INTEGER)"); await db.run("INSERT INTO t_lec VALUES (7)");
                out.lee = (await db.getLectura("SELECT a FROM t_lec")).a;
                try { await db.allLectura("INSERT INTO t_lec VALUES (8)"); out.escribe = true; } catch (e) { out.escribe = false; }
                out.sync = (await db.get('PRAGMA synchronous')).synchronous;   // 1 = NORMAL
                out.temp = (await db.get('PRAGMA temp_store')).temp_store;     // 2 = MEMORY
                await db.cerrarLectura();
                console.log('RESULTADO' + JSON.stringify(out));
                process.exit(0);
            })().catch(e => { console.error(e); process.exit(1); });`;
        const salida = execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), env: { ...process.env, APPDATA: dir, NODE_ENV: 'test' }, encoding: 'utf8' });
        const r = JSON.parse(salida.split('RESULTADO')[1]);
        expect(r.enHorario).toMatchObject({ corrio: false });
        expect(r.primera.corrio).toBe(true);
        expect(r.primera.hechas.map(h => h.tarea)).toEqual(expect.arrayContaining(['optimize', 'quick_check', 'analyze']));
        expect(r.primera.hechas.every(h => h.ok)).toBe(true);
        expect(r.segunda).toMatchObject({ corrio: false, motivo: 'ya corrió hoy' });
        expect(r.log).toEqual(expect.arrayContaining(['optimize:1', 'quick_check:1']));
        expect(r.lee).toBe(7);
        expect(r.escribe).toBe(false);
        expect(r.sync).toBe(1);
        expect(r.temp).toBe(2);
        fs.rmSync(dir, { recursive: true, force: true });
    });
});

describe('endpoints de diagnóstico', () => {
    let token;
    beforeAll(async () => { token = await loginAdmin(); });
    test('exige sesión y permiso', async () => {
        expect((await get('/api/sistema/diagnostico')).status).toBe(401);
    });
    test('devuelve estado de base, tablas, mantenimiento y tiempos de peticiones', async () => {
        // Con toda la suite corriendo hay cientos de rutas medidas y el listado muestra solo las 40 que más tiempo consumen: se parte de cero.
        expect((await post('/api/sistema/diagnostico/reiniciar', {}, { token })).status).toBe(200);
        await get('/api/cambios', { token });
        const r = await get('/api/sistema/diagnostico', { token });
        expect(r.status).toBe(200);
        expect(r.data.base.bytes).toBeGreaterThan(0);
        expect(r.data.base.sqlite).toMatch(/^3\./);
        expect(Array.isArray(r.data.tablas)).toBe(true);
        expect(r.data.tablas.length).toBeGreaterThan(0);
        expect(r.data.peticiones.rutas.some(x => x.ruta.includes('/api/cambios'))).toBe(true);
        expect(JSON.stringify(r.data)).not.toMatch(/token|password/i);
    });
    test('mantenimiento manual corre y queda en el registro', async () => {
        const r = await post('/api/sistema/mantenimiento', {}, { token });
        expect(r.status).toBe(200);
        expect(r.data.corrio).toBe(true);
        const d = (await get('/api/sistema/diagnostico', { token })).data;
        expect(d.mantenimiento.optimize).toMatchObject({ ok: 1 });
        expect(d.mantenimiento.quick_check).toMatchObject({ ok: 1 });
    });
});
