'use strict';
const { get, post, loginAdmin } = require('./helpers/api');

let token;
beforeAll(async () => { token = await loginAdmin(); });

test('una base al día no tiene pendientes, ni tablas faltantes, ni migración fallida', async () => {
    const r = await get('/api/sistema/migraciones', { token });
    expect(r.status).toBe(200);
    expect(r.data.pendientes).toEqual([]);
    expect(r.data.tablas_faltantes).toEqual([]);
    expect(r.data.fallida).toBeNull();
    expect(r.data.ok).toBe(true);
    expect(r.data.total_aplicadas).toBeGreaterThan(50);
    expect(r.data.ultimas.length).toBeGreaterThan(0);
    expect(Array.isArray(r.data.errores)).toBe(true);
});

test('reintentar no rompe una base sana y devuelve el estado', async () => {
    const r = await post('/api/sistema/migraciones/reintentar', {}, { token });
    expect(r.status).toBe(200);
    expect(r.data.ok).toBe(true);
});

test('exige permiso de administración', async () => {
    const r = await get('/api/sistema/migraciones', {});
    expect([401, 403]).toContain(r.status);
});
