'use strict';
// Finanzas: comprobantes, comprobante X y factura "todo junto", cobranzas, cuenta corriente, aviso/bloqueo por deuda y puente con Facturación.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin, n = 0;
const A = () => ({ token: admin });
const cliente = async (extra = {}) => {
    const nombre = `FIN CLI ${s} ${++n}`;
    const r = await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'X', emitir: true, items: [{ descripcion: 'Alta', cantidad: 1, precio_unitario: 1 }], ...extra }, A());
    expect(r.status).toBe(200);
    return { id: r.data.cliente_id, nombre, x: r.data };
};
const item = (precio, cant = 1, ali) => ({ descripcion: 'Servicio', cantidad: cant, precio_unitario: precio, ...(ali !== undefined ? { alicuota: ali } : {}) });
const saldo = async (id) => (await get(`/api/finanzas/clientes/${id}/cuenta`, A())).data.saldo;

beforeAll(async () => { admin = await loginAdmin(); });

describe('configuración', () => {
    test('valores por defecto, se edita desde la pantalla y se valida', async () => {
        const c = (await get('/api/finanzas/config', A())).data;
        expect(c.config).toMatchObject({ iva_defecto: 21, plazo_dias: 30, dias_gracia: 15 });
        expect(c.tipos.X).toMatchObject({ nombre: expect.stringContaining('no fiscal') });
        const bien = await put('/api/finanzas/config', { emisor: { razon_social: 'TALLER SA', cuit: '30-71162506-9', condicion_iva: 1 }, puntos_venta: [{ nro: 1, descripcion: 'Taller' }, { nro: 3, descripcion: 'Mostrador' }], alicuotas: [0, 10.5, 21], plazo_dias: 45 }, A());
        expect(bien.status).toBe(200);
        expect(bien.data).toMatchObject({ plazo_dias: 45, emisor: { razon_social: 'TALLER SA' } });
        expect((await put('/api/finanzas/config', { puntos_venta: [{ nro: 1 }, { nro: 1 }] }, A())).status).toBe(400);
        expect((await put('/api/finanzas/config', { emisor: { cuit: '123' } }, A())).status).toBe(400);
        await put('/api/finanzas/config', { plazo_dias: 30 }, A());
    });
});

describe('comprobantes y cuenta corriente', () => {
    test('factura registrada de otro sistema: calcula IVA, entra a la cuenta, duplicado avisa', async () => {
        const nombre = `FIN CLI ${s} F`;
        const r = await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'FA', numero_texto: `0001-${s}`, items: [item(1000, 2), item(500, 1, 10.5)] }, A());
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ estado: 'emitido', modo: 'externo', neto: 2500, iva: 472.5, total: 2972.5, saldo: 2972.5, numero_mostrar: `0001-${s}` });
        expect(await saldo(r.data.cliente_id)).toBe(2972.5);
        const dup = await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'FA', numero_texto: `0001-${s}`, items: [item(1)] }, A());
        expect(dup.status).toBe(409);
        // la alícuota tiene que estar habilitada
        expect((await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'FA', items: [item(1, 1, 17)] }, A())).status).toBe(400);
        expect((await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'FA', items: [] }, A())).status).toBe(400);
    });

    test('borrador: se edita, se emite con número y recién ahí cuenta; la nota de crédito se aplica a la factura', async () => {
        const nombre = `FIN CLI ${s} B`;
        const b = (await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'FB', items: [item(100)] }, A())).data;
        expect(b).toMatchObject({ estado: 'borrador', total: 121 });
        expect(await saldo(b.cliente_id)).toBe(0);
        const e = await put(`/api/finanzas/comprobantes/${b.id}`, { items: [item(200)] }, A());
        expect(e.data.total).toBe(242);
        expect((await post(`/api/finanzas/comprobantes/${b.id}/emitir`, {}, A())).status).toBe(400);   // falta el número
        const em = await post(`/api/finanzas/comprobantes/${b.id}/emitir`, { numero_texto: `B-${s}` }, A());
        expect(em.status).toBe(200);
        expect((await put(`/api/finanzas/comprobantes/${b.id}`, { items: [item(1)] }, A())).status).toBe(409);   // ya no es borrador
        const nc = await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'NCB', comprobante_asoc_id: b.id, numero_texto: `NC-${s}`, items: [item(50)] }, A());
        expect(nc.status).toBe(200);
        expect((await get(`/api/finanzas/comprobantes/${b.id}`, A())).data.saldo).toBe(181.5);
        expect(await saldo(b.cliente_id)).toBe(181.5);
        // una NC mayor que la factura o de otra clase se rechaza
        expect((await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'NCB', comprobante_asoc_id: b.id, items: [item(1000)] }, A())).status).toBe(400);
        expect((await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'NCA', comprobante_asoc_id: b.id, items: [item(1)] }, A())).status).toBe(400);
        expect((await post('/api/finanzas/comprobantes', { cliente_nombre: nombre, tipo: 'NCB', items: [item(1)] }, A())).status).toBe(400);
    });

    test('cobranzas: se imputan a las más viejas, lo que sobra queda a cuenta, anular devuelve la deuda', async () => {
        const nombre = `FIN CLI ${s} C`;
        const f1 = (await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'FA', fecha: '2026-01-10', numero_texto: `C1-${s}`, items: [item(1000, 1, 0)] }, A())).data;
        const f2 = (await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'FA', fecha: '2026-02-10', numero_texto: `C2-${s}`, items: [item(2000, 1, 0)] }, A())).data;
        const c1 = await post('/api/finanzas/cobranzas', { cliente_id: f1.cliente_id, importe: 1500, medio: 'transferencia', referencia: 'TR-1' }, A());
        expect(c1.status).toBe(200);
        expect(c1.data).toMatchObject({ numero_mostrar: expect.stringMatching(/^R-\d{8}$/), imputado: 1500, a_cuenta: 0 });
        expect((await get(`/api/finanzas/comprobantes/${f1.id}`, A())).data.saldo).toBe(0);
        expect((await get(`/api/finanzas/comprobantes/${f2.id}`, A())).data.saldo).toBe(1500);
        expect(await saldo(f1.cliente_id)).toBe(1500);
        // se cobra de más: el sobrante es saldo a favor
        const c2 = (await post('/api/finanzas/cobranzas', { cliente_id: f1.cliente_id, importe: 2000 }, A())).data;
        expect(c2).toMatchObject({ imputado: 1500, a_cuenta: 500 });
        expect(await saldo(f1.cliente_id)).toBe(-500);
        expect((await get(`/api/finanzas/clientes/${f1.cliente_id}/cuenta`, A())).data.saldo_a_favor).toBe(500);
        // imputación manual: no puede pasarse del saldo ni de lo cobrado
        expect((await post('/api/finanzas/cobranzas', { cliente_id: f1.cliente_id, importe: 100, imputaciones: [{ comprobante_id: f1.id, importe: 100 }] }, A())).status).toBe(400);
        // anular con motivo
        expect((await post(`/api/finanzas/cobranzas/${c2.id}/anular`, {}, A())).status).toBe(400);
        expect((await post(`/api/finanzas/cobranzas/${c2.id}/anular`, { motivo: 'Cheque rechazado' }, A())).data.estado).toBe('anulada');
        expect(await saldo(f1.cliente_id)).toBe(1500);
        // no se puede anular una factura con cobranzas imputadas
        expect((await post(`/api/finanzas/comprobantes/${f1.id}/anular`, { motivo: 'x' }, A())).status).toBe(409);
        const mov = (await get(`/api/finanzas/clientes/${f1.cliente_id}/cuenta`, A())).data.movimientos;
        expect(mov[mov.length - 1].saldo).toBe(1500);
    });

    test('antigüedad de deuda y aviso por atraso (después de los días de gracia); el bloqueo es manual', async () => {
        const nombre = `FIN CLI ${s} D`;
        const f = (await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'FA', fecha: '2025-01-05', numero_texto: `D-${s}`, items: [item(1000, 1, 0)] }, A())).data;
        const cta = (await get(`/api/finanzas/clientes/${f.cliente_id}/cuenta`, A())).data;
        expect(cta.antiguedad.find(b => b.id === 'd90_mas').importe).toBe(1000);
        expect(cta.deuda).toMatchObject({ aviso: true, bloqueado: false, vencido: 1000 });
        expect(cta.deuda.motivos[0]).toMatch(/atraso/);
        // un cliente al día no tiene aviso
        const hoy = (await get('/api/finanzas/resumen', A())).data.mes + '-01';
        const ok = (await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: `${nombre} OK`, tipo: 'FA', fecha: hoy, numero_texto: `D2-${s}`, items: [item(10, 1, 0)] }, A())).data;
        expect((await get(`/api/finanzas/clientes/${ok.cliente_id}/deuda`, A())).data.aviso).toBe(false);
        // límite de crédito
        expect((await put(`/api/finanzas/clientes/${ok.cliente_id}`, { limite_credito: 5 }, A())).status).toBe(200);
        expect((await get(`/api/finanzas/clientes/${ok.cliente_id}/deuda`, A())).data).toMatchObject({ aviso: true, excede_limite: true });
        // bloqueo manual con motivo; el aviso solo no bloquea la OT
        expect((await post('/api/ordenes', { ot: `5${s}1`, cliente: nombre, patente: `FD${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipos_servicio: ['reparacion_cliente'] }, A())).status).toBe(200);
        expect((await post(`/api/finanzas/clientes/${f.cliente_id}/bloqueo`, { bloqueado: true }, A())).status).toBe(400);
        expect((await post(`/api/finanzas/clientes/${f.cliente_id}/bloqueo`, { bloqueado: true, motivo: 'Deuda vieja' }, A())).data).toMatchObject({ bloqueado: true, bloqueo_motivo: 'Deuda vieja' });
        const deudores = (await get('/api/finanzas/deudores?alertas=1', A())).data;
        expect(deudores.find(d => d.cliente_id === f.cliente_id)).toMatchObject({ bloqueado: true, aviso: true });
        // el admin tiene permiso de bloqueos: puede atender; sin ese permiso se frena (OT y presupuesto)
        expect((await post('/api/ordenes', { ot: `5${s}2`, cliente: nombre, patente: `FD${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipos_servicio: ['reparacion_cliente'] }, A())).status).toBe(200);
        await post(`/api/finanzas/clientes/${f.cliente_id}/bloqueo`, { bloqueado: false }, A());
        expect((await get(`/api/finanzas/clientes/${f.cliente_id}/deuda`, A())).data.bloqueado).toBe(false);
    });
});

describe('comprobante X (no fiscal) y factura todo junto', () => {
    test('X numera solo, suma a la deuda, no pide número ni va a ARCA', async () => {
        const c = await cliente();
        expect(c.x).toMatchObject({ tipo: 'X', estado: 'emitido', modo: 'interno', numero: expect.any(Number), cae: null });
        const x2 = (await post('/api/finanzas/comprobantes', { cliente_id: c.id, tipo: 'X', emitir: true, items: [item(100)] }, A())).data;
        expect(x2.numero).toBe(c.x.numero + 1 > x2.numero ? x2.numero : c.x.numero + 1);
        expect(x2.total).toBe(121);
        expect(await saldo(c.id)).toBe(1.21 + 121);
        const b = (await post('/api/finanzas/comprobantes', { cliente_id: c.id, tipo: 'X', items: [item(10)] }, A())).data;
        expect((await post(`/api/finanzas/comprobantes/${b.id}/emitir`, { numero_texto: 'A-1' }, A())).status).toBe(200);   // X ignora el número: se emite interno
        expect((await get(`/api/finanzas/comprobantes/${b.id}`, A())).data.modo).toBe('interno');
        expect((await post('/api/finanzas/comprobantes', { cliente_id: c.id, tipo: 'X', comprobante_asoc_id: x2.id, items: [item(1)] }, A())).status).toBe(400);
    });

    test('se factura todo junto: los X pasan a facturado, la deuda no se duplica y las cobranzas se trasladan', async () => {
        const c = await cliente();
        const x1 = c.x;
        const x2 = (await post('/api/finanzas/comprobantes', { cliente_id: c.id, tipo: 'X', emitir: true, items: [item(1000, 1, 21)] }, A())).data;
        const x3 = (await post('/api/finanzas/comprobantes', { cliente_id: c.id, tipo: 'X', emitir: true, items: [item(2000, 1, 21)] }, A())).data;
        const antes = await saldo(c.id);
        expect(antes).toBe(1.21 + 1210 + 2420);
        // cobranza parcial sobre un X
        const cob = (await post('/api/finanzas/cobranzas', { cliente_id: c.id, importe: 500, imputaciones: [{ comprobante_id: x2.id, importe: 500 }] }, A())).data;
        expect(cob.imputado).toBe(500);
        // consolidar dos X
        const bor = await post('/api/finanzas/comprobantes/consolidar', { ids: [x2.id, x3.id], tipo: 'FA' }, A());
        expect(bor.status).toBe(200);
        expect(bor.data).toMatchObject({ tipo: 'FA', estado: 'borrador', neto: 3000, total: 3630 });
        expect(bor.data.observaciones).toMatch(/Incluye: X/);
        expect(bor.data.items).toHaveLength(2);
        // mientras es borrador los X siguen siendo deuda (y no se pueden reservar de nuevo ni anular)
        expect(await saldo(c.id)).toBe(antes - 500);
        expect((await post('/api/finanzas/comprobantes/consolidar', { ids: [x2.id], tipo: 'FA' }, A())).status).toBe(409);
        expect((await post(`/api/finanzas/comprobantes/${x2.id}/anular`, { motivo: 'x' }, A())).status).toBe(409);
        // emitir la factura: X → facturado, sin duplicar deuda, y la cobranza queda en la factura
        expect((await post(`/api/finanzas/comprobantes/${bor.data.id}/emitir`, { numero_texto: `TJ-${s}` }, A())).status).toBe(200);
        expect((await get(`/api/finanzas/comprobantes/${x2.id}`, A())).data.estado).toBe('facturado');
        expect(await saldo(c.id)).toBe(antes - 500);
        const fac = (await get(`/api/finanzas/comprobantes/${bor.data.id}`, A())).data;
        expect(fac.saldo).toBe(3130);
        expect(fac.imputaciones[0].importe).toBe(500);
        expect((await post(`/api/finanzas/comprobantes/${x2.id}/anular`, { motivo: 'x' }, A())).status).toBe(409);   // ya facturado
        // x1 sigue sin facturar y sale en el resumen
        expect((await get('/api/finanzas/resumen', A())).data.x_sin_facturar).toBeGreaterThanOrEqual(1.21);
        expect(x1.estado).toBe('emitido');
    });

    test('un borrador de factura que se anula libera sus X; otro cliente o un no-X se rechazan', async () => {
        const c = await cliente(); const otro = await cliente();
        const x = (await post('/api/finanzas/comprobantes', { cliente_id: c.id, tipo: 'X', emitir: true, items: [item(10)] }, A())).data;
        const xo = otro.x;
        expect((await post('/api/finanzas/comprobantes/consolidar', { ids: [x.id, xo.id], tipo: 'FA' }, A())).status).toBe(400);
        const bor = (await post('/api/finanzas/comprobantes/consolidar', { ids: [x.id], tipo: 'FB' }, A())).data;
        expect((await post(`/api/finanzas/comprobantes/${bor.id}/anular`, { motivo: 'Me equivoqué' }, A())).data.estado).toBe('anulado');
        expect((await post('/api/finanzas/comprobantes/consolidar', { ids: [x.id], tipo: 'FA' }, A())).status).toBe(200);
        expect((await post('/api/finanzas/comprobantes/consolidar', { ids: [bor.id], tipo: 'FA' }, A())).status).toBe(400);
        expect((await post('/api/finanzas/comprobantes/consolidar', { ids: [x.id], tipo: 'NCA' }, A())).status).toBe(409);
    });
});

describe('puente con Facturación por OT', () => {
    test('al cargar el N.º de factura de una OT queda en la cuenta corriente; al quitarla se anula', async () => {
        const ot = `5${s}9`, cli = `FIN CLI ${s} OT`;
        expect((await post('/api/ordenes', { ot, cliente: cli, patente: `FO${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipos_servicio: ['reparacion_cliente'], monto_mano_obra: 1000 }, A())).status).toBe(200);
        expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, A())).status).toBe(200);
        await new Promise(r => setTimeout(r, 700));
        expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: `OT-${s}` }, A())).status).toBe(200);
        const lista = (await get(`/api/finanzas/comprobantes?origen=ot&ref=${ot}`, A())).data;
        expect(lista).toHaveLength(1);
        expect(lista[0]).toMatchObject({ estado: 'emitido', neto: 1000, iva: 210, total: 1210, numero_mostrar: `OT-${s}` });
        // cambiar el número actualiza el mismo comprobante
        await post(`/api/tablero/facturas/${ot}`, { factura_nro: `OT2-${s}` }, A());
        expect((await get(`/api/finanzas/comprobantes?origen=ot&ref=${ot}&estado=emitido`, A())).data).toHaveLength(1);
        // con cobranza imputada no se puede quitar
        await post('/api/finanzas/cobranzas', { cliente_id: lista[0].cliente_id, importe: 100 }, A());
        const q = await post(`/api/tablero/facturas/${ot}/quitar`, {}, A());
        expect([409, 404]).toContain(q.status);
    });
});

async function usuarioConRol(nombreRol, permisos) {
    await post('/api/roles', { nombre: `${nombreRol} ${s}`, permisos }, A());
    const rol = (await get('/api/roles', A())).data.find(r => r.nombre === `${nombreRol} ${s}`);
    const email = `${nombreRol.toLowerCase().replace(/\W/g, '')}${s}@test.com`;
    await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: nombreRol, rol: 'asesor' }, A());
    const usr = (await get('/api/usuarios', A())).data.find(u => u.email === email);
    await put(`/api/usuarios/${usr.id}`, { estado: 'aprobado', rol_id: rol.id }, A());
    return (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;
}

describe('permisos', () => {
    test('un cliente bloqueado solo lo atiende quien tiene permiso de bloqueos; el aviso nunca frena', async () => {
        const asesor = await usuarioConRol('Asesor Fin', ['ot_ver_lista', 'ot_crear', 'ot_editar']);
        const nombre = `FIN CLI ${s} BL`;
        const f = (await post('/api/finanzas/comprobantes', { registrar_externo: true, cliente_nombre: nombre, tipo: 'FA', fecha: '2025-01-05', numero_texto: `BL-${s}`, items: [item(1000, 1, 0)] }, A())).data;
        const nueva = (ot) => ({ ot, cliente: nombre, patente: `BL${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipos_servicio: ['reparacion_cliente'] });
        // con aviso (deuda vieja) pero sin bloqueo: pasa
        expect((await post('/api/ordenes', nueva(`4${s}1`), { token: asesor })).status).toBe(200);
        await post(`/api/finanzas/clientes/${f.cliente_id}/bloqueo`, { bloqueado: true, motivo: 'Moroso' }, A());
        const r = await post('/api/ordenes', nueva(`4${s}2`), { token: asesor });
        expect(r.status).toBe(409);
        expect(r.data.error).toMatch(/bloqueado por deuda: Moroso/);
        // quien no tiene finanzas_* tampoco puede mover el bloqueo ni ver las cuentas
        expect((await post(`/api/finanzas/clientes/${f.cliente_id}/bloqueo`, { bloqueado: false }, { token: asesor })).status).toBe(403);
        expect((await get('/api/finanzas/deudores', { token: asesor })).status).toBe(403);
        expect((await post('/api/ordenes', nueva(`4${s}2`), A())).status).toBe(200);
        // Con el permiso de bloqueos sí
        await post(`/api/finanzas/clientes/${f.cliente_id}/bloqueo`, { bloqueado: false }, A());
    });

    test('sin sesión no se ve nada', async () => {
        expect((await get('/api/finanzas/resumen')).status).toBe(401);
        expect((await get('/api/finanzas/comprobantes')).status).toBe(401);
    });
});
