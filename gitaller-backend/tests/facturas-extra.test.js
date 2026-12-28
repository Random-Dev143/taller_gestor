'use strict';
// Más de una factura por OT: al cliente por partes, y a la marca (garantía / PDI).
const { get, post, del: borrar, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
let token;
const crearOt = async (ot, extra = {}) => {
    const r = await post('/api/ordenes', { ot, cliente: `CLI FX ${s}`, patente: `FX${s}${ot.slice(-1)}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3', monto_mano_obra: 100000, ...extra }, { token });
    expect(r.status).toBe(200);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
};
const fila = async (ot) => (await get(`/api/tablero/facturas?ot=${ot}`, { token })).data.find(f => f.ot === ot);
const del = (path) => borrar(path, { token });

beforeAll(async () => { token = await loginAdmin(); });

test('al cliente por partes: la principal primero, después las adicionales', async () => {
    const ot = `62${s}1`;
    await crearOt(ot);
    // sin la principal no se agregan otras
    expect((await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'cliente', numero: 'A-0001-2', monto_neto: 40000 }, { token })).status).toBe(409);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-0001-${s}1`, monto_neto: 60000 }, { token })).status).toBe(200);
    // el monto es obligatorio en las adicionales al cliente
    expect((await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'cliente', numero: 'A-0001-2' }, { token })).status).toBe(400);
    const r = await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'cliente', numero: `A-0001-${s}2`, monto_neto: 40000, concepto: 'Repuestos' }, { token });
    expect(r.status).toBe(200);
    expect((await fila(ot)).facturas_extra).toEqual([expect.objectContaining({ tipo: 'cliente', numero: `A-0001-${s}2`, monto_neto: 40000, concepto: 'Repuestos' })]);
    // quitarla
    expect((await del(`/api/tablero/facturas/${ot}/extra/${r.data.id}`)).status).toBe(200);
    expect((await fila(ot)).facturas_extra).toEqual([]);
});

test('una OT común no admite factura a la marca', async () => {
    const ot = `62${s}2`;
    await crearOt(ot);
    expect((await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'marca', numero: 'M-1', monto_neto: 1000 }, { token })).status).toBe(409);
});

test('factura a la marca: se refleja en el reclamo (número y monto pagado) y suma si hay varias', async () => {
    const ot = `62${s}3`;
    await crearOt(ot, { tipo_servicio: 'pre_entrega_fabrica', monto_mano_obra: 0 });
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, { numero_sap: 'SAP-1', monto_reclamado: 200000 }, { token })).status).toBe(200);
    const a = await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'marca', numero: 'M-0001', monto_neto: 150000 }, { token });
    expect(a.status).toBe(200);
    await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'marca', numero: 'M-0002', monto_neto: 30000 }, { token });
    const g = async () => (await get(`/api/ordenes/garantias/reclamos?busqueda=${ot}`, { token })).data.data.find(x => x.ot === ot);
    // la OT todavía no está finalizada: se entrega para que aparezca en Garantías
    await post(`/api/tablero/facturas/${ot}/entregar`, {}, { token });
    expect(await g()).toMatchObject({ numero_sap: 'SAP-1', monto_solicitado: 200000, monto_pagado: 180000, factura_marca: 'M-0001, M-0002' });
    await del(`/api/tablero/facturas/${ot}/extra/${a.data.id}`);
    expect(await g()).toMatchObject({ monto_pagado: 30000, factura_marca: 'M-0002' });
    // la factura de la marca no es del cliente: no cambia que la OT se pueda entregar ni cuenta como factura principal
    expect((await fila(ot)).facturada).toBe(false);
});
