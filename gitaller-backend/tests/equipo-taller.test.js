'use strict';
// Vista del jefe de taller: qué hace cada mecánico ahora.
const { get, post, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
let token;
const L1 = `EQ${s}1`, L2 = `EQ${s}2`;
const yo = async (legajo) => (await get('/api/actividades/equipo', { token })).data.mecanicos.find(m => m.legajo === legajo);

beforeAll(async () => {
    token = await loginAdmin();
    for (const [l, n] of [[L1, `Equipo Uno ${s}`], [L2, `Equipo Dos ${s}`]]) expect((await post('/api/legajos', { legajo: l, nombre: n, rol: 'mecanico' }, { token })).status).toBeLessThan(300);
});

test('un mecánico sin tareas figura libre; con tarea asignada, con tareas; con la tarea en marcha, trabajando', async () => {
    const ot = `63${s}1`;
    expect((await post('/api/ordenes', { ot, cliente: `CLI EQ ${s}`, patente: `EQ${s}A`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token })).status).toBe(200);
    expect(await yo(L1)).toMatchObject({ estado: 'libre', ahora: null, pendientes: [], horas_hoy: 0 });

    expect((await post(`/api/actividades/orden/${ot}`, { legajos_mecanicos: [L1], descripcion: 'Cambio de aceite', tiempo_estimado: 1.5 }, { token })).status).toBe(200);
    const asignado = await yo(L1);
    expect(asignado).toMatchObject({ estado: 'con_tareas', ahora: null });
    expect(asignado.pendientes).toEqual([expect.objectContaining({ ot, descripcion: 'Cambio de aceite', horas_estimadas: 1.5 })]);
    expect((await yo(L2)).estado).toBe('libre');

    const id = asignado.pendientes[0].actividad_id;
    expect((await post(`/api/actividades/${id}/estado`, { nuevo_estado: 'En Curso', legajo_mecanico: L1 }, { token })).status).toBe(200);
    const trabajando = await yo(L1);
    expect(trabajando).toMatchObject({ estado: 'trabajando', ahora: expect.objectContaining({ ot, actividad_id: id, patente: `EQ${s}A` }), pendientes: [] });
    expect(trabajando.horas_hoy).toBeGreaterThanOrEqual(0);

    expect((await post(`/api/actividades/${id}/estado`, { nuevo_estado: 'Finalizada', legajo_mecanico: L1 }, { token })).status).toBe(200);
    expect(await yo(L1)).toMatchObject({ estado: 'libre', ahora: null });
});

test('solo quien gestiona las tareas ve al equipo (sin sesión, 401)', async () => {
    const r = await fetch(`${require('./helpers/api').baseURL()}/api/actividades/equipo`);
    expect(r.status).toBe(401);
});
