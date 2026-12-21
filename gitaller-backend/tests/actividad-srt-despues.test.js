'use strict';
// Completar el SRT de una tarea que ya existe (se crea "en criollo" y el código se pone después).
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin;
beforeAll(async () => { admin = await loginAdmin(); });

test('una tarea creada sin SRT se vincula después a una operación del catálogo', async () => {
    const ot = `7${s}1`;
    expect((await post('/api/ordenes', { ot, cliente: `CLI SRT ${s}`, patente: `S${ot}`, unidad: 'Daily', asesor_legajo: 'ADMIN' }, { token: admin })).status).toBe(200);
    const mec = (await get('/api/legajos', { token: admin })).data.find(l => l.rol === 'mecanico' || l.es_mecanico) || (await get('/api/legajos', { token: admin })).data[0];
    const t = await post(`/api/actividades/orden/${ot}`, { descripcion: 'cambiar el filtro de aire', tiempo_estimado: 1, legajos_mecanicos: [mec.legajo], clase_servicio: 'ligero' }, { token: admin });
    expect(t.status).toBe(200);
    let det = (await get(`/api/ordenes/${ot}`, { token: admin })).data;
    const act = det.actividades[0];
    expect(act.srt_codigo).toBeNull();

    const op = await post('/api/srt', { codigo: `50 60 10 ${s.slice(0, 3)}`, descripcion: 'Cambio filtro de aire', ut: 5 }, { token: admin });
    expect(op.status).toBe(200);

    const r = await put(`/api/actividades/${act.id}`, { legajos_mecanicos: [mec.legajo], descripcion: act.descripcion, tiempo_estimado: 0.5, srt_id: op.data.id, es_servicio: false }, { token: admin });
    expect(r.status).toBe(200);
    det = (await get(`/api/ordenes/${ot}`, { token: admin })).data;
    expect(det.actividades[0]).toMatchObject({ srt_codigo: op.data.codigo, srt_ut: 5, descripcion: 'cambiar el filtro de aire', tiempo_estimado: 0.5 });

    // una operación que no existe se rechaza
    const mala = await put(`/api/actividades/${act.id}`, { legajos_mecanicos: [mec.legajo], descripcion: 'x', tiempo_estimado: 1, srt_id: 99999999 }, { token: admin });
    expect(mala.status).toBe(400);
});
