'use strict';
// PDI / garantía sin trabajos fuera de garantía: en lugar de «Facturar» llevan «Reclamado» (se reclama a la marca); la factura de la marca se carga después.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
let token;
const crearOt = async (ot, extra = {}) => {
    const r = await post('/api/ordenes', { ot, cliente: `CLI RM ${s}`, patente: `RM${s}${ot.slice(-1)}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3', ...extra }, { token });
    expect(r.status).toBe(200);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
};
const DATOS = { numero_sap: 'SAP-4500123', monto_reclamado: 180000 };
const fila = async (ot) => (await get(`/api/ordenes?estado=activas&busqueda=${ot}&limit=20`, { token })).data.data.find(o => o.ot === ot);

beforeAll(async () => { token = await loginAdmin(); });

test('una OT de PDI (pre-entrega cargo fábrica) sin importes del cliente es reclamable y se marca como reclamada', async () => {
    const ot = `61${s}1`;
    await crearOt(ot, { tipo_servicio: 'pre_entrega_fabrica' });
    expect(await fila(ot)).toMatchObject({ reclamable: true, reclamado: false });
    // sin N° de SAP o sin monto no se puede marcar como reclamada
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, { monto_reclamado: 1000 }, { token })).status).toBe(400);
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, { numero_sap: 'X1' }, { token })).status).toBe(400);
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, { numero_sap: 'X1', monto_reclamado: 0 }, { token })).status).toBe(400);
    expect(await fila(ot)).toMatchObject({ reclamado: false });
    const r = await post(`/api/tablero/facturas/${ot}/reclamar`, DATOS, { token });
    expect(r.status).toBe(200);
    expect(await fila(ot)).toMatchObject({ reclamable: true, reclamado: true });
    // la fecha de reclamo quedó cargada y se ve en el panel de garantías (también para PDI)
    const panel = (await get(`/api/ordenes/garantias/reclamos?busqueda=${ot}`, { token })).data;
    expect(panel.data.find(g => g.ot === ot)).toMatchObject({ numero_sap: 'SAP-4500123', numero_proforma: null, monto_solicitado: 180000 });
    // la factura de la marca se carga después, en el reclamo
    const g = await put(`/api/ordenes/garantias/reclamos/${ot}`, { factura_marca: 'A-0001-00001234', monto_pagado: 170000 }, { token });
    expect(g.status).toBe(200);
    expect(g.data.factura_marca).toBe('A-0001-00001234');
    // idempotente
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, DATOS, { token })).data.status).toMatch(/ya estaba/i);
});

test('una OT de garantía con trabajos a cargo del cliente se factura al cliente Y se reclama a la marca (la factura a la marca no desaparece)', async () => {
    const ot = `61${s}2`;
    await crearOt(ot, { es_garantia: true, monto_mano_obra: 5000, monto_repuestos: 0 });
    // no es 100 % de la marca (se factura), pero igual lleva reclamo
    expect(await fila(ot)).toMatchObject({ reclamable: false });
    const v = async () => (await get('/api/tablero/facturas?ot=' + ot, { token })).data.find(f => f.ot === ot);
    expect(await v()).toMatchObject({ reclamable: false, lleva_reclamo: true, falta_factura_marca: true });
    // se le factura su parte al cliente: el reclamo y la factura a la marca siguen pendientes
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-0001-${s}2`, monto_neto: 5000 }, { token })).status).toBe(200);
    expect(await v()).toMatchObject({ facturada: true, lleva_reclamo: true, reclamo_hecho: false, falta_factura_marca: true });
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, DATOS, { token })).status).toBe(200);
    expect(await v()).toMatchObject({ reclamo_hecho: true, falta_factura_marca: true });
    expect((await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'marca', numero: 'M-9', monto_neto: 4000 }, { token })).status).toBe(200);
    expect(await v()).toMatchObject({ falta_factura_marca: false, facturada: true });
});

test('sin factura a la marca solo vale si rechazaron el claim, y tiene que haber causa', async () => {
    const ot = `61${s}5`;
    await crearOt(ot, { es_garantia: true, monto_mano_obra: 3000 });
    const v = async () => (await get('/api/tablero/facturas?ot=' + ot, { token })).data.find(f => f.ot === ot);
    // sin reclamar no se puede rechazar; sin causa tampoco
    expect((await post(`/api/tablero/facturas/${ot}/claim-rechazado`, { causa: 'No corresponde por desgaste' }, { token })).status).toBe(409);
    await post(`/api/tablero/facturas/${ot}/reclamar`, DATOS, { token });
    expect((await post(`/api/tablero/facturas/${ot}/claim-rechazado`, {}, { token })).status).toBe(400);
    expect((await post(`/api/tablero/facturas/${ot}/claim-rechazado`, { causa: 'no' }, { token })).status).toBe(400);
    expect(await v()).toMatchObject({ falta_factura_marca: true, claim_rechazado: false });
    expect((await post(`/api/tablero/facturas/${ot}/claim-rechazado`, { causa: 'La marca rechazó: falla por mal uso' }, { token })).status).toBe(200);
    expect(await v()).toMatchObject({ falta_factura_marca: false, claim_rechazado: true, rechazo_causa: 'La marca rechazó: falla por mal uso' });
    // si después la marca factura, el rechazo se limpia; y con factura ya no se puede rechazar
    expect((await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'marca', numero: 'M-77', monto_neto: 1000 }, { token })).status).toBe(200);
    expect(await v()).toMatchObject({ claim_rechazado: false, falta_factura_marca: false });
    expect((await post(`/api/tablero/facturas/${ot}/claim-rechazado`, { causa: 'Otra causa cualquiera' }, { token })).status).toBe(409);
});

test('una OT común (servicio) no es reclamable', async () => {
    const ot = `61${s}3`;
    await crearOt(ot);
    expect((await fila(ot)).reclamable).toBe(false);
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, DATOS, { token })).status).toBe(409);
});

test('las reclamables se entregan sin factura ni reclamo previo; el reclamo se marca después, ya entregada', async () => {
    const ot = `61${s}4`;
    await crearOt(ot, { es_garantia: true });
    const antes = (await get('/api/tablero/facturas?ot=' + ot, { token })).data.find(f => f.ot === ot);
    expect(antes).toMatchObject({ reclamable: true, reclamado: false, alerta: false, etapa: 'listo' });
    expect((await post(`/api/tablero/facturas/${ot}/entregar`, {}, { token })).status).toBe(200);
    // entregada: sigue pendiente de reclamar (la marca paga hasta 30 días después)
    const ent = (await get('/api/tablero/facturas?ot=' + ot, { token })).data.find(f => f.ot === ot);
    expect(ent).toMatchObject({ reclamable: true, reclamado: false });
    expect((await post(`/api/tablero/facturas/${ot}/reclamar`, DATOS, { token })).status).toBe(200);
    const desp = (await get('/api/tablero/facturas?ot=' + ot, { token })).data.find(f => f.ot === ot);
    expect(desp).toMatchObject({ reclamado: true });
});
