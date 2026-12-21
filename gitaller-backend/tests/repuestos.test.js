'use strict';
// Repuestos: catálogo, buscador, stock FIFO y el flujo solicitar (asesor/jefe) -> confirmar (repuestos).
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin, asesor, panol, sinPermiso;
let ots = 0;
const nuevaOt = () => `4${s}${++ots}`;       // OT únicas por corrida, sin chocar con otros tests

async function usuarioConRol(nombreRol, permisos, nombre) {
    await post('/api/roles', { nombre: `${nombreRol} ${s}`, permisos }, { token: admin });
    const rol = (await get('/api/roles', { token: admin })).data.find(r => r.nombre === `${nombreRol} ${s}`);
    const email = `${nombreRol.toLowerCase().replace(/\W/g, '')}${s}@test.com`;
    await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: nombre, rol: 'asesor' }, { token: admin });
    const usr = (await get('/api/usuarios', { token: admin })).data.find(u => u.email === email);
    await put(`/api/usuarios/${usr.id}`, { estado: 'aprobado', rol_id: rol.id }, { token: admin });
    const r = await post('/api/auth/login', { email, password: 'clave1234' });
    expect(r.status).toBe(200);
    return r.data.token;
}

async function crearOt({ garantia = false, montoRepuestos } = {}) {
    const ot = nuevaOt();
    const r = await post('/api/ordenes', { ot, cliente: `CLI REP ${s}`, patente: `R${ot}`, unidad: 'Daily', asesor_legajo: 'ADMIN', es_garantia: garantia, monto_repuestos: montoRepuestos }, { token: admin });
    expect(r.status).toBe(200);
    return ot;
}

const pieza = async (extra = {}, token = admin) => {
    const n = Math.floor(Math.random() * 1e6);
    const r = await post('/api/repuestos/piezas', { np: `NP-${s}-${n}`, descripcion: 'Filtro de aceite', margen_ganancia: 50, ...extra }, { token });
    expect(r.status).toBe(200);
    return r.data;
};
const ingreso = (id, body, token = panol) => post(`/api/repuestos/piezas/${id}/ingreso`, body, { token });
const solicitar = (ot, body, token = asesor) => post(`/api/repuestos/ot/${ot}/solicitar`, body, { token });
const confirmar = (id, body = {}, token = panol) => post(`/api/repuestos/cargos/${id}/confirmar`, body, { token });
const stockDe = async (id) => (await get(`/api/repuestos/piezas/${id}`, { token: admin })).data.stock_actual;
const montos = async (ot) => { const o = (await get(`/api/ordenes/${ot}`, { token: admin })).data; return { rep: o.monto_repuestos, gar: o.monto_repuestos_garantia }; };

const ajustes = (body) => put('/api/configuracion/modulos', body, { token: admin });

beforeAll(async () => {
    admin = await loginAdmin();
    // El módulo viene apagado y sin control de stock: estas pruebas ejercitan el flujo completo.
    await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: true });
    asesor = await usuarioConRol('Asesor Rep', ['ot_ver_lista', 'repuesto_ver', 'repuesto_solicitar'], 'Ana Asesora');
    panol = await usuarioConRol('Panol Rep', ['repuesto_ver', 'repuesto_gestionar', 'repuesto_confirmar'], 'Pedro Pañol');
    sinPermiso = await usuarioConRol('Solo OT', ['ot_ver_lista'], 'Sin Permiso');
});

afterAll(async () => { await ajustes({ repuestos_modo: 'apagado', repuestos_control_stock: false }); });

describe('catálogo y buscador', () => {
    let a, b, c;
    beforeAll(async () => {
        a = await pieza({ np: `5801-123.${s}`, descripcion: 'Filtro de aceite motor Cursor', marca: 'Iveco' });
        b = await pieza({ np: `5801-999.${s}`, descripcion: 'Filtro de combustible', marca: 'Iveco' });
        c = await pieza({ np: `ZZ-${s}-C`, descripcion: 'Junta de tapa de válvulas 100% original', marca: 'Otra', categoria: 'Motor' });
    });

    test('alta: calcula el precio de venta desde costo y margen', async () => {
        const p = await pieza({ costo_actual: 200, margen_ganancia: 50 });
        expect(p.precio_venta_actual).toBe(300);
        expect(p.stock_actual).toBe(0);
    });

    test('NP duplicado (aun escrito distinto, con guiones o espacios) -> 409', async () => {
        const r = await post('/api/repuestos/piezas', { np: `5801 123 ${s}`, descripcion: 'Otra' }, { token: admin });
        expect(r.status).toBe(409);
    });

    test('faltan NP o descripción -> 400', async () => {
        expect((await post('/api/repuestos/piezas', { np: '', descripcion: 'x' }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/piezas', { np: `Q-${s}`, descripcion: '' }, { token: admin })).status).toBe(400);
    });

    test('buscar por código: con o sin guiones/puntos/espacios da la misma pieza, y la exacta va primera', async () => {
        for (const q of [`5801-123.${s}`, `5801123${s}`, `5801 123 ${s}`, `5801-123-${s}`, `5801.123.${s}`, `5801123${s}`.toLowerCase()]) {
            const r = await get(`/api/repuestos/buscar?q=${encodeURIComponent(q)}`, { token: asesor });
            expect(r.status).toBe(200);
            expect(r.data[0].id).toBe(a.id);
        }
    });

    test('buscar por palabra clave: sin tildes ni mayúsculas, y varias palabras se combinan (todas deben estar)', async () => {
        const r1 = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('FILTRO ACEITE')}`, { token: asesor })).data.map(x => x.id);
        expect(r1).toContain(a.id); expect(r1).not.toContain(b.id);
        const r2 = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('valvulas')}`, { token: asesor })).data.map(x => x.id);
        expect(r2).toContain(c.id);                      // la pieza dice "válvulas"
        const r3 = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('filtro cursor')}`, { token: asesor })).data.map(x => x.id);
        expect(r3).toEqual([a.id]);
    });

    test('buscar por marca y categoría', async () => {
        const r = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('otra motor')}`, { token: asesor })).data.map(x => x.id);
        expect(r).toContain(c.id);
    });

    test('los comodines de LIKE (% y _) se buscan literalmente, no como comodín', async () => {
        const r = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('100%')}`, { token: asesor })).data.map(x => x.id);
        expect(r).toEqual([c.id]);
        const r2 = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('%')}`, { token: asesor })).data;
        expect(r2.every(x => `${x.np} ${x.descripcion} ${x.marca}`.includes('%'))).toBe(true);
    });

    test('con_stock=1 deja solo las que tienen existencias; respeta el límite', async () => {
        await ingreso(b.id, { cantidad: 2, costo_unitario: 10 });
        const r = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('filtro')}&con_stock=1`, { token: asesor })).data.map(x => x.id);
        expect(r).toContain(b.id); expect(r).not.toContain(a.id);
        expect((await get(`/api/repuestos/buscar?q=${encodeURIComponent('filtro')}&limite=1`, { token: asesor })).data.length).toBe(1);
    });

    test('una pieza inactiva no aparece en el buscador (ni se puede pedir)', async () => {
        const p = await pieza({ descripcion: 'Pieza fuera de catálogo ' + s });
        await put(`/api/repuestos/piezas/${p.id}`, { estado: 'Inactivo' }, { token: admin });
        const r = (await get(`/api/repuestos/buscar?q=${encodeURIComponent('fuera de catalogo ' + s)}`, { token: asesor })).data;
        expect(r).toEqual([]);
        const ot = await crearOt();
        expect((await solicitar(ot, { catalogo_id: p.id, cantidad: 1 })).status).toBe(409);
    });

    test('al editar la pieza se actualiza la búsqueda', async () => {
        const p = await pieza({ descripcion: 'Rulemán delantero' });
        await put(`/api/repuestos/piezas/${p.id}`, { descripcion: 'Bulón trasero ' + s }, { token: admin });
        expect((await get(`/api/repuestos/buscar?q=${encodeURIComponent('rulemán')}`, { token: asesor })).data.map(x => x.id)).not.toContain(p.id);
        expect((await get(`/api/repuestos/buscar?q=${encodeURIComponent('bulon ' + s)}`, { token: asesor })).data.map(x => x.id)).toContain(p.id);
    });
});

describe('permisos', () => {
    test('sin permisos de repuestos no se ve nada', async () => {
        expect((await get('/api/repuestos/buscar?q=a', { token: sinPermiso })).status).toBe(403);
        expect((await get('/api/repuestos/pendientes/resumen', { token: sinPermiso })).status).toBe(403);
    });
    test('el asesor busca y pide, pero no administra el catálogo ni confirma', async () => {
        expect((await get('/api/repuestos/buscar?q=a', { token: asesor })).status).toBe(200);
        expect((await post('/api/repuestos/piezas', { np: `X-${s}`, descripcion: 'x' }, { token: asesor })).status).toBe(403);
        expect((await get('/api/repuestos/pendientes', { token: asesor })).status).toBe(403);
        expect((await post('/api/repuestos/cargos/1/confirmar', {}, { token: asesor })).status).toBe(403);
    });
    test('repuestos no puede pedir piezas a una OT (solo asesor / jefe de taller)', async () => {
        const ot = await crearOt(); const p = await pieza();
        expect((await solicitar(ot, { catalogo_id: p.id, cantidad: 1 }, panol)).status).toBe(403);
    });
});

describe('ingreso de mercadería y stock', () => {
    test('Ingreso_Compra funciona (en la rama vieja daba CHECK constraint) y queda a nombre de quien lo hizo', async () => {
        const p = await pieza();
        const r = await ingreso(p.id, { cantidad: 10, costo_unitario: 100, tipo: 'Ingreso_Compra', referencia: 'Factura 0001-123' });
        expect(r.status).toBe(200);
        expect(r.data.stock_actual).toBe(10);
        expect(r.data.costo_actual).toBe(100);
        expect(r.data.precio_venta_actual).toBe(150);           // margen 50 %
        const k = (await get(`/api/repuestos/piezas/${p.id}/kardex`, { token: panol })).data;
        expect(k[0]).toMatchObject({ tipo_movimiento: 'Ingreso_Compra', cantidad: 10, saldo_stock: 10, usuario_nombre: 'Pedro Pañol', referencia: 'Factura 0001-123' });
        expect(k[0].legajo_usuario).not.toBe('ADMIN');
    });
    test('cantidad <= 0, tipo inválido y ajuste sin motivo -> 400', async () => {
        const p = await pieza();
        expect((await ingreso(p.id, { cantidad: 0, costo_unitario: 1 })).status).toBe(400);
        expect((await ingreso(p.id, { cantidad: -3, costo_unitario: 1 })).status).toBe(400);
        expect((await ingreso(p.id, { cantidad: 1, costo_unitario: 1, tipo: 'Salida_OT' })).status).toBe(400);
        expect((await ingreso(p.id, { cantidad: 1, costo_unitario: 1, tipo: 'Ajuste_Positivo' })).status).toBe(400);
        expect((await ingreso(p.id, { cantidad: 1, costo_unitario: 1, tipo: 'Ajuste_Positivo', motivo: 'Inventario' })).status).toBe(200);
        expect(await stockDe(p.id)).toBe(1);
    });
    test('ajuste negativo: pide motivo, no baja de lo que hay y descuenta por FIFO', async () => {
        const p = await pieza();
        await ingreso(p.id, { cantidad: 3, costo_unitario: 10 });
        const r0 = await post(`/api/repuestos/piezas/${p.id}/ajuste-negativo`, { cantidad: 1 }, { token: panol });
        expect(r0.status).toBe(400);
        expect((await post(`/api/repuestos/piezas/${p.id}/ajuste-negativo`, { cantidad: 9, motivo: 'Rotura' }, { token: panol })).status).toBe(409);
        const r = await post(`/api/repuestos/piezas/${p.id}/ajuste-negativo`, { cantidad: 2, motivo: 'Rotura en depósito' }, { token: panol });
        expect(r.status).toBe(200); expect(r.data.stock_actual).toBe(1);
        const k = (await get(`/api/repuestos/piezas/${p.id}/kardex`, { token: panol })).data;
        expect(k[0]).toMatchObject({ tipo_movimiento: 'Ajuste_Negativo', cantidad: 2, saldo_stock: 1, motivo: 'Rotura en depósito' });
    });
    test('stock bajo: lista las piezas en o debajo de su mínimo', async () => {
        const p = await pieza({ stock_minimo: 5 });
        await ingreso(p.id, { cantidad: 2, costo_unitario: 1 });
        expect((await get('/api/repuestos/stock-bajo', { token: panol })).data.map(x => x.id)).toContain(p.id);
    });
});

describe('pedido y confirmación de repuestos en una OT', () => {
    test('el asesor pide: queda "solicitado", a su nombre, y NO toca el stock ni el monto de la OT', async () => {
        const ot = await crearOt(); const p = await pieza(); await ingreso(p.id, { cantidad: 5, costo_unitario: 100 });
        const r = await solicitar(ot, { catalogo_id: p.id, cantidad: 2, nota: 'Para el service' });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ estado: 'solicitado', cantidad: 2, cantidad_entregada: 0, solicitado_por: 'Ana Asesora', nota: 'Para el service', venta_total: 0 });
        expect(await stockDe(p.id)).toBe(5);
        expect(await montos(ot)).toEqual({ rep: 0, gar: 0 });
    });

    test('validaciones del pedido: cantidad, pieza, OT inexistente, OT finalizada, actividad ajena', async () => {
        const ot = await crearOt(); const p = await pieza();
        expect((await solicitar(ot, { catalogo_id: p.id, cantidad: 0 })).status).toBe(400);
        expect((await solicitar(ot, { catalogo_id: p.id, cantidad: -1 })).status).toBe(400);
        expect((await solicitar(ot, { cantidad: 1 })).status).toBe(400);
        expect((await solicitar(ot, { catalogo_id: 99999999, cantidad: 1 })).status).toBe(400);
        expect((await solicitar('NOEXISTE', { catalogo_id: p.id, cantidad: 1 })).status).toBe(404);
        expect((await solicitar(ot, { catalogo_id: p.id, cantidad: 1, actividad_id: 99999999 })).status).toBe(400);
        await put(`/api/ordenes/${ot}/estado`, { estado: 'Finalizada' }, { token: admin });
        expect((await solicitar(ot, { catalogo_id: p.id, cantidad: 1 })).status).toBe(409);
    });

    test('repuestos confirma todo: sale del stock, queda "entregado" a su nombre y suma al monto de la OT', async () => {
        const ot = await crearOt(); const p = await pieza({ costo_actual: 0 });
        await ingreso(p.id, { cantidad: 5, costo_unitario: 100 });            // precio de venta 150
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 2 })).data;
        const r = await confirmar(c.id);
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ estado: 'entregado', cantidad_entregada: 2, venta_total: 300, costo_interno_total: 200, confirmado_por: 'Pedro Pañol' });
        expect(await stockDe(p.id)).toBe(3);
        expect(await montos(ot)).toEqual({ rep: 300, gar: 0 });
        const k = (await get(`/api/repuestos/piezas/${p.id}/kardex`, { token: panol })).data;
        expect(k[0]).toMatchObject({ tipo_movimiento: 'Salida_OT', cantidad: 2, saldo_stock: 3, usuario_nombre: 'Pedro Pañol', cargo_id: c.id, referencia: `OT ${ot}` });
        expect((await confirmar(c.id)).status).toBe(409);                      // no se confirma dos veces
    });

    test('FIFO: consume primero el lote más viejo y, si hace falta, sigue con el siguiente', async () => {
        const ot = await crearOt(); const p = await pieza({ margen_ganancia: 100 });
        await ingreso(p.id, { cantidad: 3, costo_unitario: 100 });
        await ingreso(p.id, { cantidad: 3, costo_unitario: 200 });            // precio de venta pasa a 400 (margen 100 %)
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 4 })).data;
        const r = await confirmar(c.id);
        expect(r.data.costo_interno_total).toBe(3 * 100 + 1 * 200);
        expect(r.data.venta_total).toBe(4 * 400);
        const k = (await get(`/api/repuestos/piezas/${p.id}/kardex`, { token: panol })).data.filter(m => m.tipo_movimiento === 'Salida_OT');
        expect(k.map(m => [m.cantidad, m.costo_unitario]).sort()).toEqual([[1, 200], [3, 100]]);
        expect(await stockDe(p.id)).toBe(2);
    });

    test('entrega parcial: queda "parcial" y se completa después; el monto sigue lo entregado', async () => {
        const ot = await crearOt(); const p = await pieza();
        await ingreso(p.id, { cantidad: 10, costo_unitario: 100 });           // precio 150
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 4 })).data;
        const r1 = await confirmar(c.id, { cantidad: 1 });
        expect(r1.data).toMatchObject({ estado: 'parcial', cantidad_entregada: 1, venta_total: 150 });
        expect(await montos(ot)).toEqual({ rep: 150, gar: 0 });
        expect((await confirmar(c.id, { cantidad: 4 })).status).toBe(400);    // solo faltan 3
        expect((await confirmar(c.id, { cantidad: 0 })).status).toBe(400);
        const r2 = await confirmar(c.id);                                       // el resto
        expect(r2.data).toMatchObject({ estado: 'entregado', cantidad_entregada: 4, venta_total: 600 });
        expect(await montos(ot)).toEqual({ rep: 600, gar: 0 });
        expect(await stockDe(p.id)).toBe(6);
    });

    test('stock insuficiente -> 409 y no se mueve nada (ni stock ni estado ni monto)', async () => {
        const ot = await crearOt(); const p = await pieza();
        await ingreso(p.id, { cantidad: 1, costo_unitario: 100 });
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 3 })).data;
        const r = await confirmar(c.id);
        expect(r.status).toBe(409); expect(r.data.error).toMatch(/Stock insuficiente/);
        expect(await stockDe(p.id)).toBe(1);
        expect((await get(`/api/repuestos/ot/${ot}`, { token: asesor })).data.cargos[0].estado).toBe('solicitado');
        expect(await montos(ot)).toEqual({ rep: 0, gar: 0 });
        // con entrega parcial de lo que hay sí se puede
        expect((await confirmar(c.id, { cantidad: 1 })).data.estado).toBe('parcial');
    });

    test('garantía: un cargo de OT en garantía suma al monto de repuestos de garantía, no al facturable', async () => {
        const ot = await crearOt({ garantia: true }); const p = await pieza();
        await ingreso(p.id, { cantidad: 2, costo_unitario: 100 });
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 1 })).data;
        expect(c.es_garantia).toBe(1);
        await confirmar(c.id);
        expect(await montos(ot)).toEqual({ rep: 0, gar: 150 });
    });

    test('se puede marcar un cargo como garantía en una OT que no lo es', async () => {
        const ot = await crearOt(); const p = await pieza();
        await ingreso(p.id, { cantidad: 2, costo_unitario: 100 });
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 1, es_garantia: true })).data;
        await confirmar(c.id);
        expect(await montos(ot)).toEqual({ rep: 0, gar: 150 });
    });

    test('el monto de repuestos tipeado a mano se respeta: los cargos se suman encima y al anular vuelve al manual', async () => {
        const ot = await crearOt({ montoRepuestos: 1000 }); const p = await pieza();
        await ingreso(p.id, { cantidad: 3, costo_unitario: 100 });
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 2 })).data;
        await confirmar(c.id);
        expect(await montos(ot)).toEqual({ rep: 1300, gar: 0 });
        await put(`/api/ordenes/${ot}`, { monto_repuestos: 1500 }, { token: admin });   // alguien lo corrige a mano
        const c2 = (await solicitar(ot, { catalogo_id: p.id, cantidad: 1 })).data;
        await confirmar(c2.id);
        expect(await montos(ot)).toEqual({ rep: 1650, gar: 0 });
        await post(`/api/repuestos/cargos/${c.id}/anular`, { motivo: 'Error de carga' }, { token: panol });
        expect(await montos(ot)).toEqual({ rep: 1350, gar: 0 });
    });
});

describe('rechazo y anulación', () => {
    test('rechazar exige motivo, no mueve stock y deja el pedido "rechazado"', async () => {
        const ot = await crearOt(); const p = await pieza(); await ingreso(p.id, { cantidad: 1, costo_unitario: 10 });
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 1 })).data;
        expect((await post(`/api/repuestos/cargos/${c.id}/rechazar`, {}, { token: panol })).status).toBe(400);
        const r = await post(`/api/repuestos/cargos/${c.id}/rechazar`, { motivo: 'Discontinuado' }, { token: panol });
        expect(r.data).toMatchObject({ estado: 'rechazado', motivo_cierre: 'Discontinuado', cerrado_por: 'Pedro Pañol' });
        expect(await stockDe(p.id)).toBe(1);
        expect((await confirmar(c.id)).status).toBe(409);
    });

    test('rechazar un pedido ya entregado en parte cierra el faltante y conserva lo entregado', async () => {
        const ot = await crearOt(); const p = await pieza(); await ingreso(p.id, { cantidad: 10, costo_unitario: 100 });
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 5 })).data;
        await confirmar(c.id, { cantidad: 2 });
        const r = await post(`/api/repuestos/cargos/${c.id}/rechazar`, { motivo: 'Sin más stock' }, { token: panol });
        expect(r.data).toMatchObject({ estado: 'entregado', cantidad: 2, cantidad_entregada: 2 });
        expect(r.data.motivo_cierre).toMatch(/Faltante sin entregar \(3 de 5\)/);
        expect(await montos(ot)).toEqual({ rep: 300, gar: 0 });
    });

    test('anular un pedido sin entregar: lo puede hacer quien lo pidió; otro asesor no', async () => {
        const ot = await crearOt(); const p = await pieza();
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 1 })).data;
        const otro = await usuarioConRol('Otro Asesor', ['repuesto_solicitar', 'repuesto_ver'], 'Otro Asesor');
        expect((await post(`/api/repuestos/cargos/${c.id}/anular`, { motivo: 'x' }, { token: otro })).status).toBe(403);
        expect((await post(`/api/repuestos/cargos/${c.id}/anular`, {}, { token: asesor })).status).toBe(400);   // sin motivo
        const r = await post(`/api/repuestos/cargos/${c.id}/anular`, { motivo: 'Me equivoqué de OT' }, { token: asesor });
        expect(r.data).toMatchObject({ estado: 'anulado', motivo_cierre: 'Me equivoqué de OT', cerrado_por: 'Ana Asesora' });
    });

    test('anular una pieza ya entregada: solo repuestos; el stock vuelve al mismo lote con un reverso en el kardex', async () => {
        const ot = await crearOt(); const p = await pieza({ margen_ganancia: 100 });
        await ingreso(p.id, { cantidad: 2, costo_unitario: 100 });
        await ingreso(p.id, { cantidad: 2, costo_unitario: 300 });
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 3 })).data;
        await confirmar(c.id);                                                  // 2 del lote 1 + 1 del lote 2
        expect(await stockDe(p.id)).toBe(1);
        expect((await post(`/api/repuestos/cargos/${c.id}/anular`, { motivo: 'Mal pedido' }, { token: asesor })).status).toBe(403);
        const r = await post(`/api/repuestos/cargos/${c.id}/anular`, { motivo: 'La pieza no era esa' }, { token: panol });
        expect(r.status).toBe(200); expect(r.data.estado).toBe('anulado');
        expect(await stockDe(p.id)).toBe(4);
        expect(await montos(ot)).toEqual({ rep: 0, gar: 0 });
        const k = (await get(`/api/repuestos/piezas/${p.id}/kardex`, { token: panol })).data;
        const rev = k.filter(m => m.tipo_movimiento === 'Reverso_Salida_OT');
        expect(rev.map(m => [m.cantidad, m.costo_unitario]).sort()).toEqual([[1, 300], [2, 100]]);
        expect(rev.every(m => m.motivo === 'La pieza no era esa' && m.usuario_nombre === 'Pedro Pañol' && m.cargo_id === c.id)).toBe(true);
        expect(k.filter(m => m.tipo_movimiento === 'Salida_OT').length).toBe(2);         // las salidas originales siguen en el kardex
        // ya anulado: no se vuelve a anular ni a confirmar
        expect((await post(`/api/repuestos/cargos/${c.id}/anular`, { motivo: 'otra vez' }, { token: panol })).status).toBe(409);
        expect((await confirmar(c.id)).status).toBe(409);
        // y como el stock volvió a sus lotes, se puede volver a pedir y entregar las 4
        const c2 = (await solicitar(ot, { catalogo_id: p.id, cantidad: 4 })).data;
        expect((await confirmar(c2.id)).data.estado).toBe('entregado');
        expect(await stockDe(p.id)).toBe(0);
    });
});

describe('compras directas y servicios de terceros', () => {
    test('se piden con descripción, costo y precio de venta; no tocan stock y se confirman completos', async () => {
        const ot = await crearOt();
        const mal = await solicitar(ot, { tipo_cargo: 'Servicio_Tercero', descripcion_cargo: 'Rectificación de tapa', cantidad: 1 });
        expect(mal.status).toBe(400);                                           // faltan costo y venta
        const c = (await solicitar(ot, { tipo_cargo: 'Servicio_Tercero', descripcion_cargo: 'Rectificación de tapa', cantidad: 1, costo_interno_total: 8000, venta_total: 12000, nro_factura_tercero: 'A-0001-55' })).data;
        expect(c).toMatchObject({ estado: 'solicitado', tipo_cargo: 'Servicio_Tercero', catalogo_id: null });
        const r = await confirmar(c.id);
        expect(r.data).toMatchObject({ estado: 'entregado', costo_interno_total: 8000, venta_total: 12000 });
        expect(await montos(ot)).toEqual({ rep: 12000, gar: 0 });
    });
    test('no admiten entrega parcial', async () => {
        const ot = await crearOt();
        const c = (await solicitar(ot, { tipo_cargo: 'Compra_Directa', descripcion_cargo: 'Tornillos especiales', cantidad: 4, costo_interno_total: 400, venta_total: 800 })).data;
        expect((await confirmar(c.id, { cantidad: 2 })).status).toBe(400);
        expect((await confirmar(c.id)).data.venta_total).toBe(800);
    });
});

describe('cola de repuestos y vista por OT', () => {
    test('la cola muestra lo pendiente (con OT, unidad, quién pidió y stock), el resumen cuenta y lo atendido sale de la cola', async () => {
        const ot = await crearOt(); const p = await pieza(); await ingreso(p.id, { cantidad: 5, costo_unitario: 10 });
        const antes = (await get('/api/repuestos/pendientes/resumen', { token: asesor })).data;
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 2 })).data;
        const cola = (await get('/api/repuestos/pendientes', { token: panol })).data;
        const f = cola.find(x => x.id === c.id);
        expect(f).toMatchObject({ ot, solicitado_por: 'Ana Asesora', stock_actual: 5, estado: 'solicitado' });
        expect(f.unidad).toBeTruthy();
        expect((await get('/api/repuestos/pendientes/resumen', { token: asesor })).data.total).toBe(antes.total + 1);
        await confirmar(c.id);
        expect((await get('/api/repuestos/pendientes', { token: panol })).data.find(x => x.id === c.id)).toBeUndefined();
        expect((await get('/api/repuestos/pendientes/resumen', { token: asesor })).data.total).toBe(antes.total);
    });

    test('el detalle de la OT lista los cargos y sus totales (solo cuenta lo entregado, no lo anulado)', async () => {
        const ot = await crearOt(); const p = await pieza(); await ingreso(p.id, { cantidad: 9, costo_unitario: 100 });
        const a = (await solicitar(ot, { catalogo_id: p.id, cantidad: 2 })).data;
        const b = (await solicitar(ot, { catalogo_id: p.id, cantidad: 1 })).data;
        await solicitar(ot, { catalogo_id: p.id, cantidad: 1 });                     // queda pendiente
        await confirmar(a.id); await confirmar(b.id);
        await post(`/api/repuestos/cargos/${b.id}/anular`, { motivo: 'Error' }, { token: panol });
        const d = (await get(`/api/repuestos/ot/${ot}`, { token: asesor })).data;
        expect(d.cargos.map(x => x.estado)).toEqual(['entregado', 'anulado', 'solicitado']);
        expect(d.totales).toMatchObject({ pendientes: 1, venta: 300, costo: 200 });
    });

    test('un pedido puede vincularse a una actividad de la misma OT, pero no a la de otra', async () => {
        const ot = await crearOt(); const otra = await crearOt(); const p = await pieza();
        const alta = await post(`/api/actividades/orden/${ot}`, { descripcion: 'Cambio de filtros', tiempo_estimado: 1, legajos_mecanicos: ['ADMIN'] }, { token: admin });
        expect(alta.status).toBe(200);
        const actividades = (await get(`/api/ordenes/${ot}`, { token: admin })).data.actividades;
        expect(actividades).toHaveLength(1);
        const c = await solicitar(ot, { catalogo_id: p.id, cantidad: 1, actividad_id: actividades[0].id });
        expect(c.status).toBe(200);
        expect(c.data.actividad_descripcion).toBe('Cambio de filtros');
        expect((await solicitar(otra, { catalogo_id: p.id, cantidad: 1, actividad_id: actividades[0].id })).status).toBe(400);
    });
});

describe('configuración del módulo: apagado, directo y sin control de stock', () => {
    let cargador;
    beforeAll(async () => {
        cargador = await usuarioConRol('Asesor Carga', ['ot_ver_lista', 'repuesto_ver', 'repuesto_solicitar', 'repuesto_cargar'], 'Carla Carga');
    });
    afterAll(async () => { await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: true }); });

    test('por defecto el módulo está apagado y sin stock; la configuración es pública y se cambia por partes', async () => {
        const cfg = (await get('/api/configuracion/modulos')).data;
        expect(['apagado', 'directo', 'con_confirmacion']).toContain(cfg.repuestos_modo);
        expect(typeof cfg.minutos_por_ut).toBe('number');
        expect((await ajustes({ repuestos_modo: 'quizas' })).status).toBe(400);
        expect((await ajustes({ minutos_por_ut: 0 })).status).toBe(400);
        const r = await ajustes({ repuestos_modo: 'apagado' });
        expect(r.status).toBe(200);
        expect(r.data.repuestos_control_stock).toBe(true);    // lo que no vino no se tocó
        expect((await put('/api/configuracion/modulos', { repuestos_modo: 'directo' }, { token: asesor })).status).toBe(403);
    });

    test('apagado: el taller funciona sin repuestos (el módulo no responde y no rompe nada más)', async () => {
        await ajustes({ repuestos_modo: 'apagado' });
        const r = await get('/api/repuestos/buscar?q=filtro', { token: admin });
        expect(r.status).toBe(409);
        expect((await post(`/api/repuestos/ot/${nuevaOt()}/solicitar`, {}, { token: asesor })).status).toBe(409);
        const ot = await crearOt();
        expect((await get(`/api/ordenes/${ot}`, { token: admin })).status).toBe(200);
    });

    test('sin control de stock: el catálogo se arma de a poco (alta con repuesto_cargar) y no hay ingresos ni ajustes', async () => {
        await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: false });
        const p = await pieza({ costo_actual: 100, margen_ganancia: 50 }, cargador);
        expect(p.precio_venta_actual).toBe(150);
        // quien solo busca/pide no puede dar de alta; quien carga no puede editar
        expect((await post('/api/repuestos/piezas', { np: `X-${s}`, descripcion: 'x' }, { token: asesor })).status).toBe(403);
        expect((await put(`/api/repuestos/piezas/${p.id}`, { descripcion: 'y' }, { token: cargador })).status).toBe(403);
        expect((await ingreso(p.id, { cantidad: 5 })).status).toBe(409);
        expect((await post(`/api/repuestos/piezas/${p.id}/ajuste-negativo`, { cantidad: 1, motivo: 'x' }, { token: panol })).status).toBe(409);
    });

    test('sin control de stock: confirmar registra lo usado sin tocar lotes ni kardex, y anular lo saca de la OT', async () => {
        await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: false });
        const ot = await crearOt(); const p = await pieza({ costo_actual: 100, margen_ganancia: 50 }, cargador);
        const c = (await solicitar(ot, { catalogo_id: p.id, cantidad: 2 })).data;
        const ok = await confirmar(c.id);
        expect(ok.status).toBe(200);
        expect(ok.data).toMatchObject({ estado: 'entregado', venta_total: 300, costo_interno_total: 200 });
        expect((await montos(ot)).rep).toBe(300);
        expect(await stockDe(p.id)).toBe(0);
        expect((await get(`/api/repuestos/piezas/${p.id}/kardex`, { token: admin })).data).toHaveLength(0);
        const an = await post(`/api/repuestos/cargos/${c.id}/anular`, { motivo: 'Error de carga' }, { token: panol });
        expect(an.status).toBe(200);
        expect((await montos(ot)).rep).toBe(0);
        expect(await stockDe(p.id)).toBe(0);
    });

    test('modo directo: lo que registra el asesor queda usado en el acto, sin paso de repuestos', async () => {
        await ajustes({ repuestos_modo: 'directo', repuestos_control_stock: false });
        const ot = await crearOt(); const p = await pieza({ costo_actual: 200, margen_ganancia: 50 }, cargador);
        const r = await solicitar(ot, { catalogo_id: p.id, cantidad: 1 }, cargador);
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ estado: 'entregado', venta_total: 300 });
        expect((await montos(ot)).rep).toBe(300);
        expect((await get('/api/repuestos/pendientes', { token: panol })).data.find(x => x.id === r.data.id)).toBeUndefined();
        // sigue exigiendo el permiso de pedir
        expect((await solicitar(ot, { catalogo_id: p.id, cantidad: 1 }, panol)).status).toBe(403);
        // y los gastos de terceros también quedan registrados en el acto
        const t = await solicitar(ot, { tipo_cargo: 'Servicio_Tercero', descripcion_cargo: 'Rectificación', cantidad: 1, costo_interno_total: 1000, venta_total: 1500 }, cargador);
        expect(t.data).toMatchObject({ estado: 'entregado', venta_total: 1500 });
        expect((await montos(ot)).rep).toBe(1800);
    });

    test('modo directo con control de stock: descuenta del stock y falla entero si no alcanza', async () => {
        await ajustes({ repuestos_modo: 'directo', repuestos_control_stock: true });
        const ot = await crearOt(); const p = await pieza({ costo_actual: 100 }, cargador);
        await ingreso(p.id, { cantidad: 2, costo_unitario: 100 });
        const faltante = await solicitar(ot, { catalogo_id: p.id, cantidad: 5 }, cargador);
        expect(faltante.status).toBe(409);
        expect((await get(`/api/repuestos/ot/${ot}`, { token: admin })).data.cargos).toHaveLength(0);   // no quedó un pedido a medias
        const ok = await solicitar(ot, { catalogo_id: p.id, cantidad: 2 }, cargador);
        expect(ok.status).toBe(200);
        expect(await stockDe(p.id)).toBe(0);
    });
});

describe('pedido en criollo (sin código) y código completado por repuestos', () => {
    beforeAll(async () => { await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: true }); });

    test('se pide en texto libre, no se puede entregar sin código y repuestos lo completa', async () => {
        const ot = await crearOt();
        const r = await solicitar(ot, { tipo_cargo: 'Catalogo', sin_codigo: true, descripcion_cargo: 'filtro de aceite del Daily', cantidad: 2, nota: 'urgente' });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ estado: 'solicitado', catalogo_id: null, descripcion_cargo: 'filtro de aceite del Daily' });
        // sin descripción no vale
        expect((await solicitar(ot, { tipo_cargo: 'Catalogo', sin_codigo: true, descripcion_cargo: '  ', cantidad: 1 })).status).toBe(400);
        // entregar sin código: bloqueado
        const e = await confirmar(r.data.id);
        expect(e.status).toBe(409);
        expect(e.data.error).toMatch(/c[oó]digo/i);
        // quien pidió no puede completarlo (es de repuestos)
        const p = await pieza({ descripcion: 'Filtro aceite Daily', costo_actual: 100 });
        expect((await post(`/api/repuestos/cargos/${r.data.id}/codigo`, { catalogo_id: p.id }, { token: asesor })).status).toBe(403);
        await ingreso(p.id, { cantidad: 5, costo_unitario: 100 });
        const c = await post(`/api/repuestos/cargos/${r.data.id}/codigo`, { catalogo_id: p.id, cantidad: 3 }, { token: panol });
        expect(c.status).toBe(200);
        expect(c.data).toMatchObject({ catalogo_id: p.id, np_referencia: p.np, cantidad: 3, descripcion_cargo: 'Filtro aceite Daily' });
        expect(c.data.nota).toContain('filtro de aceite del Daily');
        // ya con código no se vuelve a completar, y ahora sí se entrega
        expect((await post(`/api/repuestos/cargos/${r.data.id}/codigo`, { catalogo_id: p.id }, { token: panol })).status).toBe(409);
        const ok = await confirmar(r.data.id);
        expect(ok.status).toBe(200);
        expect(ok.data.estado).toBe('entregado');
        expect(await stockDe(p.id)).toBe(2);
    });

    test('en modo directo el pedido sin código queda pendiente (no se entrega solo) y se puede pedir bien con código', async () => {
        const cargador = await usuarioConRol('Directo Crio', ['repuesto_ver', 'repuesto_solicitar'], 'Dario Directo');
        await ajustes({ repuestos_modo: 'directo', repuestos_control_stock: false });
        try {
            const ot = await crearOt();
            const r = await solicitar(ot, { tipo_cargo: 'Catalogo', sin_codigo: true, descripcion_cargo: 'pastillas de freno', cantidad: 1 }, cargador);
            expect(r.status).toBe(200);
            expect(r.data.estado).toBe('solicitado');
            const p = await pieza({ costo_actual: 10 });
            const bien = await solicitar(ot, { catalogo_id: p.id, cantidad: 1 }, cargador);
            expect(bien.data.estado).toBe('entregado');
            const cola = (await get('/api/repuestos/pendientes', { token: panol })).data;
            expect(cola.some(c => c.id === r.data.id && !c.catalogo_id)).toBe(true);
        } finally { await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: true }); }
    });
});
