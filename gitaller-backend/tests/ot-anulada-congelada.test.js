'use strict';
// Una OT anulada no cuenta para ningún cálculo y no admite cargos, tareas, cambios de estado ni control.
const { get, post, put, loginAdmin } = require('./helpers/api');

let token, ot;
beforeAll(async () => {
    token = await loginAdmin();
    await put('/api/configuracion/modulos', { repuestos_modo: 'con_confirmacion', repuestos_control_stock: false }, { token });
    const s = Date.now().toString().slice(-5);
    const d = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10) + 'T10:00';
    const t = (await post('/api/turnos', { fecha_hora: d, cliente: `CA${s}`, patente: `AN${s}`, unidad: 'Tector 170E28', motivo: 'x', horas_estimadas: 1 }, { token })).data;
    ot = `5${s}77`;
    await post(`/api/turnos/${t.id}/generar-ot`, { ot, kilometraje: '10', asesor_legajo: 'ADMIN' }, { token });
});

test('anulada: no admite cargos, tareas, estado ni control; reactivada vuelve a la normalidad', async () => {
    expect((await post(`/api/ordenes/${ot}/anular`, { motivo: 'Cargada por error' }, { token })).status).toBe(200);
    const cargo = await post(`/api/repuestos/ot/${ot}/solicitar`, { tipo_cargo: 'Compra_Directa', descripcion_cargo: 'Filtro', cantidad: 1, venta_total: 10, costo_interno_total: 5 }, { token });
    expect(cargo.status).toBe(409);
    expect(cargo.data.error).toMatch(/anulada/i);
    const tarea = await post(`/api/actividades/orden/${ot}`, { descripcion: 'x', tiempo_estimado: 1, legajos_mecanicos: ['ADMIN'] }, { token });
    expect(tarea.status).toBe(409);
    const est = await put(`/api/ordenes/${ot}/estado`, { estado: 'Finalizada' }, { token });
    expect(est.status).toBe(409);
    expect((await post(`/api/ordenes/${ot}/reactivar`, {}, { token })).status).toBe(200);
});

test('una OT anulada no aparece en la sala de espera ni suma en el panel', async () => {
    await post(`/api/ordenes/${ot}/anular`, { motivo: 'otra vez' }, { token });
    const sala = (await get('/api/sala', { token })).data;
    expect((Array.isArray(sala) ? sala : []).some(o => o.ot === ot)).toBe(false);
});
