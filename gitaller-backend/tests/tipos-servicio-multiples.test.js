'use strict';
// Una OT con varios tipos de servicio (servicio + reparación) y las estadísticas de motivos y tareas.
const { get, post, put, loginAdmin } = require('./helpers/api');

const sufijo = Date.now().toString().slice(-6);
const hoy = new Date().toISOString().slice(0, 10);
const mes = hoy.slice(0, 7);
let token;
const crearOt = (extra) => post('/api/ordenes', { cliente: `Cliente MT ${sufijo}`, unidad: 'Daily 70C16', asesor_legajo: 'ADMIN', ...extra }, { token });
const detalle = async (ot) => (await get(`/api/ordenes/${ot}`, { token })).data;

beforeAll(async () => { token = await loginAdmin(); });

describe('varios tipos de servicio por OT', () => {
    test('se guardan varios, sin duplicados, el primero queda como principal y el viejo campo sigue funcionando', async () => {
        expect((await crearOt({ ot: `9${sufijo}1`, patente: `MA${sufijo}`, tipos_servicio: ['servicio_m1', 'reparacion_cliente', 'servicio_m1'] })).status).toBe(200);
        const d = await detalle(`9${sufijo}1`);
        expect(d.tipos_servicio).toEqual(['servicio_m1', 'reparacion_cliente']);
        expect(d.tipo_servicio).toBe('servicio_m1');
        expect((await crearOt({ ot: `9${sufijo}2`, patente: `MB${sufijo}`, tipo_servicio: 'servicio_m2' })).status).toBe(200);
        expect((await detalle(`9${sufijo}2`)).tipos_servicio).toEqual(['servicio_m2']);
    });

    test('uno inválido en la lista se rechaza y editar reemplaza la lista (vacía = sin tipos)', async () => {
        expect((await crearOt({ ot: `9${sufijo}3`, patente: `MC${sufijo}`, tipos_servicio: ['servicio_m1', 'inventado'] })).status).toBe(400);
        const r = await put(`/api/ordenes/9${sufijo}1`, { tipos_servicio: ['reparacion_cliente', 'chapa_cliente'] }, { token });
        expect(r.status).toBe(200);
        expect((await detalle(`9${sufijo}1`)).tipos_servicio).toEqual(['reparacion_cliente', 'chapa_cliente']);
        await put(`/api/ordenes/9${sufijo}1`, { tipos_servicio: ['servicio_m1', 'reparacion_cliente'] }, { token });
        await put(`/api/ordenes/9${sufijo}2`, { tipos_servicio: [] }, { token });
        const d = await detalle(`9${sufijo}2`);
        expect(d.tipos_servicio).toEqual([]);
        expect(d.tipo_servicio).toBeNull();
        await put(`/api/ordenes/9${sufijo}2`, { tipos_servicio: ['servicio_m2'] }, { token });
    });

    test('una OT con servicio + reparación cuenta como servicio para el próximo service', async () => {
        const pat = `MD${sufijo}`;
        await crearOt({ ot: `9${sufijo}4`, patente: pat, tipos_servicio: ['reparacion_cliente', 'servicio_m3'] });
        const r = (await get(`/api/crm/proximos-servicios?patente=${pat}`, { token })).data;
        expect(r[0].ultimo).toMatchObject({ ot: `9${sufijo}4`, origen: 'tipo' });
        // y una con solo reparación no cuenta
        const pat2 = `ME${sufijo}`;
        await crearOt({ ot: `9${sufijo}5`, patente: pat2, tipos_servicio: ['reparacion_cliente'] });
        const r2 = (await get(`/api/crm/proximos-servicios?patente=${pat2}`, { token })).data;
        expect(r2[0] ? r2[0].ultimo : null).toBeFalsy();
    });
});

describe('OT generada desde un turno', () => {
    test('el turno pasa los varios tipos de servicio a la OT', async () => {
        const t = await post('/api/turnos', { fecha_hora: new Date().toISOString(), tipo: 'normal', cliente: `Cliente MT ${sufijo}`, patente: `MT${sufijo}`, unidad: 'Daily', telefono: '1155550000', motivo: 'Service y ruido', asesor_legajo: 'ADMIN' }, { token });
        expect(t.status).toBe(200);
        const r = await post(`/api/turnos/${t.data.id}/generar-ot`, { ot: `9${sufijo}7`, kilometraje: '30000', asesor_legajo: 'ADMIN', tipos_servicio: ['servicio_m2', 'reparacion_cliente'] }, { token });
        expect(r.status).toBe(200);
        expect((await detalle(`9${sufijo}7`)).tipos_servicio).toEqual(['servicio_m2', 'reparacion_cliente']);
    });
});

describe('estadísticas de motivos y tareas', () => {
    test('cuenta tipos, categorías, combinaciones y datos sin clasificar', async () => {
        await crearOt({ ot: `9${sufijo}6`, patente: `MF${sufijo}`, kilometraje: '120000' });
        const r = await get(`/api/informes/mensual/motivos?mes=${mes}`, { token });
        expect(r.status).toBe(200);
        const d = r.data;
        expect(d.total_ot).toBeGreaterThanOrEqual(5);
        const m1 = d.por_tipo.find(t => t.clave === 'servicio_m1');
        expect(m1.ot).toBeGreaterThanOrEqual(1);
        expect(d.servicio_mas_reparacion).toBeGreaterThanOrEqual(1);
        expect(d.combinaciones.some(c => c.tipos.includes('Servicio M1') && c.tipos.includes('Reparación cargo cliente'))).toBe(true);
        expect(d.calidad_dato.sin_tipo).toBeGreaterThanOrEqual(1);
        expect(d.motivos.some(x => x.motivo === 'Sin clasificar')).toBe(true);
        expect(d.kilometraje.find(k => k.rango === '100.000 a 200.000').ot).toBeGreaterThanOrEqual(1);
        expect(Array.isArray(d.tendencia)).toBe(true);
    });

    test('agrupa tareas por clase y tareas escritas a mano, y limita el período', async () => {
        const mec = `MM${sufijo}`;
        await post('/api/legajos', { legajo: mec, nombre: 'Mecánico Motivos', rol: 'mecanico' }, { token });
        // La lista muestra solo las 12 más repetidas y otras suites cargan tareas en el mismo mes: se repite una tarea única.
        for (let i = 0; i < 30; i++) await post(`/api/actividades/orden/9${sufijo}6`, { descripcion: `Cambio de pastillas ${sufijo}`, tiempo_estimado: 1, legajos_mecanicos: [mec] }, { token });
        const d = (await get(`/api/informes/mensual/motivos?mes=${mes}&fresco=1`, { token })).data;
        expect(d.tareas.total).toBeGreaterThanOrEqual(30);
        expect(d.tareas.top_texto_libre.length).toBeLessThanOrEqual(12);
        expect(d.tareas.top_texto_libre.some(t => t.texto === `cambio de pastillas ${sufijo}`)).toBe(true);
        // Hasta 10 años se puede consultar; más de eso se rechaza.
        const largo = await get(`/api/informes/mensual/motivos?desde=2017-01-01&hasta=2026-12-31&fresco=1`, { token });
        expect(largo.status).toBe(200);
        expect(largo.data.total_ot).toBeGreaterThan(0);
        expect((await get(`/api/informes/mensual/motivos?desde=2015-01-01&hasta=2026-12-31`, { token })).status).toBe(400);
    });
});
