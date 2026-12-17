'use strict';
const { get, post, put, loginAdmin } = require('./helpers/api');

const sufijo = Date.now().toString().slice(-6);
const MEC = `SL${sufijo}`, OT = `8${sufijo}`;
const RANGO = 'desde=2018-03-01&hasta=2018-04-01';       // período aislado del resto de la suite
let token, srtId;

const nuevaTarea = async (descripcion, extra = {}) => {
    await post(`/api/actividades/orden/${OT}`, { descripcion, tiempo_estimado: 1, legajos_mecanicos: [MEC], ...extra }, { token });
    const acts = (await get(`/api/ordenes/${OT}`, { token })).data.actividades;
    return acts.find(a => a.descripcion === descripcion);
};
// Trabaja la tarea entre dos instantes (UTC) y la termina
const trabajar = async (act, inicio, fin) => {
    await post(`/api/actividades/${act.id}/tiempos`, { inicio, fin, legajo_mecanico: MEC }, { token });
    const r = await post(`/api/actividades/${act.id}/estado`, { nuevo_estado: 'Finalizada', legajo_mecanico: MEC }, { token });
    expect(r.status).toBe(200);
};
const metrica = async () => (await get(`/api/informes/mensual/financiero?${RANGO}`, { token })).data.servicios_en_plazo;

beforeAll(async () => {
    token = await loginAdmin();
    await post('/api/legajos', { legajo: MEC, nombre: 'Mecánico Ligeros', rol: 'mecanico' }, { token });
    await post('/api/ordenes', { ot: OT, cliente: `Cliente SL${sufijo}`, patente: `SL${sufijo}`, unidad: 'Tector', asesor_legajo: 'ADMIN' }, { token });
    await put('/api/configuracion/modulos', { eficiencia_clases: ['ligero'], eficiencia_horas: 24, eficiencia_meta_pct: 100, eficiencia_nombre: '' }, { token });
});

describe('clase de servicio por tarea', () => {
    test('la tarea nace "ligero" por defecto y acepta Ligeros, Regular, Pesado y Reparación eléctrica', async () => {
        const t = await nuevaTarea('Service M1');
        expect(t.clase_servicio).toBe('ligero');
        const e = await nuevaTarea('Cambio de embrague', { clase_servicio: 'pesado' });
        expect(e.clase_servicio).toBe('pesado');
        const x = await nuevaTarea('Alternador', { clase_servicio: 'Reparación eléctrica' });
        expect(x.clase_servicio).toBe('electrico');
        const r = await nuevaTarea('Revisión general', { clase_servicio: 'regular' });
        expect(r.clase_servicio).toBe('regular');
        expect((await post(`/api/actividades/orden/${OT}`, { descripcion: 'X', tiempo_estimado: 1, legajos_mecanicos: [MEC], clase_servicio: 'enorme' }, { token })).status).toBe(400);
    });

    test('la clase elegida se guarda en la operación del SRT y la próxima vez viene sola', async () => {
        const op = await post('/api/srt', { codigo: `SL-${sufijo}`, descripcion: 'Cambio de frenos', ut: 10 }, { token });
        srtId = op.data.id;
        expect(op.data.clase_servicio).toBeNull();
        const t = await nuevaTarea('Frenos 1', { srt_id: srtId, clase_servicio: 'pesado' });
        expect(t.clase_servicio).toBe('pesado');
        expect(t.srt_id).toBe(srtId);
        expect((await get(`/api/srt/${srtId}`, { token })).data.clase_servicio).toBe('pesado');
        const t2 = await nuevaTarea('Frenos 2', { srt_id: srtId });            // sin elegir clase
        expect(t2.clase_servicio).toBe('pesado');
        expect((await get(`/api/srt/buscar?q=SL-${sufijo}`, { token })).data[0].clase_servicio).toBe('pesado');
    });

    test('se puede cambiar la clase de la tarea y la operación del SRT', async () => {
        const t = await nuevaTarea('Para cambiar');
        await put(`/api/actividades/${t.id}`, { descripcion: 'Para cambiar', tiempo_estimado: 1, clase_servicio: 'electrico' }, { token });
        expect((await get(`/api/ordenes/${OT}`, { token })).data.actividades.find(a => a.id === t.id).clase_servicio).toBe('electrico');
        expect((await put(`/api/srt/${srtId}`, { clase_servicio: 'ligero' }, { token })).data.clase_servicio).toBe('ligero');
    });
});

describe('servicios en plazo (24 h desde que el mecánico comienza)', () => {
    test('valores por defecto: meta 100 %, 24 h, solo ligeros y nombre neutro (sin marca)', async () => {
        const m = (await get('/api/configuracion/modulos', { token })).data;
        expect(m).toMatchObject({ eficiencia_meta_pct: 100, eficiencia_horas: 24, eficiencia_clases: ['ligero'], marca_nombre: '' });
        expect((await metrica()).nombre).toBe('Servicios en plazo');
    });

    test('cuenta por tarea: dentro de 24 h cumple, pasadas las 24 h no; pesados y eléctricos no cuentan', async () => {
        const a = await nuevaTarea('Ligero rápido');
        await trabajar(a, '2018-03-10 12:00:00', '2018-03-10 15:00:00');          // 3 h
        const b = await nuevaTarea('Ligero justo');
        await trabajar(b, '2018-03-11 12:00:00', '2018-03-12 12:00:00');          // exactamente 24 h
        const c = await nuevaTarea('Ligero tardío');
        await trabajar(c, '2018-03-12 12:00:00', '2018-03-13 12:00:01');          // 24 h y 1 s
        const d = await nuevaTarea('Pesado', { clase_servicio: 'pesado' });
        await trabajar(d, '2018-03-12 12:00:00', '2018-03-20 12:00:00');
        const e = await nuevaTarea('Eléctrico', { clase_servicio: 'electrico' });
        await trabajar(e, '2018-03-12 12:00:00', '2018-03-25 12:00:00');
        const m = await metrica();
        expect(m).toMatchObject({ total: 3, a_tiempo: 2, pct: 66.7, cumple: false, meta_pct: 100, horas: 24 });
    });

    test('el plazo corre desde el primer "comenzar" aunque haya pausas, y suma sesiones', async () => {
        const t = await nuevaTarea('Con pausa');
        await post(`/api/actividades/${t.id}/tiempos`, { inicio: '2018-03-15 12:00:00', fin: '2018-03-15 13:00:00', legajo_mecanico: MEC }, { token });
        await trabajar(t, '2018-03-16 10:00:00', '2018-03-16 11:00:00');          // terminó 23 h después de comenzar
        expect((await metrica()).total).toBe(4);
        expect((await metrica()).a_tiempo).toBe(3);
    });

    test('lo configurable: horas, meta, clases que cuentan y nombre de la métrica', async () => {
        await put('/api/configuracion/modulos', { eficiencia_clases: ['ligero', 'regular', 'pesado'], eficiencia_horas: 200, eficiencia_meta_pct: 90, eficiencia_nombre: 'Servicios del día' }, { token });
        const m = await metrica();
        expect(m).toMatchObject({ nombre: 'Servicios del día', meta_pct: 90, horas: 200, clases: ['ligero', 'regular', 'pesado'] });
        expect(m.total).toBe(5);              // + el pesado
        expect(m.cumple).toBe(m.pct >= 90);
        expect((await put('/api/configuracion/modulos', { eficiencia_clases: ['xx'] }, { token })).status).toBe(400);
        expect((await put('/api/configuracion/modulos', { eficiencia_meta_pct: 0 }, { token })).status).toBe(400);
        await put('/api/configuracion/modulos', { eficiencia_clases: ['ligero'], eficiencia_horas: 24, eficiencia_meta_pct: 100, eficiencia_nombre: '' }, { token });
    });

    test('un período sin tareas terminadas da "sin datos" (null), no 0 %', async () => {
        const m = (await get('/api/informes/mensual/financiero?desde=2015-01-01&hasta=2015-02-01', { token })).data.servicios_en_plazo;
        expect(m).toMatchObject({ total: 0, pct: null, cumple: null });
    });
});
