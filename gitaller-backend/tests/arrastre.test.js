'use strict';
// Facturación de arrastre: OT viejas ya entregadas que se facturaron por fuera no alertan ni suman en «por facturar».
const { get, post, del: borrar, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
let token;
const crearOt = async (ot, i) => {
    expect((await post('/api/ordenes', { ot, cliente: `CLI AR ${s}${i}`, patente: `AR${s}${i}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3', monto_mano_obra: 1000 }, { token })).status).toBe(200);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
};
const hoy = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const fila = async (ot, estado = '') => (await get(`/api/tablero/facturas?${estado ? `estado=${estado}&` : ''}q=${ot}`, { token })).data.find(f => f.ot === ot);

beforeAll(async () => { token = await loginAdmin(); });

test('marcar arrastre: solo las entregadas sin factura; salen de la lista, de las alertas y de los totales; se pueden quitar', async () => {
    const entregada = `64${s}1`, enTaller = `64${s}2`, facturada = `64${s}3`;
    await crearOt(entregada, 1); await crearOt(enTaller, 2); await crearOt(facturada, 3);
    // cuenta corriente: se entrega sin factura (como pasó con las OT de antes)
    const cli = (await get(`/api/tablero/facturas?q=${entregada}`, { token })).data.find(f => f.ot === entregada).cliente_id;
    await fetch(`${require('./helpers/api').baseURL()}/api/tablero/clientes/${cli}/cuenta-corriente`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ cuenta_corriente: true }) });
    expect((await post(`/api/tablero/facturas/${entregada}/entregar`, {}, { token })).status).toBe(200);
    expect((await post(`/api/tablero/facturas/${facturada}`, { factura_nro: `A-0001-${s}3`, monto_neto: 1000 }, { token })).status).toBe(200);

    expect(await fila(entregada)).toMatchObject({ arrastre: false, facturada: false });
    const antes = (await get('/api/tablero/facturas/resumen', { token })).data.por_facturar;

    // la fecha de corte no puede ser futura ni inválida
    expect((await get('/api/tablero/arrastre?hasta=2999-01-01', { token })).status).toBe(400);
    expect((await post('/api/tablero/arrastre', { hasta: 'ayer' }, { token })).status).toBe(400);

    const v = await get(`/api/tablero/arrastre?hasta=${hoy()}`, { token });
    expect(v.status).toBe(200);
    expect(v.data.ejemplos.map(e => e.ot)).toContain(entregada);
    expect(v.data.ejemplos.map(e => e.ot)).not.toContain(enTaller);     // no entregada: sigue su flujo
    expect(v.data.ejemplos.map(e => e.ot)).not.toContain(facturada);    // ya tiene factura

    const m = await post('/api/tablero/arrastre', { hasta: hoy() }, { token });
    expect(m.status).toBe(200);
    expect(m.data.marcadas).toBeGreaterThanOrEqual(1);

    // ya no figura en la lista normal, ni en «pendientes»; sí en el filtro «arrastre» y al abrirla directo
    expect((await get('/api/tablero/facturas', { token })).data.find(f => f.ot === entregada)).toBeUndefined();
    expect(await fila(entregada, 'arrastre')).toMatchObject({ arrastre: true, alerta: false });
    expect(await fila(enTaller)).toBeDefined();
    expect((await get(`/api/tablero/facturas?ot=${entregada}`, { token })).data[0]).toMatchObject({ arrastre: true });
    const despues = (await get('/api/tablero/facturas/resumen', { token })).data.por_facturar;
    expect(despues).toBeLessThan(antes);
    expect((await get('/api/tablero/arrastre', { token })).data.total).toBeGreaterThanOrEqual(1);

    // marcar de nuevo no duplica
    expect((await post('/api/tablero/arrastre', { hasta: hoy() }, { token })).data.marcadas).toBe(0);

    // quitar una: vuelve a la lista normal
    expect((await borrar(`/api/tablero/arrastre/${entregada}`, { token })).status).toBe(200);
    expect(await fila(entregada)).toMatchObject({ arrastre: false });
    expect((await borrar(`/api/tablero/arrastre/${entregada}`, { token })).status).toBe(404);
});
