'use strict';
// Facturación: importes de mano de obra y repuestos, y cargos directos como compras con lista de ítems (sin IVA).
const { get, post, put, del, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let token;
const fila = async (ot) => (await get(`/api/tablero/facturas?q=${ot}`, { token })).data.find(f => f.ot === ot);
const compra = (extra = {}) => ({
    categoria: 'repuesto_directo', proveedor_nombre: 'Repuestos del Sur SRL', proveedor_cuit: '30-12345678-9', lugar_compra: 'Mostrador San Luis', comprobante: 'A-0001-123',
    descripcion: 'Compresor y filtro', items: [{ cantidad: 1, detalle: 'Compresor', costo_unitario: 500, venta_unitario: 700 }, { cantidad: 2, detalle: 'Filtro', costo_unitario: 50, venta_unitario: 80 }], ...extra
});
beforeAll(async () => { token = await loginAdmin(); });

test('se cargan importes y compras desde Facturación y el total se reparte en tres', async () => {
    const ot = `7${s}1`;
    expect((await post('/api/ordenes', { ot, cliente: `CLI COMP ${s}`, patente: `C${ot}`, unidad: 'Daily', asesor_legajo: 'ADMIN' }, { token })).status).toBe(200);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);

    expect((await put(`/api/tablero/facturas/${ot}/importes`, { mano_obra: 1000, repuestos: 400 }, { token })).status).toBe(200);
    expect((await put(`/api/tablero/facturas/${ot}/importes`, { mano_obra: -1, repuestos: 400 }, { token })).status).toBe(400);
    expect(await fila(ot)).toMatchObject({ monto_mano_obra: 1000, monto_repuestos: 400, monto_cargos_directos: 0, monto_total: 1400 });

    const c = await post(`/api/tablero/facturas/${ot}/compras`, compra(), { token });
    expect(c.status).toBe(200);
    // venta = 700 + 2×80 = 860; costo = 500 + 2×50 = 600. Repuestos y mano de obra no cambian.
    expect(await fila(ot)).toMatchObject({ monto_mano_obra: 1000, monto_repuestos: 400, monto_cargos_directos: 860, monto_total: 2260 });
    const d = (await get(`/api/tablero/facturas/${ot}/detalle`, { token })).data;
    expect(d.compras).toHaveLength(1);
    expect(d.compras[0]).toMatchObject({ proveedor_nombre: 'Repuestos del Sur SRL', proveedor_cuit: '30-12345678-9', costo_total: 600, venta_total: 860, categoria_nombre: 'Repuesto directo' });
    expect(d.importes).toMatchObject({ cargos_directos: 860, costo_cargos_directos: 600, margen_cargos_directos: 260 });

    // Volver a guardar mano de obra/repuestos no pisa los cargos directos.
    expect((await put(`/api/tablero/facturas/${ot}/importes`, { mano_obra: 1200, repuestos: 450 }, { token })).status).toBe(200);
    expect(await fila(ot)).toMatchObject({ monto_mano_obra: 1200, monto_repuestos: 450, monto_cargos_directos: 860, monto_total: 2510 });

    // Editar la compra (sin comprobante) y quitarla.
    expect((await put(`/api/tablero/compras/${c.data.id}`, compra({ comprobante: '', items: [{ cantidad: 1, detalle: 'Compresor', costo_unitario: 500, venta_unitario: 600 }] }), { token })).status).toBe(200);
    expect((await get(`/api/tablero/facturas/${ot}/detalle`, { token })).data.compras[0].comprobante).toBeNull();
    expect((await fila(ot)).monto_cargos_directos).toBe(600);
    expect((await del(`/api/tablero/compras/${c.data.id}`, { token })).status).toBe(400);                              // pide motivo
    expect((await del(`/api/tablero/compras/${c.data.id}`, { token, body: { motivo: 'Cargada por error' } })).status).toBe(200);
    expect(await fila(ot)).toMatchObject({ monto_cargos_directos: 0, monto_repuestos: 450, monto_total: 1650 });
});

test('validaciones de la compra y bloqueo cuando la OT ya está facturada', async () => {
    const ot = `7${s}2`;
    await post('/api/ordenes', { ot, cliente: `CLI COMP ${s}`, patente: `C${ot}`, unidad: 'Daily', asesor_legajo: 'ADMIN' }, { token });
    await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
    const url = `/api/tablero/facturas/${ot}/compras`;
    expect((await post(url, compra({ categoria: 'x' }), { token })).status).toBe(400);
    expect((await post(url, compra({ proveedor_nombre: '' }), { token })).status).toBe(400);
    expect((await post(url, compra({ proveedor_cuit: '123' }), { token })).status).toBe(400);
    expect((await post(url, compra({ items: [] }), { token })).status).toBe(400);
    expect((await post(url, compra({ items: [{ cantidad: 0, detalle: 'x', costo_unitario: 1, venta_unitario: 1 }] }), { token })).status).toBe(400);
    expect((await post(url, compra({ categoria: 'otros', descripcion: '' }), { token })).status).toBe(400);            // "Otros" exige descripción
    expect((await post(url, compra({ categoria: 'otros', descripcion: 'Flete especial', comprobante: undefined, proveedor_cuit: '' }), { token })).status).toBe(200);
    expect((await post(url, compra({ categoria: 'trabajo_terceros', lugar_compra: '' }), { token })).status).toBe(200);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-8-${s}` }, { token })).status).toBe(200);
    expect((await post(url, compra(), { token })).status).toBe(409);                                                    // ya facturada
    expect((await put(`/api/tablero/facturas/${ot}/importes`, { mano_obra: 1, repuestos: 1 }, { token })).status).toBe(409);
    const p = (await get('/api/tablero/compras/proveedores?q=del sur', { token })).data;
    expect(p.some(x => x.proveedor_nombre === 'Repuestos del Sur SRL' && x.proveedor_cuit === '30-12345678-9')).toBe(true);
});

test('la garantía se carga como garantía y va a un claim que agrupa varias OT', async () => {
    const ots = [`6${s}1`, `6${s}2`], normal = `6${s}3`;
    for (const ot of ots) {
        expect((await post('/api/ordenes', { ot, cliente: `CLI GAR ${s}`, patente: `G${ot}`, unidad: 'Daily', asesor_legajo: 'ADMIN', es_garantia: true }, { token })).status).toBe(200);
        await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
    }
    await post('/api/ordenes', { ot: normal, cliente: `CLI GAR ${s}`, patente: `G${normal}`, unidad: 'Daily', asesor_legajo: 'ADMIN' }, { token });

    // Los importes de garantía salen del claim: sin número de claim no se cargan, y no queda nada guardado a medias.
    const nro = `CL-${s}`;
    const sinClaim = await put(`/api/tablero/facturas/${ots[0]}/importes`, { mano_obra: 100, repuestos: 50, garantia: { mano_obra: 1000, repuestos: 400 } }, { token });
    expect(sinClaim.status).toBe(409);
    expect((await get(`/api/tablero/facturas/${ots[0]}/detalle`, { token })).data.importes).toMatchObject({ mano_obra: 0, repuestos: 0 });
    expect((await post(`/api/tablero/facturas/${ots[0]}/compras`, { es_garantia: true, categoria: 'repuesto_directo', proveedor_nombre: 'X SA', items: [{ cantidad: 1, detalle: 'Pieza', costo_unitario: 10, venta_unitario: 20 }] }, { token })).status).toBe(409);
    expect((await put(`/api/tablero/facturas/${ots[0]}/claim`, { numero: nro }, { token })).status).toBe(200);

    // Cliente y garantía se guardan por separado; la compra de garantía va al monto de garantía.
    expect((await put(`/api/tablero/facturas/${ots[0]}/importes`, { mano_obra: 100, repuestos: 50, garantia: { mano_obra: 1000, repuestos: 400 } }, { token })).status).toBe(200);
    const c = await post(`/api/tablero/facturas/${ots[0]}/compras`, compra({ es_garantia: true }), { token });       // venta 860, costo 600
    expect(c.status).toBe(200);
    const d = (await get(`/api/tablero/facturas/${ots[0]}/detalle`, { token })).data;
    expect(d.es_garantia).toBe(true);
    expect(d.importes).toMatchObject({ mano_obra: 100, repuestos: 50, cargos_directos: 0, total: 150 });
    expect(d.importes.garantia).toMatchObject({ mano_obra: 1000, repuestos: 400, cargos_directos: 860, total: 2260, costo_cargos_directos: 600, margen_cargos_directos: 260 });
    expect(d.compras[0].es_garantia).toBe(1);
    // Una OT que no es de garantía no admite compras ni importes de garantía.
    expect((await post(`/api/tablero/facturas/${normal}/compras`, compra({ es_garantia: true }), { token })).status).toBe(400);
    expect((await put(`/api/tablero/facturas/${normal}/importes`, { mano_obra: 1, repuestos: 1, garantia: { mano_obra: 1, repuestos: 1 } }, { token })).status).toBe(400);
    // Volver a guardar importes no pisa la compra de garantía.
    expect((await put(`/api/tablero/facturas/${ots[0]}/importes`, { mano_obra: 100, repuestos: 50, garantia: { mano_obra: 1100, repuestos: 400 } }, { token })).data.garantia).toMatchObject({ mano_obra: 1100, repuestos: 400, cargos_directos: 860 });

    // Claim: se crea con el número y se le suman más OT.
    expect((await put(`/api/tablero/facturas/${ots[0]}/claim`, { numero: nro }, { token })).data.claim.numero).toBe(nro);
    const r = await put(`/api/tablero/facturas/${ots[1]}/claim`, { numero: nro.toLowerCase() }, { token });             // mismo claim aunque cambie la capitalización
    await put(`/api/tablero/facturas/${ots[1]}/importes`, { mano_obra: 0, repuestos: 0, garantia: { mano_obra: 500, repuestos: 0 } }, { token });
    expect(r.data.claim.ordenes.map(o => o.ot).sort()).toEqual(ots);
    expect((await get(`/api/tablero/claims?q=${nro}`, { token })).data[0].total).toBe(2360 + 500);
    expect((await put(`/api/tablero/facturas/${normal}/claim`, { numero: nro }, { token })).status).toBe(400);           // solo garantías
    const lista = (await get(`/api/tablero/claims?q=${nro}`, { token })).data;
    expect(lista).toHaveLength(1);
    expect(lista[0].ordenes).toHaveLength(2);
    const fila = (await get(`/api/tablero/facturas?q=${ots[0]}`, { token })).data.find(f => f.ot === ots[0]);
    expect(fila).toMatchObject({ es_garantia: true, claim_numero: nro, monto_total: 150, monto_garantia: 2360 });
    // Sacar una OT del claim: no se puede mientras tenga importes de garantía.
    expect((await put(`/api/tablero/facturas/${ots[1]}/claim`, { numero: '' }, { token })).status).toBe(409);
    await put(`/api/tablero/facturas/${ots[1]}/importes`, { mano_obra: 0, repuestos: 0, garantia: { mano_obra: 0, repuestos: 0 } }, { token });
    expect((await put(`/api/tablero/facturas/${ots[1]}/claim`, { numero: '' }, { token })).data.claim).toBeNull();
    expect((await get(`/api/tablero/claims?q=${nro}`, { token })).data[0].ordenes).toHaveLength(1);
});
