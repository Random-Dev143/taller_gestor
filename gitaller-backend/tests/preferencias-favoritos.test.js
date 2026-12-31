'use strict';
const { get, put, loginAdmin } = require('./helpers/api');
let admin;
beforeAll(async () => { admin = await loginAdmin(); });

test('los favoritos se guardan por usuario, sin repetidos y con tope', async () => {
    expect((await get('/api/preferencias')).status).toBe(401);
    const r = await put('/api/preferencias/favoritos', { favoritos: ['/ordenes', '/turnos', '/ordenes', '/posventa?tab=llamadas', 'nada', ''] }, { token: admin });
    expect(r.status).toBe(200);
    expect(r.data.favoritos).toEqual(['/ordenes', '/turnos', '/posventa?tab=llamadas']);
    expect((await get('/api/preferencias', { token: admin })).data.favoritos).toEqual(['/ordenes', '/turnos', '/posventa?tab=llamadas']);
    const muchos = Array.from({ length: 13 }, (_, i) => `/p${i}`);
    expect((await put('/api/preferencias/favoritos', { favoritos: muchos }, { token: admin })).status).toBe(400);
    expect((await put('/api/preferencias/favoritos', { favoritos: 'x' }, { token: admin })).status).toBe(400);
    await put('/api/preferencias/favoritos', { favoritos: [] }, { token: admin });
});
