'use strict';
// Registro persistente del backend: filtro de datos sensibles, detección de cierres anormales y rutas de consulta.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { get, post, loginAdmin } = require('./helpers/api');
const { tapar } = require('../utils/registro-sistema');

const MODULO = path.join(__dirname, '..', 'utils', 'registro-sistema.js');
const correr = (carpeta, codigo) => spawnSync(process.execPath, ['-e', `const r = require(${JSON.stringify(MODULO)}); r.iniciar({ carpeta: ${JSON.stringify(carpeta)}, version: 'test' }); ${codigo}`], { encoding: 'utf8', timeout: 20000 });

describe('filtro', () => {
    test('tapa tokens, claves y JWT', () => {
        const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MTIzNDU2Nzg5fQ.abcdefghijklmnopqrstuv';
        const t = tapar(`Authorization: Bearer abc.def.ghi ${jwt} {"password":"hunter2","clave":"x y"} token=zzz9 smtp_clave: "otra"`);
        for (const malo of ['abc.def.ghi', 'hunter2', 'zzz9', 'otra', jwt]) expect(t).not.toContain(malo);
    });
});

describe('proceso', () => {
    let carpeta;
    beforeAll(() => { carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-')); });

    test('un cierre normal no deja aviso; un corte brusco sí', () => {
        const a = correr(carpeta, `console.log('hola'); setTimeout(() => process.emit('SIGTERM'), 300);`);
        expect(a.status).toBe(0);
        const b = correr(carpeta, `const x = r.resumen(); console.log(JSON.stringify({ previo: x.arranque_previo })); setTimeout(() => process.kill(process.pid, 'SIGKILL'), 200);`);
        expect(JSON.parse(b.stdout.split('\n').find(l => l.startsWith('{'))).previo).toBeNull();
        const c = correr(carpeta, `const x = r.resumen(); console.log(JSON.stringify({ previo: x.arranque_previo, arranques: Object.values(x.arranques)[0] })); setTimeout(() => process.exit(0), 200);`);
        const o = JSON.parse(c.stdout.split('\n').find(l => l.startsWith('{')));
        expect(o.previo).not.toBeNull();
        expect(o.arranques).toBe(3);
        const lineas = fs.readFileSync(path.join(carpeta, 'logs', fs.readdirSync(path.join(carpeta, 'logs')).find(f => f.endsWith('.log'))), 'utf8');
        expect(lineas).toMatch(/no registró un cierre normal/);
        expect(lineas).toMatch(/se cierra con normalidad/);
    });

    test('un error no atrapado queda escrito antes de que el proceso muera', () => {
        const r = correr(carpeta, `setTimeout(() => { throw new Error('explotó algo'); }, 100);`);
        expect(r.status).toBe(1);
        const archivo = path.join(carpeta, 'logs', fs.readdirSync(path.join(carpeta, 'logs')).find(f => f.endsWith('.log')));
        expect(fs.readFileSync(archivo, 'utf8')).toMatch(/ERROR FATAL.*explotó algo/);
        const siguiente = correr(carpeta, `console.log(JSON.stringify(r.resumen().arranque_previo)); process.exit(0);`);
        expect(siguiente.stdout).toMatch(/explotó algo/);
    });
});

describe('API', () => {
    let admin;
    beforeAll(async () => { admin = await loginAdmin(); });

    test('el resumen y los registros solo los ve quien corresponde', async () => {
        expect((await get('/api/registro-backend/resumen')).status).toBe(401);
        const r = await get('/api/registro-backend/resumen', { token: admin });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ version: expect.any(String), pid: expect.any(Number) });
        expect(r.data.dias_disponibles.length).toBeGreaterThan(0);
        const l = await get('/api/registro-backend/registros?q=Arranque%20del%20backend', { token: admin });
        expect(l.status).toBe(200);
        expect(l.data.registros.some(x => x.o === 'sistema')).toBe(true);
    });

    test('un equipo puede avisar un corte y queda en el registro, sin datos peligrosos', async () => {
        const r = await post('/api/registro-backend/cliente', { desde: '2026-12-30T10:00:00.000Z', hasta: '2026-12-30T10:00:42.000Z', segundos: 42, motivo: 'Failed to fetch', pantalla: '/turnos' }, { token: admin });
        expect(r.status).toBe(200);
        const l = (await get('/api/registro-backend/registros?origen=cliente', { token: admin })).data.registros;
        expect(l[0].m).toMatch(/42 s sin poder comunicarse/);
        expect(l[0].n).toBe('warn');
        expect((await post('/api/registro-backend/cliente', { segundos: 1 })).status).toBe(401);
    });

    test('se puede bajar el día en texto', async () => {
        const res = await fetch(`${require('./helpers/api').baseURL()}/api/registro-backend/descargar`, { headers: { Authorization: `Bearer ${admin}` } });
        expect(res.status).toBe(200);
        expect(res.headers.get('content-disposition')).toMatch(/registro-backend-\d{4}-\d{2}-\d{2}\.txt/);
        expect(await res.text()).toMatch(/Arranque del backend/);
    });
});
