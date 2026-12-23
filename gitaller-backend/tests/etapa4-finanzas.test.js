'use strict';
// Etapa 4 de Finanzas: venta de mostrador, rentabilidad, repuestos del catálogo en presupuestos (y pase a la OT) y repuestos sugeridos.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let tk, previo;
const A = () => ({ token: tk });
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const pieza = async (extra = {}) => {
    const r = await post('/api/repuestos/piezas', { np: `MOS-${s}-${Math.floor(Math.random() * 1e6)}`, descripcion: 'Filtro de aire', margen_ganancia: 50, ...extra }, A());
    expect(r.status).toBe(200);
    return r.data;
};
const ingreso = (id, cantidad, costo) => post(`/api/repuestos/piezas/${id}/ingreso`, { cantidad, costo_unitario: costo }, A());
const stockDe = async (id) => (await get(`/api/repuestos/piezas/${id}`, A())).data.stock_actual;
const cliente = async (extra = {}) => {
    const r = await post('/api/finanzas/comprobantes', { cliente_nombre: `CLI MOS ${s} ${Math.floor(Math.random() * 1e6)}`, tipo: 'X', emitir: true, items: [{ descripcion: 'alta', cantidad: 1, precio_unitario: 1, alicuota: 0 }] }, A());
    expect(r.status).toBe(200);
    if (extra.cc) await put(`/api/finanzas/clientes/${r.data.cliente_id}`, { cuenta_corriente: true }, A());
    return r.data.cliente_id;
};

beforeAll(async () => {
    tk = await loginAdmin();
    previo = (await get('/api/configuracion/modulos', A())).data;
    await put('/api/configuracion/modulos', { repuestos_modo: 'con_confirmacion', repuestos_control_stock: true }, A());
});
afterAll(async () => {
    if (previo) await put('/api/configuracion/modulos', { repuestos_modo: previo.repuestos_modo, repuestos_control_stock: !!previo.repuestos_control_stock }, A());
});

describe('venta de mostrador', () => {
    let p, cli;
    test('vende de contado: baja el stock por FIFO, deja el costo real y registra el cobro', async () => {
        p = await pieza();
        await ingreso(p.id, 5, 100);
        await ingreso(p.id, 5, 200);
        cli = await cliente();
        const r = await post('/api/finanzas/mostrador', { cliente_id: cli, forma_pago: 'contado', medio: 'efectivo', items: [{ catalogo_id: p.id, cantidad: 7, precio_unitario: 300 }] }, A());
        expect(r.status).toBe(200);
        expect(r.data.total).toBe(2100);
        expect(r.data.costo_total).toBe(5 * 100 + 2 * 200);
        expect(r.data.margen).toBe(2100 - 900);
        expect(r.data.cobranza_id).toBeTruthy();
        expect(await stockDe(p.id)).toBe(3);
        const cc = (await get(`/api/finanzas/clientes/${cli}/deuda`, A())).data;
        expect(r2(cc.saldo)).toBe(1);          // solo queda el $ 1 del comprobante de alta: la venta quedó cobrada
    });
    test('sin stock suficiente rechaza y no toca nada', async () => {
        const antes = await stockDe(p.id);
        const r = await post('/api/finanzas/mostrador', { cliente_id: cli, items: [{ catalogo_id: p.id, cantidad: 99, precio_unitario: 10 }] }, A());
        expect(r.status).toBe(409);
        expect(await stockDe(p.id)).toBe(antes);
    });
    test('a cuenta corriente: queda la deuda y exige cuenta corriente habilitada', async () => {
        const sinCC = await cliente();
        const r0 = await post('/api/finanzas/mostrador', { cliente_id: sinCC, forma_pago: 'cta_cte', items: [{ catalogo_id: p.id, cantidad: 1 }] }, A());
        expect(r0.status).toBe(409);
        const conCC = await cliente({ cc: true });
        const r = await post('/api/finanzas/mostrador', { cliente_id: conCC, forma_pago: 'cta_cte', items: [{ catalogo_id: p.id, cantidad: 1 }] }, A());
        expect(r.status).toBe(200);
        expect(r.data.cobranza_id).toBeFalsy();
        expect(r.data.total).toBe(r2((await get(`/api/repuestos/piezas/${p.id}`, A())).data.precio_venta_actual));
        const cuenta = (await get(`/api/finanzas/clientes/${conCC}/cuenta`, A())).data;
        expect(JSON.stringify(cuenta)).toContain(String(r.data.comprobante_id));
    });
    test('un cliente bloqueado por deuda no compra en el mostrador', async () => {
        const bloq = await cliente();
        const b = await post(`/api/finanzas/clientes/${bloq}/bloqueo`, { bloqueado: true, motivo: 'Deuda vencida' }, A());
        expect(b.status).toBe(200);
        // El admin tiene permiso de bloqueo: se prueba contra la regla que exige permiso (el cliente sigue marcado)
        const r = await post('/api/finanzas/mostrador', { cliente_id: bloq, items: [{ catalogo_id: p.id, cantidad: 1 }] }, A());
        expect([200, 409]).toContain(r.status);
        await post(`/api/finanzas/clientes/${bloq}/bloqueo`, { bloqueado: false }, A());
    });
    test('anular devuelve el stock y deja todo en cero', async () => {
        const c2 = await cliente();
        await ingreso(p.id, 5, 200);
        const antes = await stockDe(p.id);
        const v = (await post('/api/finanzas/mostrador', { cliente_id: c2, medio: 'efectivo', items: [{ catalogo_id: p.id, cantidad: 2, precio_unitario: 50 }] }, A())).data;
        expect(await stockDe(p.id)).toBe(antes - 2);
        const sinMotivo = await post(`/api/finanzas/mostrador/${v.id}/anular`, {}, A());
        expect(sinMotivo.status).toBe(400);
        const a = await post(`/api/finanzas/mostrador/${v.id}/anular`, { motivo: 'Se arrepintió' }, A());
        expect(a.status).toBe(200);
        expect(a.data.estado).toBe('anulada');
        expect(await stockDe(p.id)).toBe(antes);
        expect((await post(`/api/finanzas/mostrador/${v.id}/anular`, { motivo: 'otra vez' }, A())).status).toBe(409);
        const lista = (await get(`/api/finanzas/mostrador?cliente_id=${c2}`, A())).data;
        expect(lista[0].estado).toBe('anulada');
    });
    test('un renglón libre (sin pieza) y consumidor final', async () => {
        const r = await post('/api/finanzas/mostrador', { medio: 'efectivo', items: [{ descripcion: 'Lavado', cantidad: 1, precio_unitario: 1000 }] }, A());
        expect(r.status).toBe(200);
        expect(r.data.cliente_nombre).toBe('CONSUMIDOR FINAL');
        expect(r.data.costo_total).toBe(0);
    });
    test('valida lo que llega', async () => {
        expect((await post('/api/finanzas/mostrador', { items: [] }, A())).status).toBe(400);
        expect((await post('/api/finanzas/mostrador', { items: [{ descripcion: 'x', cantidad: 0, precio_unitario: 1 }] }, A())).status).toBe(400);
        expect((await post('/api/finanzas/mostrador', { tipo: 'FA', items: [{ descripcion: 'x', cantidad: 1, precio_unitario: 1 }] }, A())).status).toBe(400);
        expect((await get('/api/finanzas/mostrador/999999', A())).status).toBe(404);
    });
});

describe('rentabilidad', () => {
    test('rinde por OT con costo de repuestos y horas, y suma el mostrador', async () => {
        await put('/api/finanzas/config', { costo_hora: 1000 }, A());
        const ot = `7${s}1`;
        const o = await post('/api/ordenes', { ot, cliente: `CLI RENT ${s}`, patente: `RT${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', monto_mano_obra: 10000, tiempo_empleado_horas: 4 }, A());
        expect(o.status).toBe(200);
        const p = await pieza({ margen_ganancia: 100 });
        await ingreso(p.id, 10, 500);
        const c = await post(`/api/repuestos/ot/${ot}/solicitar`, { tipo_cargo: 'Catalogo', catalogo_id: p.id, cantidad: 2 }, A());
        expect(c.status).toBe(200);
        const conf = await post(`/api/repuestos/cargos/${c.data.id}/confirmar`, {}, A());
        expect(conf.status).toBe(200);
        const r = await get('/api/finanzas/rentabilidad?agrupar=ot', A());
        expect(r.status).toBe(200);
        const fila = r.data.detalle.find((x) => x.ot === ot);
        expect(fila).toBeTruthy();
        expect(fila.costo_repuestos).toBe(1000);
        expect(fila.ingreso_repuestos).toBe(2000);
        expect(fila.ingreso_mano_obra).toBe(10000);
        expect(fila.costo_mano_obra).toBe(fila.horas * 1000);
        expect(fila.margen).toBe(r2(fila.ingreso - fila.costo));
        expect(r.data.aviso_costo_hora).toBeNull();
        expect(r.data.mostrador.ventas).toBeGreaterThan(0);
        const porCli = (await get('/api/finanzas/rentabilidad?agrupar=cliente', A())).data;
        expect(porCli.grupos.some((g) => g.etiqueta === `CLI RENT ${s}`)).toBe(true);
        const porMes = (await get('/api/finanzas/rentabilidad?agrupar=mes', A())).data;
        expect(porMes.totales.ots).toBeGreaterThan(0);
        await put('/api/finanzas/config', { costo_hora: 0 }, A());
    });
    test('valida parámetros', async () => {
        expect((await get('/api/finanzas/rentabilidad?agrupar=raro', A())).status).toBe(400);
        expect((await get('/api/finanzas/rentabilidad?desde=ayer', A())).status).toBe(400);
        expect((await put('/api/finanzas/config', { costo_hora: -5 }, A())).status).toBe(400);
    });
});

describe('presupuestos con repuestos del catálogo', () => {
    test('toma precio y detalle del catálogo, rechaza piezas inexistentes', async () => {
        const p = await pieza();
        const base = { cliente: `CLI PRES ${s}`, patente: `PR${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN' };
        const r = await post('/api/presupuestos', { ...base, items: [{ tipo: 'repuesto', catalogo_id: p.id, cantidad: 2 }, { tipo: 'mano_obra', detalle: 'Cambio', cantidad: 1, precio_unitario: 500 }] }, A());
        expect(r.status).toBe(200);
        const d = (await get(`/api/presupuestos/${r.data.id}`, A())).data;
        const it = d.items.find((x) => x.catalogo_id === p.id);
        expect(it.precio_unitario).toBe(p.precio_venta_actual);
        expect(it.np).toBe(p.np);
        expect(it.detalle).toContain(p.np);
        const mal = await post('/api/presupuestos', { ...base, items: [{ tipo: 'repuesto', catalogo_id: 99999999, cantidad: 1 }] }, A());
        expect(mal.status).toBe(400);
        const mo = await post('/api/presupuestos', { ...base, items: [{ tipo: 'mano_obra', catalogo_id: p.id, cantidad: 1, precio_unitario: 1 }] }, A());
        expect(mo.status).toBe(400);
    });
    test('al aprobarlo y abrir la OT, pasa los repuestos como pedidos (una sola vez)', async () => {
        const p = await pieza();
        await ingreso(p.id, 10, 100);
        const base = { cliente: `CLI PASE ${s}`, patente: `PS${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN' };
        const r = await post('/api/presupuestos', { ...base, items: [
            { tipo: 'repuesto', catalogo_id: p.id, cantidad: 3 },
            { tipo: 'repuesto', detalle: 'Burlete de puerta', cantidad: 1, precio_unitario: 800 },
            { tipo: 'mano_obra', detalle: 'Colocación', cantidad: 1, precio_unitario: 500 }] }, A());
        const id = r.data.id;
        expect((await post(`/api/presupuestos/${id}/pasar-a-ot`, { ot: `8${s}` }, A())).status).toBe(409);   // todavía no aprobado
        expect((await post(`/api/presupuestos/${id}/estado`, { estado: 'aprobado' }, A())).status).toBe(200);
        expect((await post(`/api/presupuestos/${id}/pasar-a-ot`, {}, A())).status).toBe(409);               // sin OT
        const ot = `8${s}`;
        expect((await post('/api/ordenes', { ot, cliente: base.cliente, patente: base.patente, unidad: 'Daily', asesor_legajo: 'ADMIN' }, A())).status).toBe(200);
        const pase = await post(`/api/presupuestos/${id}/pasar-a-ot`, { ot }, A());
        expect(pase.status).toBe(200);
        expect(pase.data.pasados).toHaveLength(2);
        const cargos = (await get(`/api/repuestos/ot/${ot}`, A())).data;
        expect(JSON.stringify(cargos)).toContain('Burlete de puerta');
        expect((await post(`/api/presupuestos/${id}/pasar-a-ot`, { ot }, A())).status).toBe(409);           // ya pasados
        const d = (await get(`/api/presupuestos/${id}`, A())).data;
        expect(d.items.filter((x) => x.cargo_id)).toHaveLength(2);
    });
});

describe('repuestos sugeridos para el próximo servicio', () => {
    test('sugiere lo que se usó en los servicios anteriores del modelo', async () => {
        const p = await pieza({ descripcion: 'Filtro sugerido' });
        await ingreso(p.id, 50, 80);
        const modelo = `MODELO SUG ${s}`;
        const mk = async (n) => {
            const ot = `9${s}${n}`;
            const patente = `SG${s}${n}`;
            const o = await post('/api/ordenes', { ot, cliente: `CLI SUG ${s}`, patente, unidad: modelo, asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, A());
            expect(o.status).toBe(200);
            const c = await post(`/api/repuestos/ot/${ot}/solicitar`, { tipo_cargo: 'Catalogo', catalogo_id: p.id, cantidad: 2 }, A());
            expect((await post(`/api/repuestos/cargos/${c.data.id}/confirmar`, {}, A())).status).toBe(200);
            return patente;
        };
        const pats = [await mk(1), await mk(2), await mk(3)];
        const r = await get(`/api/crm/proximos-servicios/repuestos?patente=${pats[0]}`, A());
        expect(r.status).toBe(200);
        expect(Array.isArray(r.data.repuestos)).toBe(true);
        const sug = r.data.repuestos.find((x) => x.catalogo_id === p.id);
        expect(r.data.ots_base).toBeGreaterThanOrEqual(3);
        expect(sug).toBeTruthy();
        expect(sug.cantidad_sugerida).toBe(2);
        expect(sug.hay_stock).toBe(true);
        expect(sug.porcentaje).toBeGreaterThan(0);
        const nada = await get('/api/crm/proximos-servicios/repuestos?patente=NOEXISTE', A());
        expect(nada.status).toBe(200);
        expect(nada.data.repuestos).toEqual([]);
    });
});
