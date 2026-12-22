'use strict';
// Configuración → exigir al menos un tipo de servicio en la OT (por defecto sí; los tests la apagan al arrancar).
const { post, put, get, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let token;
const config = (v) => put('/api/configuracion/modulos', { tipo_servicio_obligatorio: v }, { token });

beforeAll(async () => { token = await loginAdmin(); });
afterAll(async () => { await config(false); });

test('con la exigencia encendida no se crea ni se deja sin tipo una OT', async () => {
    expect((await config(true)).status).toBe(200);
    expect((await get('/api/configuracion/modulos', { token })).data.tipo_servicio_obligatorio).toBe(true);
    const base = { cliente: `Cliente TO ${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN' };
    const sin = await post('/api/ordenes', { ...base, ot: `4${s}1`, patente: `TO${s}1` }, { token });
    expect(sin.status).toBe(400);
    expect(sin.data.error).toMatch(/tipo de servicio/i);
    expect((await post('/api/ordenes', { ...base, ot: `4${s}1`, patente: `TO${s}1`, tipos_servicio: [] }, { token })).status).toBe(400);
    expect((await post('/api/ordenes', { ...base, ot: `4${s}1`, patente: `TO${s}1`, tipos_servicio: ['servicio_m1', 'reparacion_cliente'] }, { token })).status).toBe(200);
    // El texto viejo (tipo_servicio) también sirve.
    expect((await post('/api/ordenes', { ...base, ot: `4${s}2`, patente: `TO${s}2`, tipo_servicio: 'servicio_m2' }, { token })).status).toBe(200);
    // Editar otros datos sin tocar los tipos se puede; dejar la lista vacía, no.
    expect((await put(`/api/ordenes/4${s}1`, { kilometraje: '1500' }, { token })).status).toBe(200);
    expect((await put(`/api/ordenes/4${s}1`, { tipos_servicio: [] }, { token })).status).toBe(400);
    expect((await get(`/api/ordenes/4${s}1`, { token })).data.tipos_servicio).toEqual(['servicio_m1', 'reparacion_cliente']);
});

test('apagada, la OT puede quedar sin tipo', async () => {
    expect((await config(false)).status).toBe(200);
    expect((await post('/api/ordenes', { cliente: `Cliente TO ${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', ot: `4${s}3`, patente: `TO${s}3` }, { token })).status).toBe(200);
});
