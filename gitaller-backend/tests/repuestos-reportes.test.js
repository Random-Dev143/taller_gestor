'use strict';
// Repuestos · reportes (reposición, valorización, rotación, sin movimiento) y devoluciones a proveedor.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin, n = 0;
const ajustes = (b) => put('/api/configuracion/modulos', b, { token: admin });
const pieza = async (extra = {}) => {
    const r = await post('/api/repuestos/piezas', { np: `RP-${s}-${++n}`, descripcion: 'Pieza de reporte', margen_ganancia: 50, costo_actual: 100, categoria: `CAT${s}`, ...extra }, { token: admin });
    expect(r.status).toBe(200);
    return r.data;
};
const ingreso = (id, cantidad, costo) => post(`/api/repuestos/piezas/${id}/ingreso`, { tipo: 'Ingreso_Compra', cantidad, costo_unitario: costo }, { token: admin });
const stockDe = async (id) => (await get(`/api/repuestos/piezas/${id}`, { token: admin })).data.stock_actual;
// Una salida a OT real: se pide y se entrega.
async function sacar(p, cantidad) {
    const ot = `8${s}${++n}`;
    expect((await post('/api/ordenes', { ot, cliente: `CLI RPT ${s}`, patente: `Q${ot}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipos_servicio: ['reparacion_cliente'] }, { token: admin })).status).toBe(200);
    const c = await post(`/api/repuestos/ot/${ot}/solicitar`, { catalogo_id: p.id, cantidad }, { token: admin });
    expect(c.status).toBe(200);
    const cargo = c.data.id ?? c.data.cargo?.id;
    const ok = await post(`/api/repuestos/cargos/${cargo}/confirmar`, {}, { token: admin });
    expect(ok.status).toBe(200);
}

beforeAll(async () => { admin = await loginAdmin(); await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: true }); });
afterAll(async () => { await ajustes({ repuestos_modo: 'apagado', repuestos_control_stock: false }); });

describe('reportes', () => {
    test('valorización: unidades × costo de cada lote, por categoría', async () => {
        const p = await pieza({ precio_venta_actual: 300, margen_ganancia: undefined });
        await ingreso(p.id, 2, 100); await ingreso(p.id, 3, 200);
        const r = (await get('/api/repuestos/reportes/valorizacion', { token: admin })).data;
        const f = r.piezas.find(x => x.id === p.id);
        expect(f).toMatchObject({ unidades: 5, valor_costo: 800, costo_promedio: 160 });
        const cat = r.categorias.find(c => c.categoria === `CAT${s}`);
        expect(cat.valor_costo).toBeGreaterThanOrEqual(800);
        expect(r.totales.valor_costo).toBeGreaterThanOrEqual(800);
    });

    test('reposición: lo que está bajo el mínimo o no cubre los días pedidos; con sugerido y costo estimado', async () => {
        const bajo = await pieza({ stock_minimo: 10 });
        await ingreso(bajo.id, 4, 50);
        const ok = await pieza({ stock_minimo: 2 });
        await ingreso(ok.id, 8, 50);
        const consume = await pieza();
        await ingreso(consume.id, 10, 20);
        await sacar(consume, 9);
        const r = (await get('/api/repuestos/reportes/reposicion?dias=30&cobertura=30', { token: admin })).data;
        expect(r.piezas.find(x => x.id === ok.id)).toBeUndefined();
        expect(r.piezas.find(x => x.id === bajo.id)).toMatchObject({ motivo: 'Stock mínimo', sugerido: 6, costo_estimado: 300 });
        // 9 en 30 días ≈ 0,3/día → 30 días de cobertura = 9; hay 1 → sugerir 8
        expect(r.piezas.find(x => x.id === consume.id)).toMatchObject({ consumo: 9, motivo: 'Cobertura', sugerido: 8 });
        expect(r.total_estimado).toBeGreaterThanOrEqual(300 + 160);
    });

    test('rotación con clasificación ABC y sin movimiento', async () => {
        const mueve = await pieza(); await ingreso(mueve.id, 10, 100); await sacar(mueve, 5);
        const quieta = await pieza(); await ingreso(quieta.id, 3, 1000);
        const rot = (await get('/api/repuestos/reportes/rotacion?dias=365', { token: admin })).data;
        const f = rot.piezas.find(x => x.id === mueve.id);
        expect(f).toMatchObject({ consumo: 5, valor_consumido: 500, stock_actual: 5, rotaciones: 1 });
        expect(['A', 'B', 'C']).toContain(f.clase);
        expect(rot.piezas.find(x => x.id === quieta.id)).toBeUndefined();
        // Recién ingresada: todavía no cuenta como parada (se mide desde el último movimiento)
        const parada = (await get('/api/repuestos/reportes/sin-movimiento?dias=180', { token: admin })).data;
        expect(parada.piezas.find(x => x.id === quieta.id)).toBeUndefined();
        // Con una ventana de 1 día no entra nada reciente; con 0 (inválido) se usa el valor por defecto
        expect((await get('/api/repuestos/reportes/sin-movimiento?dias=abc', { token: admin })).data.dias).toBe(180);
    });

    test('los reportes exigen gestionar stock (los costos son sensibles)', async () => {
        const sinToken = await get('/api/repuestos/reportes/valorizacion');
        expect([401, 403]).toContain(sinToken.status);
    });
});

describe('devoluciones a proveedor', () => {
    test('baja el stock FIFO, calcula el costo y queda en el kardex', async () => {
        const p = await pieza(); await ingreso(p.id, 2, 100); await ingreso(p.id, 4, 300);
        const r = await post('/api/repuestos/devoluciones', { proveedor_nombre: `Prov Dev ${s}`, comprobante: 'R-0001-55', motivo: 'Vino equivocada', items: [{ catalogo_id: p.id, cantidad: 3 }] }, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ proveedor_nombre: `Prov Dev ${s}`, total_costo: 500, creado_por: expect.any(String) });
        expect(r.data.items[0]).toMatchObject({ cantidad: 3, costo_total: 500 });
        expect(await stockDe(p.id)).toBe(3);
        const k = (await get(`/api/repuestos/piezas/${p.id}/kardex`, { token: admin })).data;
        expect(k.find(m => m.tipo_movimiento === 'Ajuste_Negativo' && /Devolución #\d+/.test(m.referencia))).toBeTruthy();
        const lista = (await get(`/api/repuestos/devoluciones?q=Dev ${s}`, { token: admin })).data;
        expect(lista).toHaveLength(1);
        expect((await get(`/api/repuestos/devoluciones/${r.data.id}`, { token: admin })).data.items).toHaveLength(1);
    });

    test('valida proveedor, motivo, ítems, repetidos y stock disponible (todo o nada)', async () => {
        const a = await pieza(); await ingreso(a.id, 5, 10);
        const b = await pieza(); await ingreso(b.id, 1, 10);
        const base = { proveedor_nombre: 'X', motivo: 'm', items: [{ catalogo_id: a.id, cantidad: 1 }] };
        expect((await post('/api/repuestos/devoluciones', { ...base, proveedor_nombre: '' }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/devoluciones', { ...base, motivo: ' ' }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/devoluciones', { ...base, items: [] }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/devoluciones', { ...base, items: [{ catalogo_id: a.id, cantidad: 1 }, { catalogo_id: a.id, cantidad: 1 }] }, { token: admin })).status).toBe(400);
        // La segunda pieza no alcanza: la primera NO se descuenta
        expect((await post('/api/repuestos/devoluciones', { ...base, items: [{ catalogo_id: a.id, cantidad: 2 }, { catalogo_id: b.id, cantidad: 5 }] }, { token: admin })).status).toBe(409);
        expect(await stockDe(a.id)).toBe(5);
        expect((await get('/api/repuestos/devoluciones/99999999', { token: admin })).status).toBe(404);
    });

    test('con el control de stock apagado no se puede devolver', async () => {
        const p = await pieza(); await ingreso(p.id, 2, 10);
        await ajustes({ repuestos_control_stock: false });
        expect((await post('/api/repuestos/devoluciones', { proveedor_nombre: 'X', motivo: 'm', items: [{ catalogo_id: p.id, cantidad: 1 }] }, { token: admin })).status).toBe(409);
        await ajustes({ repuestos_control_stock: true });
    });
});
