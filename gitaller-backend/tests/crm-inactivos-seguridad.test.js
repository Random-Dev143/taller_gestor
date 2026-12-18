'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { get, post, put, loginAdmin, baseURL } = require('./helpers/api');
const { claveBackup, cifrarArchivo, descifrarArchivo } = require('../utils/backup-cifrado');

const sufijo = Date.now().toString().slice(-6);
const hace = (dias) => new Date(Date.now() - dias * 864e5).toISOString();
let token;

beforeAll(async () => { token = await loginAdmin(); });

describe('clientes inactivos', () => {
    const CLI = `Cliente Inactivo ${sufijo}`;
    const PAT = `IN${sufijo}`;

    beforeAll(async () => {
        await post('/api/unidades', { patente: PAT, cliente: CLI, unidad: 'Daily 70C16' }, { token });
        // Cuatro visitas entre 14 y 20 meses atrás, todas cerradas.
        for (const [i, dias] of [600, 540, 480, 430].entries()) {
            const ot = `7${sufijo}${i}`;
            await post('/api/ordenes', { ot, cliente: CLI, unidad: 'Daily 70C16', patente: PAT, asesor_legajo: 'ADMIN', fecha_apertura: hace(dias) }, { token });
            await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
        }
    });

    test('lista al cliente que venía seguido y dejó de venir', async () => {
        const r = (await get(`/api/crm/inactivos?negocio=taller&q=${encodeURIComponent(CLI)}`, { token })).data;
        expect(r).toMatchObject({ negocio: 'taller', meses: 12, visitas: 3 });
        expect(r.clientes).toHaveLength(1);
        expect(r.clientes[0]).toMatchObject({ cliente: CLI.toUpperCase(), visitas_total: 4 });
        expect(r.clientes[0].meses_sin_venir).toBeGreaterThanOrEqual(13);
    });

    test('la unidad de negocio es obligatoria válida y repuestos sólo cuenta compras de repuestos', async () => {
        expect((await get('/api/crm/inactivos?negocio=otro', { token })).status).toBe(400);
        const r = (await get(`/api/crm/inactivos?negocio=repuestos&q=${encodeURIComponent(CLI)}`, { token })).data;
        expect(r.clientes).toHaveLength(0);
    });

    test('se puede crear la llamada de recupero y es idempotente', async () => {
        const id = (await get(`/api/crm/inactivos?q=${encodeURIComponent(CLI)}`, { token })).data.clientes[0].cliente_id;
        const a = await post(`/api/crm/inactivos/${id}/seguimiento`, {}, { token });
        const b = await post(`/api/crm/inactivos/${id}/seguimiento`, {}, { token });
        expect(a.status).toBe(200);
        expect(a.data.tipo).toBe('inactivo');
        expect(b.data.id).toBe(a.data.id);
        expect((await post('/api/crm/inactivos/999999/seguimiento', {}, { token })).status).toBe(404);
    });

    test('si el cliente vuelve (OT nueva) deja de figurar como inactivo', async () => {
        await post('/api/ordenes', { ot: `7${sufijo}9`, cliente: CLI, unidad: 'Daily 70C16', patente: PAT, asesor_legajo: 'ADMIN' }, { token });
        const r = (await get(`/api/crm/inactivos?q=${encodeURIComponent(CLI)}`, { token })).data;
        expect(r.clientes).toHaveLength(0);
    });

    test('los umbrales se configuran y se validan', async () => {
        expect((await put('/api/configuracion/modulos', { crm_inactivo_meses: 0 }, { token })).status).toBe(400);
        const ok = await put('/api/configuracion/modulos', { crm_inactivo_meses: 12, crm_inactivo_visitas: 3 }, { token });
        expect(ok.status).toBe(200);
    });
});

describe('tableros', () => {
    test('gerencia devuelve las secciones principales y exige sesión', async () => {
        expect((await get('/api/crm/tablero/gerencia')).status).toBe(401);
        const r = await get('/api/crm/tablero/gerencia', { token });
        expect(r.status).toBe(200);
        for (const k of ['facturacion', 'ordenes', 'nps', 'retrabajos', 'clientes_perdidos', 'posventa']) expect(r.data).toHaveProperty(k);
        expect((await get('/api/crm/tablero/gerencia?mes=2020-13', { token })).status).toBe(400);
    });

    test('repuestos devuelve sus secciones', async () => {
        const r = await get('/api/crm/tablero/repuestos?mes=2024-05', { token });
        expect(r.status).toBe(200);
        for (const k of ['facturado', 'serie', 'piezas_mas_usadas', 'clientes_perdidos']) expect(r.data).toHaveProperty(k);
    });
});

describe('seguridad', () => {
    test('las respuestas llevan cabeceras de seguridad', async () => {
        const res = await fetch(`${baseURL()}/api/configuracion`);
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('x-frame-options')).toBe('DENY');
        expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
        expect(res.headers.get('x-powered-by')).toBeNull();
    });

    test('tras 5 intentos fallidos la cuenta se bloquea un rato, aunque la clave sea correcta', async () => {
        const email = `bloqueo${sufijo}@test.com`;
        await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: 'Bloqueo', rol: 'asesor' }, { token });
        for (let i = 0; i < 5; i++) expect((await post('/api/auth/login', { email, password: 'mala-clave' })).status).toBe(401);
        const r = await post('/api/auth/login', { email, password: 'clave1234' });
        expect(r.status).toBe(429);
        const ev = (await get('/api/seguridad/eventos?limite=50', { token })).data;
        expect(ev.some(e => e.tipo === 'login_bloqueo_activado' && e.usuario === email)).toBe(true);
        expect(JSON.stringify(ev)).not.toContain('mala-clave');
    });

    test('un login correcto borra los fallos previos', async () => {
        const email = `reset${sufijo}@test.com`;
        await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: 'Reset', rol: 'asesor' }, { token });
        for (let i = 0; i < 3; i++) await post('/api/auth/login', { email, password: 'mala' });
        expect((await post('/api/auth/login', { email, password: 'clave1234' })).status).toBe(200);
        for (let i = 0; i < 4; i++) expect((await post('/api/auth/login', { email, password: 'mala' })).status).toBe(401);
    });

    test('las contraseñas nuevas piden 8 caracteres o más', async () => {
        expect((await post('/api/auth/register', { email: `corta${sufijo}@test.com`, password: '1234567', nombre_completo: 'X' })).status).toBe(400);
        expect((await post('/api/usuarios', { email: `corta2${sufijo}@test.com`, password: '123', nombre_completo: 'X', rol: 'asesor' }, { token })).status).toBe(400);
    });

    test('la pantalla de seguridad exige permiso y el cifrado de backups se activa y desactiva', async () => {
        expect((await get('/api/seguridad')).status).toBe(401);
        const e = (await get('/api/seguridad', { token })).data;
        expect(e).toHaveProperty('backup_cifrado');
        expect((await put('/api/seguridad', { backup_cifrado: 'si' }, { token })).status).toBe(400);
        expect((await put('/api/seguridad', { backup_cifrado: true }, { token })).data.backup_cifrado).toBe(true);
        expect((await get('/api/seguridad', { token })).data).toMatchObject({ backup_cifrado: true, clave_backup_existe: true });
        expect((await put('/api/seguridad', { backup_cifrado: false }, { token })).status).toBe(200);
    });
});

describe('backup cifrado', () => {
    let dir;
    beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtbk-')); });
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    test('cifra y descifra sin perder un byte, y no deja datos legibles', async () => {
        const origen = path.join(dir, 'a.db'), cif = path.join(dir, 'a.db.enc'), vuelta = path.join(dir, 'b.db');
        const datos = Buffer.concat([Buffer.from('SQLite format 3\0 Cliente Muy Reservado '), Buffer.alloc(300000, 7)]);
        fs.writeFileSync(origen, datos);
        const clave = claveBackup(dir);
        expect(claveBackup(dir).equals(clave)).toBe(true);
        await cifrarArchivo(origen, cif, clave);
        expect(fs.readFileSync(cif).includes('Cliente Muy Reservado')).toBe(false);
        await descifrarArchivo(cif, vuelta, clave);
        expect(fs.readFileSync(vuelta).equals(datos)).toBe(true);
    });

    test('con otra clave o con el archivo alterado no se abre', async () => {
        const origen = path.join(dir, 'c.db'), cif = path.join(dir, 'c.db.enc');
        fs.writeFileSync(origen, Buffer.alloc(5000, 1));
        const clave = claveBackup(dir);
        await cifrarArchivo(origen, cif, clave);
        await expect(descifrarArchivo(cif, path.join(dir, 'x.db'), Buffer.alloc(32, 9))).rejects.toThrow();
        const bytes = fs.readFileSync(cif); bytes[100] ^= 0xff; fs.writeFileSync(cif, bytes);
        await expect(descifrarArchivo(cif, path.join(dir, 'y.db'), clave)).rejects.toThrow();
    });
});

describe('teléfono de la llamada a un inactivo', () => {
    test('toma el teléfono de la unidad del cliente cuando el seguimiento no tiene patente', async () => {
        const cli = `Cliente Tel ${sufijo}`, pat = `TL${sufijo}`;
        await post('/api/unidades', { patente: pat, cliente: cli, unidad: 'Daily 70C16', telefono: '011 4000-1234' }, { token });
        for (const [i, dias] of [600, 540, 480].entries()) {
            const ot = `6${sufijo}${i}`;
            await post('/api/ordenes', { ot, cliente: cli, unidad: 'Daily 70C16', patente: pat, asesor_legajo: 'ADMIN', fecha_apertura: hace(dias) }, { token });
            await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
        }
        const id = (await get(`/api/crm/inactivos?q=${encodeURIComponent(cli)}`, { token })).data.clientes[0].cliente_id;
        const s = (await post(`/api/crm/inactivos/${id}/seguimiento`, {}, { token })).data;
        expect(s.telefono).toBe('011 4000-1234');
    });
});
