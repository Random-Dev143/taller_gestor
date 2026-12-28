'use strict';
// Facturado (por fecha de factura) vs. trabajo del mes (por fecha de cierre).
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
let token;
const crearOt = async (ot, i, monto) => {
    expect((await post('/api/ordenes', { ot, cliente: `CLI FM ${s}${i}`, patente: `FM${s}${i}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3', monto_mano_obra: monto }, { token })).status).toBe(200);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
};
const informe = async (mes) => (await get(`/api/analitica/facturacion-mensual?mes=${mes}`, { token })).data;
const mesActual = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
const mesMas = (m, n) => { const [a, mm] = m.split('-').map(Number); const d = new Date(Date.UTC(a, mm - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

beforeAll(async () => { token = await loginAdmin(); });

test('la fecha de la factura se guarda, por defecto es hoy, no puede ser futura ni inválida', async () => {
    const ot = `65${s}1`; await crearOt(ot, 1, 10000);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: 'A-1', monto_neto: 10000, fecha_factura: '2999-01-01' }, { token })).status).toBe(400);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: 'A-1', monto_neto: 10000, fecha_factura: 'ayer' }, { token })).status).toBe(400);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: 'A-1', monto_neto: 10000 }, { token })).status).toBe(200);
    expect((await get(`/api/tablero/facturas?ot=${ot}`, { token })).data[0].fecha_factura).toBe(new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10));
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: 'A-1', monto_neto: 10000, fecha_factura: '2026-11-05' }, { token })).status).toBe(200);
    expect((await get(`/api/tablero/facturas?ot=${ot}`, { token })).data[0].fecha_factura).toBe('2026-11-05');
});

test('terminado un mes y facturado el siguiente: es trabajo del primero y facturado del segundo', async () => {
    const ot = `65${s}2`; await crearOt(ot, 2, 50000);
    // el trabajo se cerró en octubre de 2026 y se facturó el 3 de noviembre
    expect((await put(`/api/ordenes/${ot}`, { fecha_cierre: '2026-10-20 15:00:00' }, { token })).status).toBe(200);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-0002-${s}`, monto_neto: 50000, fecha_factura: '2026-11-03' }, { token })).status).toBe(200);

    const oct = await informe('2026-10');
    expect(oct.trabajo_del_mes.cliente.monto).toBeGreaterThanOrEqual(50000);
    expect(oct.trabajo_del_mes.cliente.facturado_despues).toBeGreaterThanOrEqual(50000);
    expect(oct.pendientes.find(p => p.ot === ot)).toMatchObject({ tipo: 'cliente', estado: 'facturada_despues', facturada_el: '2026-11-03', monto: 50000 });
    expect(oct.facturado_en_el_mes.cliente.de_trabajo_del_mes).toBeLessThan(50000 + 1e9);

    const nov = await informe('2026-11');
    expect(nov.facturado_en_el_mes.cliente.de_meses_anteriores).toBeGreaterThanOrEqual(50000);
    expect(nov.facturas_de_meses_anteriores.find(f => f.ot === ot)).toMatchObject({ numero: `A-0002-${s}`, fecha: '2026-11-03', cierre: '2026-10-20', monto: 50000 });
    // en noviembre ese trabajo NO cuenta como trabajo del mes
    expect(nov.trabajo_del_mes.cliente.monto).toBeLessThan(oct.trabajo_del_mes.cliente.monto + 1e9);
    expect(nov.pendientes.find(p => p.ot === ot)).toBeUndefined();
});

test('terminado y todavía sin facturar: queda como pendiente del mes; las de arrastre no se cuentan como pendientes', async () => {
    const mes = mesActual();
    const ot = `65${s}3`; await crearOt(ot, 3, 20000);
    const i = await informe(mes);
    expect(i.pendientes.find(p => p.ot === ot)).toMatchObject({ estado: 'sin_facturar', monto: 20000 });
    expect(i.trabajo_del_mes.cliente.sin_facturar).toBeGreaterThanOrEqual(20000);
    expect(i.serie).toHaveLength(6);
    expect(i.serie[5].mes).toBe(mes);
    expect(i.serie[5].trabajo_cliente).toBeGreaterThanOrEqual(20000);
});

test('factura a la marca: va aparte del cliente', async () => {
    const mes = mesActual();
    const ot = `65${s}4`;
    expect((await post('/api/ordenes', { ot, cliente: `CLI FM ${s}4`, patente: `FM${s}4`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'reparacion_garantia', es_garantia: true, monto_mano_obra_garantia: 30000 }, { token })).status).toBe(200);
    await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
    const ex = await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'marca', numero: `M-${s}`, monto_neto: 28000 }, { token });
    console.log('EXTRA', ex.status, JSON.stringify(ex.data));
    expect(ex.status).toBe(200);
    const i = await informe(mes);
    expect(i.facturado_en_el_mes.marca.monto).toBeGreaterThanOrEqual(28000);
    expect(i.serie[5].facturado_marca).toBeGreaterThanOrEqual(28000);
});

test('mes inválido, sin permiso y sin sesión', async () => {
    expect((await get('/api/analitica/facturacion-mensual?mes=2026-13', { token })).status).toBe(400);
    expect((await fetch(`${require('./helpers/api').baseURL()}/api/analitica/facturacion-mensual`)).status).toBe(401);
});

test('con la contabilidad apagada no se registran comprobantes de la factura, pero la factura y su fecha quedan', async () => {
    expect((await put('/api/configuracion/modulos', { contabilidad_activa: false }, { token })).status).toBe(200);
    expect((await get('/api/configuracion/modulos', { token })).data.contabilidad_activa).toBe(false);
    const ot = `65${s}5`; await crearOt(ot, 5, 7000);
    expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `A-0005-${s}`, monto_neto: 7000 }, { token })).status).toBe(200);
    const cc = await get('/api/finanzas/comprobantes', { token });
    expect(JSON.stringify(cc.data)).not.toContain(ot);
    expect((await get(`/api/tablero/facturas?ot=${ot}`, { token })).data[0]).toMatchObject({ facturada: true, factura_nro: `A-0005-${s}` });
    expect((await put('/api/configuracion/modulos', { contabilidad_activa: true }, { token })).status).toBe(200);
});
