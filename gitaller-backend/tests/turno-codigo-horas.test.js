'use strict';
// Código de turno T-AAAA-NNNN y horas reales en los aportes de la OT.
const { get, post, loginAdmin } = require('./helpers/api');
const { conHorasReales } = require('../modules/ordenes/horas-aportes');

let token;
beforeAll(async () => { token = await loginAdmin(); });

const manana = () => { const d = new Date(Date.now() + 86400000); return `${d.toISOString().slice(0, 10)}T10:00`; };

test('cada turno nace con un código T-AAAA-NNNN correlativo dentro del año', async () => {
    const s = Date.now().toString().slice(-5);
    const mk = (p) => post('/api/turnos', { fecha_hora: manana(), tipo: 'normal', cliente: `CLIENTE COD ${s}`, patente: p, unidad: 'Iveco DAILY 70C16', motivo: 'Service', horas_estimadas: 1 }, { token });
    const a = await mk(`TA${s}`);
    const b = await mk(`TB${s}`);
    expect(a.status).toBeLessThan(300);
    const ta = (await get(`/api/turnos/${a.data.id}`, { token })).data;
    const tb = (await get(`/api/turnos/${b.data.id}`, { token })).data;
    const re = /^T-(\d{4})-(\d{4,})$/;
    expect(ta.codigo).toMatch(re);
    expect(tb.codigo).toMatch(re);
    expect(Number(tb.codigo.split('-')[2])).toBe(Number(ta.codigo.split('-')[2]) + 1);
    expect(Number(ta.codigo.split('-')[1])).toBe(new Date().getFullYear());
});

test('las horas del aporte salen del tiempo real del mecánico, no del 0 guardado', () => {
    const aportes = [
        { legajo: 'M1', horas: 0, actividades: 'a' },
        { legajo: 'M1', horas: 0, actividades: 'b' },
        { legajo: 'M2', horas: 0, actividades: 'c' },
        { legajo: 'M3', horas: 1.5, actividades: 'd' },
    ];
    const r = conHorasReales(aportes, [{ legajo: 'M1', horas: 2.256 }, { legajo: 'M2', horas: 0 }]);
    expect(r[0].horas).toBe(2.26);
    expect(r[1].horas).toBe(0);      // no se cuenta dos veces
    expect(r[2].horas).toBe(0);      // sin tiempo real queda lo guardado
    expect(r[3].horas).toBe(1.5);
});

test('anular una OT exige la causa', async () => {
    const s = Date.now().toString().slice(-5);
    const d = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10) + 'T10:00';
    const t = (await post('/api/turnos', { fecha_hora: d, cliente: `C${s}`, patente: `ZA${s}`, unidad: 'Tector 170E28', motivo: 'x', horas_estimadas: 1 }, { token })).data;
    const ot = `8${s}00`;
    expect((await post(`/api/turnos/${t.id}/generar-ot`, { ot, kilometraje: '1000', asesor_legajo: 'ADMIN' }, { token })).status).toBe(200);
    expect((await post(`/api/ordenes/${ot}/anular`, {}, { token })).status).toBe(400);
    expect((await post(`/api/ordenes/${ot}/anular`, { motivo: '  ' }, { token })).status).toBe(400);
    expect((await post(`/api/ordenes/${ot}/anular`, { motivo: 'Cargada por error' }, { token })).status).toBe(200);
});
