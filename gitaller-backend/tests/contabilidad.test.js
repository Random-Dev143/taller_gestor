'use strict';
// Contabilidad, tesorería y compras: asientos automáticos que cuadran y se revierten, caja, arqueo, cheques, conciliación, Libro IVA y períodos.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin, n = 0;
const A = () => ({ token: admin });
const item = (precio, ali = 21) => ({ descripcion: 'Servicio', cantidad: 1, precio_unitario: precio, alicuota: ali });
const hoy = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
let cuentas = {}, tes = {};
const idRol = (rol) => cuentas[rol];
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const saldoCuenta = async (rol) => r2((await get(`/api/contabilidad/mayor/${idRol(rol)}`, A())).data.saldo_final);
const saldoTes = async (id) => r2((await get('/api/tesoreria', A())).data.find((t) => t.id === id).saldo);
const factura = async (nombre, neto, fecha) => (await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'FA', numero_texto: `T${s}-${++n}`, fecha, items: [item(neto)] }, A())).data;
const proveedor = async () => (await post('/api/compras/proveedores', { nombre: `PROV CONTA ${s} ${++n}`, cuit: '30-71162506-9' }, A())).data;

beforeAll(async () => {
    admin = await loginAdmin();
    const plan = (await get('/api/contabilidad/plan', A())).data;
    for (const c of plan) if (c.rol) cuentas[c.rol] = c.id;
    const t = (await get('/api/tesoreria', A())).data;
    tes.caja = t.find((x) => x.tipo === 'caja').id; tes.banco = t.find((x) => x.tipo === 'banco').id;
});

describe('plan de cuentas', () => {
    test('viene con un plan base y los roles de los asientos automáticos', async () => {
        const c = (await get('/api/contabilidad/config', A())).data;
        expect(c.roles).toMatchObject({ deudores: expect.any(String), iva_debito: expect.any(String) });
        for (const rol of ['caja', 'banco', 'deudores', 'proveedores', 'ventas', 'ventas_x', 'iva_credito', 'compras']) expect(cuentas[rol]).toBeTruthy();
    });
    test('se crean cuentas, no se repite el código y un rol se mueve a otra cuenta', async () => {
        const nueva = await post('/api/contabilidad/plan', { codigo: `5.9.${s}`, nombre: 'Gastos de prueba', tipo: 'egreso' }, A());
        expect(nueva.status).toBe(200);
        expect((await post('/api/contabilidad/plan', { codigo: `5.9.${s}`, nombre: 'Otra', tipo: 'egreso' }, A())).status).toBe(409);
        expect((await post('/api/contabilidad/plan', { codigo: 'ABC', nombre: 'Mal', tipo: 'egreso' }, A())).status).toBe(400);
        expect((await post('/api/contabilidad/plan', { codigo: `5.9.${s}1`, nombre: 'Rol repetido', tipo: 'egreso', rol: 'gastos' }, A())).status).toBe(409);
    });
});

describe('asientos automáticos de ventas', () => {
    test('una factura genera su asiento balanceado y anularla genera el contraasiento', async () => {
        const antes = await saldoCuenta('deudores');
        const f = await factura(`CONTA CLI ${s} A`, 1000, hoy());
        expect(await saldoCuenta('deudores')).toBe(r2(antes + 1210));
        const d = (await get(`/api/contabilidad/diario?q=T${s}-`, A())).data.find((a) => a.origen === 'venta' && a.origen_ref === f.id);
        expect(d.lineas.map((l) => [l.cuenta, l.debe, l.haber])).toEqual(expect.arrayContaining([['Deudores por ventas', 1210, 0], ['Ventas de servicios y repuestos', 0, 1000], ['IVA débito fiscal', 0, 210]]));
        await post(`/api/finanzas/comprobantes/${f.id}/anular`, { motivo: 'Error de carga' }, A());
        expect(await saldoCuenta('deudores')).toBe(antes);
        const todos = (await get(`/api/contabilidad/diario?q=T${s}-`, A())).data.filter((a) => a.origen_ref === f.id && a.origen === 'venta');
        expect(todos).toHaveLength(2);
        expect(todos.find((a) => a.contra_de)).toBeTruthy();
        expect(todos.find((a) => !a.contra_de).estado).toBe('anulado');
    });
    test('el balance de sumas y saldos siempre cuadra', async () => {
        const b = (await get('/api/contabilidad/balance', A())).data;
        expect(b.total_debe).toBe(b.total_haber);
        expect(b.total_deudor).toBe(b.total_acreedor);
    });
    test('un X va a ventas pendientes de facturar y al facturarlo todo junto la deuda no se duplica', async () => {
        const nombre = `CONTA CLI ${s} X`;
        const x1 = (await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'X', emitir: true, items: [item(100, 0)] }, A())).data;
        const antesD = await saldoCuenta('deudores'), antesX = await saldoCuenta('ventas_x');
        const x2 = (await post('/api/finanzas/comprobantes', { cliente_id: x1.cliente_id, tipo: 'X', emitir: true, items: [item(200, 0)] }, A())).data;
        expect(await saldoCuenta('deudores')).toBe(r2(antesD + 200));
        expect(await saldoCuenta('ventas_x')).toBe(r2(antesX + 200));
        const bor = (await post('/api/finanzas/comprobantes/consolidar', { ids: [x1.id, x2.id], tipo: 'FA' }, A())).data;
        await post(`/api/finanzas/comprobantes/${bor.id}/emitir`, { numero_texto: `CONS${s}` }, A());
        expect(await saldoCuenta('deudores')).toBe(r2(antesD + 200));      // 300 de la factura − 300 de los X que se cierran + lo que ya había
        expect(await saldoCuenta('ventas_x')).toBe(0 + (antesX - 100));   // los X quedan en cero: se reclasifican a ventas
    });
});

describe('caja, cobranzas y cheques', () => {
    test('una cobranza en efectivo entra a la caja y anularla la saca', async () => {
        const f = await factura(`CONTA CLI ${s} C`, 1000, hoy());
        const antes = await saldoTes(tes.caja);
        const c = (await post('/api/finanzas/cobranzas', { cliente_id: f.cliente_id, importe: 500, medio: 'efectivo', tesoreria_id: tes.caja }, A())).data;
        expect(await saldoTes(tes.caja)).toBe(r2(antes + 500));
        await post(`/api/finanzas/cobranzas/${c.id}/anular`, { motivo: 'Error' }, A());
        expect(await saldoTes(tes.caja)).toBe(antes);
    });
    test('un cheque recibido va a cartera, se deposita en el banco y si rebota vuelve la deuda', async () => {
        const f = await factura(`CONTA CLI ${s} CH`, 1000, hoy());
        const cartera0 = await saldoCuenta('valores_depositar'), banco0 = await saldoTes(tes.banco);
        const sinNumero = await post('/api/finanzas/cobranzas', { cliente_id: f.cliente_id, importe: 600, medio: 'cheque' }, A());
        expect(sinNumero.status).toBe(400);
        const c = (await post('/api/finanzas/cobranzas', { cliente_id: f.cliente_id, importe: 600, medio: 'cheque', cheque: { numero: `${s}01`, banco: 'Banco Test', fecha_pago: hoy() } }, A())).data;
        expect(await saldoCuenta('valores_depositar')).toBe(r2(cartera0 + 600));
        const ch = (await get(`/api/tesoreria/cheques?q=${s}01`, A())).data[0];
        expect(ch).toMatchObject({ estado: 'cartera', importe: 600 });
        // anular la cobranza con el cheque depositado no se permite: hay que rechazarlo
        expect((await post(`/api/tesoreria/cheques/${ch.id}/depositar`, { tesoreria_id: tes.caja }, A())).status).toBe(400);
        expect((await post(`/api/tesoreria/cheques/${ch.id}/depositar`, { tesoreria_id: tes.banco }, A())).status).toBe(200);
        expect(await saldoCuenta('valores_depositar')).toBe(cartera0);
        expect(await saldoTes(tes.banco)).toBe(r2(banco0 + 600));
        expect((await post(`/api/finanzas/cobranzas/${c.id}/anular`, { motivo: 'x' }, A())).status).toBe(409);
        expect((await post(`/api/tesoreria/cheques/${ch.id}/rechazar`, {}, A())).status).toBe(400);
        expect((await post(`/api/tesoreria/cheques/${ch.id}/rechazar`, { motivo: 'Sin fondos' }, A())).data.estado).toBe('rechazado');
        expect(await saldoTes(tes.banco)).toBe(banco0);
        expect(await saldoCuenta('valores_depositar')).toBe(cartera0);
        expect((await get(`/api/finanzas/comprobantes/${f.id}`, A())).data.saldo).toBe(1210);   // la deuda volvió
    });
    test('movimientos manuales, transferencia y caja que no puede quedar en negativo', async () => {
        const gasto = (await post('/api/contabilidad/plan', { codigo: `5.8.${s}`, nombre: 'Librería', tipo: 'egreso' }, A())).data;
        const antes = await saldoTes(tes.caja);
        expect((await post('/api/tesoreria/movimientos', { tipo: 'ingreso', tesoreria_id: tes.caja, cuenta_id: idRol('otros_ingresos'), importe: 1000, concepto: 'Venta suelta' }, A())).status).toBe(200);
        expect((await post('/api/tesoreria/movimientos', { tipo: 'egreso', tesoreria_id: tes.caja, cuenta_id: gasto.id, importe: 300, concepto: 'Resma' }, A())).status).toBe(200);
        expect(await saldoTes(tes.caja)).toBe(r2(antes + 700));
        const grande = await post('/api/tesoreria/movimientos', { tipo: 'egreso', tesoreria_id: tes.caja, cuenta_id: gasto.id, importe: antes + 700 + 1, concepto: 'No alcanza' }, A());
        expect(grande.status).toBe(409);
        const b0 = await saldoTes(tes.banco);
        expect((await post('/api/tesoreria/movimientos', { tipo: 'transferencia', tesoreria_id: tes.caja, tesoreria_destino_id: tes.banco, importe: 200, concepto: 'Depósito' }, A())).status).toBe(200);
        expect(await saldoTes(tes.banco)).toBe(r2(b0 + 200)); expect(await saldoTes(tes.caja)).toBe(r2(antes + 500));
        // cobros y pagos a clientes/proveedores no se cargan como movimiento suelto
        expect((await post('/api/tesoreria/movimientos', { tipo: 'ingreso', tesoreria_id: tes.caja, cuenta_id: idRol('deudores'), importe: 1, concepto: 'No' }, A())).status).toBe(400);
    });
    test('arqueo: compara con el sistema y puede ajustar la diferencia', async () => {
        const sistema = await saldoTes(tes.caja);
        const a = (await post('/api/tesoreria/arqueos', { tesoreria_id: tes.caja, contado: sistema - 50, ajustar: true, detalle: { 1000: 1 } }, A())).data;
        expect(a).toMatchObject({ saldo_sistema: sistema, diferencia: -50 });
        expect(a.movimiento_id).toBeTruthy();
        expect(await saldoTes(tes.caja)).toBe(r2(sistema - 50));
        const b = (await post('/api/tesoreria/arqueos', { tesoreria_id: tes.caja, contado: sistema - 50 }, A())).data;
        expect(b.diferencia).toBe(0);
        expect((await post('/api/tesoreria/arqueos', { tesoreria_id: tes.banco, contado: 1 }, A())).status).toBe(400);
    });
});

describe('compras y pagos a proveedores', () => {
    test('una factura de compra entra al Libro IVA, al libro diario y a la deuda; el pago la cancela', async () => {
        const p = await proveedor();
        const mes = hoy().slice(0, 7);
        const iva0 = (await get(`/api/contabilidad/iva/compras?periodo=${mes}`, A())).data.totales.iva;
        const prov0 = await saldoCuenta('proveedores');
        const c = await post('/api/compras/comprobantes', { tipo: 'FA', proveedor_id: p.id, numero_texto: `0005-${s}`, fecha: hoy(), alicuotas: [{ alicuota: 21, neto: 1000 }, { alicuota: 10.5, neto: 200 }], perc_iibb: 30 }, A());
        expect(c.status).toBe(200);
        expect(c.data).toMatchObject({ neto: 1200, iva: 231, perc_iibb: 30, total: 1461, saldo: 1461 });
        expect((await post('/api/compras/comprobantes', { tipo: 'FA', proveedor_id: p.id, numero_texto: `0005-${s}`, fecha: hoy(), alicuotas: [{ alicuota: 21, neto: 1 }] }, A())).status).toBe(409);
        expect((await post('/api/compras/comprobantes', { tipo: 'FA', proveedor_id: p.id, numero_texto: `X-${s}`, fecha: hoy(), alicuotas: [{ alicuota: 21, neto: 100 }], total: 999 }, A())).status).toBe(400);
        expect(await saldoCuenta('proveedores')).toBe(r2(prov0 + 1461));
        const lib = (await get(`/api/contabilidad/iva/compras?periodo=${mes}`, A())).data;
        expect(lib.totales.iva).toBe(iva0 + 231);
        expect(lib.alicuotas).toEqual(expect.arrayContaining([10.5, 21]));
        const caja0 = await saldoTes(tes.caja);
        // sin efectivo en la caja no se puede pagar en efectivo
        const sinFondos = await post('/api/compras/pagos', { proveedor_id: p.id, importe: caja0 + 1e6, medio: 'efectivo', tesoreria_id: tes.caja, auto: false }, A());
        expect(sinFondos.status).toBe(409);
        await post('/api/tesoreria/movimientos', { tipo: 'ingreso', tesoreria_id: tes.caja, cuenta_id: idRol('otros_ingresos'), importe: 5000, concepto: 'Fondos para pagar' }, A());
        const pago = await post('/api/compras/pagos', { proveedor_id: p.id, importe: 1461, retenciones: 61, medio: 'efectivo', tesoreria_id: tes.caja }, A());
        expect(pago.status).toBe(200);
        expect(pago.data).toMatchObject({ imputado: 1461, anticipo: 0, numero_mostrar: expect.stringMatching(/^OP-/) });
        expect(await saldoTes(tes.caja)).toBe(r2(caja0 + 5000 - 1400));   // sale solo lo que no se retuvo
        expect(await saldoCuenta('proveedores')).toBe(prov0);
        expect((await get(`/api/compras/comprobantes/${c.data.id}`, A())).data.saldo).toBe(0);
        expect((await post(`/api/compras/comprobantes/${c.data.id}/anular`, { motivo: 'x' }, A())).status).toBe(409);   // tiene pagos
        await post(`/api/compras/pagos/${pago.data.id}/anular`, { motivo: 'Error' }, A());
        expect(await saldoTes(tes.caja)).toBe(r2(caja0 + 5000));
        expect(await saldoCuenta('proveedores')).toBe(r2(prov0 + 1461));
    });
    test('una nota de crédito reduce la deuda y el crédito fiscal', async () => {
        const p = await proveedor();
        const c = (await post('/api/compras/comprobantes', { tipo: 'FA', proveedor_id: p.id, numero_texto: `F-${s}`, fecha: hoy(), alicuotas: [{ alicuota: 21, neto: 1000 }] }, A())).data;
        const nc = await post('/api/compras/comprobantes', { tipo: 'NCA', proveedor_id: p.id, numero_texto: `NC-${s}`, fecha: hoy(), comprobante_asoc_id: c.id, alicuotas: [{ alicuota: 21, neto: 500 }] }, A());
        expect(nc.status).toBe(200);
        expect((await get(`/api/compras/comprobantes/${c.id}`, A())).data.saldo).toBe(605);
        expect((await get(`/api/compras/proveedores/${p.id}/cuenta`, A())).data.saldo).toBe(605);
        expect((await post('/api/compras/comprobantes', { tipo: 'NCA', proveedor_id: p.id, numero_texto: `NC2-${s}`, fecha: hoy(), comprobante_asoc_id: c.id, alicuotas: [{ alicuota: 21, neto: 1000 }] }, A())).status).toBe(400);
    });
    test('pago con cheque propio: queda pendiente y al debitarlo sale del banco; con cheque de terceros lo endosa', async () => {
        const p = await proveedor();
        await post('/api/compras/comprobantes', { tipo: 'FA', proveedor_id: p.id, numero_texto: `CH-${s}`, fecha: hoy(), alicuotas: [{ alicuota: 21, neto: 1000 }] }, A());
        const b0 = await saldoTes(tes.banco), pend0 = await saldoCuenta('cheques_emitidos');
        const pg = (await post('/api/compras/pagos', { proveedor_id: p.id, importe: 600, medio: 'cheque_propio', tesoreria_id: tes.banco, cheque: { numero: `${s}77`, fecha_pago: hoy() } }, A())).data;
        expect(await saldoTes(tes.banco)).toBe(b0);
        expect(await saldoCuenta('cheques_emitidos')).toBe(r2(pend0 + 600));   // pasivo: el saldo acreedor se muestra en positivo
        const ch = pg.cheque;
        expect(ch).toMatchObject({ tipo: 'emitido', estado: 'pendiente' });
        expect((await post(`/api/tesoreria/cheques/${ch.id}/debitar`, {}, A())).data.estado).toBe('debitado');
        expect(await saldoTes(tes.banco)).toBe(r2(b0 - 600));
        expect((await post(`/api/compras/pagos/${pg.id}/anular`, { motivo: 'x' }, A())).status).toBe(409);
        // cheque de terceros
        const f = await factura(`CONTA CLI ${s} END`, 500, hoy());
        await post('/api/finanzas/cobranzas', { cliente_id: f.cliente_id, importe: 605, medio: 'cheque', cheque: { numero: `${s}88`, banco: 'Banco Endoso' } }, A());
        const chT = (await get(`/api/tesoreria/cheques?q=${s}88`, A())).data[0];
        expect((await post('/api/compras/pagos', { proveedor_id: p.id, importe: 300, medio: 'cheque_tercero', cheque_id: chT.id }, A())).status).toBe(400);   // el importe no coincide
        const pg2 = await post('/api/compras/pagos', { proveedor_id: p.id, importe: 605, medio: 'cheque_tercero', cheque_id: chT.id }, A());
        expect(pg2.status).toBe(200);
        expect((await get(`/api/tesoreria/cheques?q=${s}88`, A())).data[0].estado).toBe('endosado');
        await post(`/api/compras/pagos/${pg2.data.id}/anular`, { motivo: 'Volvió' }, A());
        expect((await get(`/api/tesoreria/cheques?q=${s}88`, A())).data[0].estado).toBe('cartera');
    });
});

describe('conciliación bancaria', () => {
    test('el extracto se importa sin repetir, se concilia solo y lo que falta se registra desde el extracto', async () => {
        const f = await factura(`CONTA CLI ${s} CB`, 1000, hoy());
        const m = `1${s.slice(-3)}`;
        await post('/api/finanzas/cobranzas', { cliente_id: f.cliente_id, importe: 777.77, medio: 'transferencia', tesoreria_id: tes.banco, referencia: `TR${m}` }, A());
        const filas = [{ fecha: hoy(), descripcion: `Transferencia recibida ${m}`, importe: 777.77 }, { fecha: hoy(), descripcion: `Comisión ${m}`, importe: -12.34 }];
        expect((await post(`/api/tesoreria/extracto/${tes.banco}/importar`, { filas }, A())).data).toEqual({ nuevos: 2, repetidos: 0 });
        expect((await post(`/api/tesoreria/extracto/${tes.banco}/importar`, { filas }, A())).data).toEqual({ nuevos: 0, repetidos: 2 });
        expect((await post(`/api/tesoreria/extracto/${tes.banco}/importar`, { filas: [{ fecha: 'ayer', importe: 1 }] }, A())).status).toBe(400);
        const auto = (await post(`/api/tesoreria/extracto/${tes.banco}/auto`, {}, A())).data;
        expect(auto.conciliados).toBeGreaterThanOrEqual(1);
        const pend = (await get(`/api/tesoreria/extracto/${tes.banco}?estado=pendiente`, A())).data.find((e) => e.importe === -12.34);
        expect(pend).toBeTruthy();
        const gb = idRol('gastos_bancarios');
        const r = await post(`/api/tesoreria/extractos/${pend.id}/movimiento`, { cuenta_id: gb }, A());
        expect(r.status).toBe(200); expect(r.data.linea_id).toBeTruthy();
        const res = (await get(`/api/tesoreria/extracto/${tes.banco}/resumen`, A())).data;
        expect(res.pendientes_extracto.find((e) => e.importe === -12.34)).toBeFalsy();
        expect((await post(`/api/tesoreria/extractos/${pend.id}/desconciliar`, {}, A())).data.linea_id).toBeNull();
    });
});

describe('Libro IVA y posición', () => {
    test('las ventas salen por alícuota, las notas de crédito restan y los X no entran', async () => {
        const mes = hoy().slice(0, 7);
        const antes = (await get(`/api/contabilidad/iva/ventas?periodo=${mes}`, A())).data.totales;
        const f = await factura(`CONTA CLI ${s} IVA`, 1000, hoy());
        await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: `CONTA CLI ${s} IVA`, tipo: 'NCA', comprobante_asoc_id: f.id, numero_texto: `NCV${s}`, items: [item(100)] }, A());
        await post('/api/finanzas/comprobantes', { cliente_nombre: `CONTA CLI ${s} IVA`, tipo: 'X', emitir: true, items: [item(999)] }, A());
        const lib = (await get(`/api/contabilidad/iva/ventas?periodo=${mes}`, A())).data;
        expect(lib.totales.neto).toBe(r2(antes.neto + 900)); expect(lib.totales.iva).toBe(r2(antes.iva + 189));
        expect(lib.filas.find((x) => x.tipo === 'NCA' && x.numero === `NCV${s}`)).toMatchObject({ neto: -100, iva: -21, total: -121 });
        const pos = (await get(`/api/contabilidad/iva/posicion?periodo=${mes}`, A())).data;
        expect(pos.debito_fiscal).toBe(lib.totales.iva);
        expect((await get('/api/contabilidad/iva/ventas?periodo=2026-13', A())).status).toBe(400);
    });
});

describe('asientos manuales y períodos', () => {
    test('un asiento manual tiene que balancear y se corrige con contraasiento', async () => {
        const cuentaA = idRol('gastos'), cuentaB = idRol('caja');
        expect((await post('/api/contabilidad/asientos', { descripcion: 'Descuadrado', lineas: [{ cuenta_id: cuentaA, debe: 100 }, { cuenta_id: cuentaB, haber: 90 }] }, A())).status).toBe(400);
        expect((await post('/api/contabilidad/asientos', { descripcion: 'Una sola', lineas: [{ cuenta_id: cuentaA, debe: 100 }] }, A())).status).toBe(400);
        const rubro = (await get('/api/contabilidad/plan', A())).data.find((c) => !c.imputable).id;
        expect((await post('/api/contabilidad/asientos', { descripcion: 'A un rubro', lineas: [{ cuenta_id: rubro, debe: 1 }, { cuenta_id: cuentaB, haber: 1 }] }, A())).status).toBe(400);
        const a = await post('/api/contabilidad/asientos', { descripcion: 'Ajuste manual', lineas: [{ cuenta_id: cuentaA, debe: 100 }, { cuenta_id: cuentaB, haber: 100 }] }, A());
        expect(a.status).toBe(200);
        const g0 = await saldoCuenta('gastos');
        expect((await post(`/api/contabilidad/asientos/${a.data.id}/contraasentar`, {}, A())).status).toBe(400);
        const c = await post(`/api/contabilidad/asientos/${a.data.id}/contraasentar`, { motivo: 'Error' }, A());
        expect(c.status).toBe(200); expect(c.data.contra_de).toBe(a.data.id);
        expect(await saldoCuenta('gastos')).toBe(r2(g0 - 100));
        expect((await post(`/api/contabilidad/asientos/${a.data.id}/contraasentar`, { motivo: 'Otra vez' }, A())).status).toBe(409);
        // un asiento automático no se contraasienta a mano
        const auto = (await get('/api/contabilidad/diario?origen=venta&limite=1', A())).data[0];
        expect((await post(`/api/contabilidad/asientos/${auto.id}/contraasentar`, { motivo: 'x' }, A())).status).toBe(409);
    });
    test('un período cerrado no admite operaciones; reabrirlo pide motivo; el mes actual no se cierra', async () => {
        const p = '2020-03';
        expect((await post(`/api/contabilidad/periodos/${hoy().slice(0, 7)}/cerrar`, {}, A())).status).toBe(409);
        expect((await post(`/api/contabilidad/periodos/${p}/cerrar`, {}, A())).status).toBe(200);
        const prov = await proveedor();
        const r = await post('/api/compras/comprobantes', { tipo: 'FA', proveedor_id: prov.id, numero_texto: `CER-${s}`, fecha: `${p}-10`, alicuotas: [{ alicuota: 21, neto: 100 }] }, A());
        expect(r.status).toBe(409); expect(r.data.error).toMatch(/cerrado/);
        expect((await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: 'X', tipo: 'FA', fecha: `${p}-10`, numero_texto: `CER${s}`, items: [item(1)] }, A())).status).toBe(409);
        expect((await post('/api/contabilidad/asientos', { fecha: `${p}-10`, descripcion: 'x', lineas: [{ cuenta_id: idRol('gastos'), debe: 1 }, { cuenta_id: idRol('caja'), haber: 1 }] }, A())).status).toBe(409);
        expect((await post(`/api/contabilidad/periodos/${p}/reabrir`, {}, A())).status).toBe(400);
        expect((await post(`/api/contabilidad/periodos/${p}/reabrir`, { motivo: 'Corrección' }, A())).data.estado).toBe('abierto');
        expect((await post('/api/compras/comprobantes', { tipo: 'FA', proveedor_id: prov.id, numero_texto: `CER-${s}`, fecha: `${p}-10`, alicuotas: [{ alicuota: 21, neto: 100 }] }, A())).status).toBe(200);
    });
});

describe('cierre mensual y permisos', () => {
    test('el paquete del mes trae todo lo que necesita el contador', async () => {
        const mes = hoy().slice(0, 7);
        const r = await get(`/api/contabilidad/cierre/${mes}`, A());
        expect(r.status).toBe(200);
        for (const k of ['iva_ventas', 'iva_compras', 'posicion_iva', 'diario', 'balance', 'resultados', 'tesoreria', 'cheques_en_cartera', 'clientes_con_saldo', 'proveedores_con_saldo']) expect(r.data[k]).toBeDefined();
        expect(r.data.balance.total_debe).toBe(r.data.balance.total_haber);
        expect(r.data.sin_contabilizar).toEqual([]);
        expect((await get('/api/contabilidad/cierre/mal', A())).status).toBe(400);
    });
    test('sin sesión no se ve nada', async () => {
        for (const u of ['/api/contabilidad/plan', '/api/tesoreria', '/api/compras/resumen']) expect((await get(u)).status).toBe(401);
    });
});
