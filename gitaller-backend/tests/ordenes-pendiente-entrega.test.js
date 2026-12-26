'use strict';
// Flujo: controlada → (factura) → entregada. Hasta entregarse, la OT sigue en la pantalla del taller; recién entregada pasa a Finalizadas.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
const OT = `5${s}9`;
let token;

const lista = async (estado) => (await get(`/api/ordenes?estado=${estado}&busqueda=${OT}&limit=50`, { token })).data;
const enLista = async (estado) => ((await lista(estado)).data || (await lista(estado)).ordenes || []).filter(o => o.ot === OT);

beforeAll(async () => {
    token = await loginAdmin();
    const r = await post('/api/ordenes', { ot: OT, cliente: 'cliente pe ' + s, patente: 'PE' + s, unidad: 'DAILY', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token });
    expect(r.status).toBe(200);
});

test('controlada y sin entregar sigue en el taller; entregada pasa a Finalizadas; el cliente con C/C queda para facturar', async () => {
    expect((await enLista('activas')).length).toBe(1);
    expect((await enLista('finalizadas')).length).toBe(0);

    expect((await post(`/api/ordenes/${OT}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
    const pendiente = await enLista('activas');
    expect(pendiente.length).toBe(1);
    expect(pendiente[0]).toMatchObject({ controlada: 1, cuenta_corriente: 0 });
    expect(pendiente[0].entregada_en).toBeNull();
    expect((await enLista('finalizadas')).length).toBe(0);

    const cid = (await get(`/api/tablero/facturas/${OT}`, { token })).data.cliente_id;
    expect((await put(`/api/tablero/clientes/${cid}/cuenta-corriente`, { cuenta_corriente: true }, { token })).status).toBe(200);
    expect((await post(`/api/tablero/facturas/${OT}/entregar`, {}, { token })).status).toBe(200);

    expect((await enLista('activas')).length).toBe(0);
    const fin = await enLista('finalizadas');
    expect(fin.length).toBe(1);
    expect(fin[0].entregada_en).toBeTruthy();
    expect(fin[0].factura_nro).toBeNull();
});
