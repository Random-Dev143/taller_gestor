'use strict';
// El historial de la OT impresa es la línea de tiempo del trabajo (apertura, asignación, mecánicos, cierre, control),
// no el registro de cambios de la base de datos.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin;
beforeAll(async () => { admin = await loginAdmin(); });

test('la OT impresa muestra apertura, asignación, trabajo de cada mecánico y control, sin rutas ni cambios internos', async () => {
    const ot = `5${s}`;
    expect((await post('/api/ordenes', { ot, cliente: `CLI HT ${s}`, patente: `HT${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin })).status).toBe(200);
    const mec = (await get('/api/legajos', { token: admin })).data[0];
    const t = await post(`/api/actividades/orden/${ot}`, { descripcion: 'Cambio de aceite', tiempo_estimado: 1, legajos_mecanicos: [mec.legajo], clase_servicio: 'ligero' }, { token: admin });
    expect(t.status).toBe(200);

    const d = (await get(`/api/cumplimiento/os/${ot}/documento/cierre`, { token: admin })).data;
    const eventos = d.historial.map(h => h.evento);
    expect(eventos[0]).toBe('Apertura de la OT');
    expect(eventos).toContain('Asignación');
    const asig = d.historial.find(h => h.evento === 'Asignación');
    expect(asig.detalle).toBe('Cambio de aceite');
    expect(asig.quien).toBe(mec.nombre);
    // nada de rutas HTTP, revisiones ni acciones internas
    expect(JSON.stringify(d.historial)).not.toMatch(/POST |PUT |OS_EDITAR|OS_IMPRIMIR|\/api\//);
    d.historial.forEach(h => expect(h).toEqual({ fecha: expect.any(String), evento: expect.any(String), quien: expect.any(String), detalle: expect.any(String) }));
    // ordenado cronológicamente
    const fechas = d.historial.map(h => h.fecha);
    expect([...fechas].sort()).toEqual(fechas);
});

test('una operación cargada en la ficha y la tarea con el mismo SRT no se cuentan dos veces', async () => {
    const ot = `8${s}`;
    expect((await post('/api/ordenes', { ot, cliente: `CLI DUP ${s}`, patente: `DU${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin })).status).toBe(200);
    const cr = await post('/api/srt', { codigo: `TD${s}`.slice(0, 4) + 'PD' + s.slice(-3), descripcion: 'PD prueba', ut: 20 }, { token: admin });
    expect(cr.status).toBe(200);
    const op = cr.data;
    const mec = (await get('/api/legajos', { token: admin })).data[0];
    expect((await post(`/api/actividades/orden/${ot}`, { descripcion: 'PDI', tiempo_estimado: 2, legajos_mecanicos: [mec.legajo], clase_servicio: 'ligero', srt_id: op.id }, { token: admin })).status).toBe(200);
    expect((await put(`/api/cumplimiento/os/${ot}`, { operaciones: [{ srt: op.codigo, descripcion: 'PDI', ut: 20, cargo: 'C' }] }, { token: admin })).status).toBe(200);
    const d = (await get(`/api/cumplimiento/os/${ot}/documento/cierre`, { token: admin })).data;
    expect(d.tiempos.filas.length).toBe(1);
    expect(d.tiempos.total.ut).toBe(20);
});
