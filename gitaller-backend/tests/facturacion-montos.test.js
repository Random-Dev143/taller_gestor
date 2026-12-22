'use strict';
// Facturación con monto: mano de obra / repuestos / cargos directos (compras directas y servicios de terceros), sin IVA.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let token;
beforeAll(async () => {
    token = await loginAdmin();
    await put('/api/configuracion/modulos', { repuestos_modo: 'con_confirmacion', repuestos_control_stock: false }, { token });
});

test('el monto se reparte en mano de obra, repuestos y cargos directos; el total no cambia', async () => {
    const ot = `8${s}1`;
    const c = await post('/api/ordenes', { ot, cliente: `CLI FAC ${s}`, patente: `F${ot}`, unidad: 'Daily', asesor_legajo: 'ADMIN', monto_mano_obra: 1000, monto_repuestos: 500 }, { token });
    expect(c.status).toBe(200);

    // Un cargo directo: lo que costó (compra) y lo que paga el cliente (venta), con el comprobante del proveedor.
    const p = await post(`/api/repuestos/ot/${ot}/solicitar`, { tipo_cargo: 'Compra_Directa', descripcion_cargo: 'Rectificación de tapa', cantidad: 1, costo_interno_total: 200, venta_total: 300, nro_factura_tercero: 'B-0002-777' }, { token });
    expect(p.status).toBe(200);
    expect((await post(`/api/repuestos/cargos/${p.data.id}/confirmar`, {}, { token })).status).toBe(200);

    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
    const fila = (await get(`/api/tablero/facturas?q=${ot}`, { token })).data.find(f => f.ot === ot);
    expect(fila).toMatchObject({ monto_mano_obra: 1000, monto_repuestos: 500, monto_cargos_directos: 300, monto_descuento: 0, monto_total: 1800, facturada: false });

    // Facturar guarda el reparto; después de cambiar la OT lo facturado no se mueve.
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-9-${s}` }, { token })).status).toBe(200);
    const fa = (await get(`/api/tablero/facturas?q=${ot}`, { token })).data.find(f => f.ot === ot);
    expect(fa).toMatchObject({ facturada: true, monto_mano_obra: 1000, monto_repuestos: 500, monto_cargos_directos: 300, monto_total: 1800 });

    // Si en la factura salió otro importe, se puede indicar; no acepta negativos ni texto.
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-9-${s}`, monto_neto: '-5' }, { token })).status).toBe(400);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-9-${s}`, monto_neto: 'abc' }, { token })).status).toBe(400);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-9-${s}`, monto_neto: '1750,50' }, { token })).status).toBe(200);
    expect((await get(`/api/tablero/facturas?q=${ot}`, { token })).data.find(f => f.ot === ot).monto_total).toBe(1750.5);
});

test('los informes separan los cargos directos de los repuestos sin cambiar el total', async () => {
    const ini = new Date(Date.now() - 86400e3).toISOString().slice(0, 10), fin = new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 10);
    const r = await get(`/api/informes/mensual/financiero?desde=${ini}&hasta=${fin}`, { token });
    expect(r.status).toBe(200);
    const res = r.data.resumen;
    expect(res.total_cargos_directos).toBeGreaterThanOrEqual(300);
    expect(res.costo_cargos_directos).toBeGreaterThanOrEqual(200);
    expect(Math.abs(res.total_mano_obra + res.total_repuestos + res.total_cargos_directos - res.total_facturado)).toBeLessThan(0.02 + (res.total_descuentos || 0));
    expect(r.data.facturacion_diaria.every(d => 'cargos_directos' in d)).toBe(true);
});
