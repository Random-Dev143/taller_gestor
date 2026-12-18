'use strict';
const { get, post, loginAdmin } = require('./helpers/api');

const sufijo = 'L' + Date.now().toString().slice(-6);
const patente = `LU${sufijo}`;
const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(12, 0, 0, 0); return d.toISOString(); };
let token;

beforeAll(async () => { token = await loginAdmin(); });

describe('legajo de la unidad', () => {
    test('unidad inexistente -> 404', async () => {
        expect((await get('/api/unidades/ZZ000ZZ/legajo', { token })).status).toBe(404);
    });

    test('una unidad nueva sin OT devuelve el legajo vacío, con su turno pendiente', async () => {
        const t = await post('/api/turnos', { fecha_hora: enDias(6), cliente: `Cliente ${sufijo}`, patente, unidad: 'Tector 170E28', chasis: 'CH123', motivo: 'Service', horas_estimadas: 2 }, { token });
        expect(t.status).toBe(200);
        const r = await get(`/api/unidades/${patente.toLowerCase()}/legajo`, { token });   // la patente se busca sin importar mayúsculas
        expect(r.status).toBe(200);
        expect(r.data.unidad).toMatchObject({ patente, unidad: 'Tector 170E28', chasis: 'CH123' });
        expect(r.data.resumen).toMatchObject({ total_ots: 0, ots_abiertas: 0, facturado: 0, piezas_distintas: 0 });
        expect(r.data.ordenes).toEqual([]);
        expect(r.data.turnos_pendientes).toHaveLength(1);
        expect(r.data.cronologia.map(e => e.tipo)).toEqual(['turno']);
    });

    test('con una OT generada desde el turno: resumen, detalle de la OT y cronología (lo más nuevo primero)', async () => {
        const turno = (await get(`/api/unidades/${patente}/legajo`, { token })).data.turnos_pendientes[0];
        const ot = `6${Date.now().toString().slice(-7)}`;
        expect((await post(`/api/turnos/${turno.id}/generar-ot`, { ot, kilometraje: '45.200', asesor_legajo: 'ADMIN' }, { token })).status).toBe(200);
        const { data } = await get(`/api/unidades/${patente}/legajo`, { token });
        expect(data.resumen).toMatchObject({ total_ots: 1, ots_abiertas: 1, km_ultimo: 45200, garantias: 0 });
        expect(data.turnos_pendientes).toHaveLength(0);
        expect(data.ordenes[0]).toMatchObject({ ot, estado_actual: expect.any(String), actividades: [], repuestos: [], documentos: [] });
        expect(data.ordenes[0].turno).toMatchObject({ id: turno.id, ot });
        const tipos = data.cronologia.map(e => e.tipo);
        expect(tipos).toContain('ot');
        expect(tipos).toContain('turno');
        expect(data.cronologia.filter(e => e.ot === ot && e.hito).map(e => e.tipo)).toEqual(expect.arrayContaining(['ot', 'turno']));   // hitos: turno y OT abierta
        const fechas = data.cronologia.map(e => Date.parse(e.fecha.includes('T') ? e.fecha : e.fecha.replace(' ', 'T') + 'Z'));
        expect([...fechas].sort((a, b) => b - a)).toEqual(fechas);
    });
});
