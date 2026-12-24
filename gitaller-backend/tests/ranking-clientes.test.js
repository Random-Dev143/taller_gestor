'use strict';
const { get, post, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let tk;
const A = () => ({ token: tk });
const hoy = () => new Date().toISOString().slice(0, 10);

beforeAll(async () => { tk = await loginAdmin(); });

test('el ranking completo trae a todos los clientes que ingresaron, con visitas, y no se corta en 10', async () => {
    const nombres = [];
    for (let i = 0; i < 12; i++) {
        const nombre = `CLI RANK ${s} ${String(i).padStart(2, '0')}`;
        nombres.push(nombre);
        const visitas = i === 0 ? 2 : 1;
        for (let v = 0; v < visitas; v++) {
            const o = await post('/api/ordenes', { ot: `6${s}${i}${v}`, cliente: nombre, patente: `RK${s}${i}`, unidad: 'Daily', asesor_legajo: 'ADMIN' }, A());
            expect(o.status).toBe(200);
        }
    }
    const r = await get(`/api/informes/mensual/clientes?desde=${hoy()}&hasta=${hoy()}`, A());
    expect(r.status).toBe(200);
    const mios = r.data.clientes.filter((c) => c.cliente.startsWith(`CLI RANK ${s}`));
    expect(mios).toHaveLength(12);
    expect(mios.find((c) => c.cliente.endsWith('00')).visitas).toBe(2);
    expect(mios.find((c) => c.cliente.endsWith('05')).visitas).toBe(1);
    expect(mios[0]).toEqual(expect.objectContaining({ unidades: 1, ots_finalizadas: 0, facturacion_total: 0, ticket_promedio: 0 }));
    expect(r.data.total_clientes).toBeGreaterThanOrEqual(12);
    expect(r.data.visitas).toBeGreaterThanOrEqual(13);
});

test('un período sin movimiento devuelve lista vacía y las fechas se validan', async () => {
    const vacio = await get('/api/informes/mensual/clientes?desde=2001-01-01&hasta=2001-01-31', A());
    expect(vacio.status).toBe(200);
    expect(vacio.data.clientes).toEqual([]);
    expect((await get('/api/informes/mensual/clientes?desde=2026-02-01&hasta=2026-01-01', A())).status).toBe(400);
});
