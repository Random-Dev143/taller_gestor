'use strict';
// Presupuestos sin turno: renglones, totales sin IVA por tipo, versiones, estados y generación del turno.
const { get, post, put, loginAdmin } = require('./helpers/api');

let token;
const sufijo = Date.now().toString().slice(-5);
const base = (extra = {}) => ({
    cliente: 'petrolera test ' + sufijo, cuit: '30-54529098-3', domicilio: 'Av. Alvear 1099', contacto_nombre: 'Sergio', telefono: '02625-437295',
    unidad: 'IVECO TECTOR', patente: 'pj' + sufijo, descripcion: 'SUSTITUCIÓN DE COMPRESOR', cond_venta: 'contado',
    fecha: '2026-11-13',
    items: [
        { tipo: 'repuesto', cantidad: 1, detalle: 'COMPRESOR', precio_unitario: 625000 },
        { tipo: 'repuesto', cantidad: 1, detalle: 'FILTRO SECADOR', precio_unitario: 49000 },
        { tipo: 'mano_obra', cantidad: 6, detalle: 'SUSTITUCIÓN DE COMPRESOR', precio_unitario: 56000 },
        { tipo: 'cargo_directo', cantidad: 1, detalle: 'RECTIFICADO', precio_unitario: 10000 }
    ], ...extra
});

beforeAll(async () => { token = await loginAdmin(); });

test('se carga sin turno, calcula totales por tipo y valida', async () => {
    const r = await post('/api/presupuestos', base(), { token });
    expect(r.status).toBe(200);
    expect(r.data.monto_total).toBe(625000 + 49000 + 336000 + 10000);
    const p = (await get(`/api/presupuestos/${r.data.id}`, { token })).data;
    expect(p).toMatchObject({ monto_repuestos: 674000, monto_mano_obra: 336000, monto_cargos_directos: 10000, estado: 'solicitado', version: 1, valido_hasta: '2026-11-20' });
    expect(p.codigo).toMatch(/^\d{8}-1$/);
    expect(p.cliente).toBe(('PETROLERA TEST ' + sufijo));
    expect(p.items).toHaveLength(4);
    expect((await post('/api/presupuestos', base({ items: [] }), { token })).status).toBe(400);
    expect((await post('/api/presupuestos', base({ items: [{ detalle: 'x', cantidad: 0, precio_unitario: 1 }] }), { token })).status).toBe(400);
    const lista = (await get(`/api/presupuestos?q=${sufijo}`, { token })).data;
    expect(lista.some(x => x.id === r.data.id)).toBe(true);
});

test('versiones, estados y turno desde el presupuesto', async () => {
    const id = (await post('/api/presupuestos', base(), { token })).data.id;
    expect((await put(`/api/presupuestos/${id}`, { items: [{ tipo: 'mano_obra', cantidad: 2, detalle: 'X', precio_unitario: 100 }] }, { token })).data.monto_total).toBe(200);
    expect((await post(`/api/presupuestos/${id}/estado`, { estado: 'enviado' }, { token })).status).toBe(200);
    expect((await post(`/api/presupuestos/${id}/turno`, { fecha_hora: '2027-03-01T10:00' }, { token })).status).toBe(409);   // todavía no aprobó
    expect((await post(`/api/presupuestos/${id}/estado`, { estado: 'aprobado_parcial', monto_aprobado: 999 }, { token })).status).toBe(400);
    expect((await post(`/api/presupuestos/${id}/estado`, { estado: 'aprobado_parcial', monto_aprobado: 150 }, { token })).status).toBe(200);
    expect((await put(`/api/presupuestos/${id}`, { descripcion: 'cambio' }, { token })).status).toBe(409);                    // cerrado
    const v2 = await post(`/api/presupuestos/${id}/version`, {}, { token });
    expect(v2.data.codigo).toMatch(/-2$/);
    expect((await get(`/api/presupuestos/${v2.data.id}`, { token })).data.versiones).toHaveLength(2);
    const t = await post(`/api/presupuestos/${id}/turno`, { fecha_hora: '2027-03-01T10:00' }, { token });
    expect(t.status).toBe(200);
    expect((await get(`/api/presupuestos/${id}`, { token })).data.turno_id).toBe(t.data.turno_id);
    expect((await post(`/api/presupuestos/${id}/turno`, { fecha_hora: '2027-03-02T10:00' }, { token })).status).toBe(409);
    const rz = await post(`/api/presupuestos/${v2.data.id}/estado`, { estado: 'rechazado' }, { token });
    expect(rz.status).toBe(400);                                                                                               // pide motivo
    expect((await get('/api/presupuestos/resumen', { token })).data.solicitado.n).toBeGreaterThan(0);
});

test('el cliente y la unidad se crean si no existen y el buscador los encuentra', async () => {
    const nombre = 'Cliente Nuevo ' + sufijo, pat = 'ZZ' + sufijo;
    expect((await get(`/api/presupuestos/clientes/buscar?q=${encodeURIComponent(nombre)}`, { token })).data).toHaveLength(0);
    const r = await post('/api/presupuestos', base({ cliente: nombre, patente: pat.slice(0, 2) + '-' + pat.slice(2), cuit: '20-11111111-2', domicilio: 'Calle 1' }), { token });
    expect(r.data).toMatchObject({ cliente_creado: true, unidad_creada: true });
    const porNombre = (await get(`/api/presupuestos/clientes/buscar?q=${encodeURIComponent('cliente nuevo ' + sufijo)}`, { token })).data;
    expect(porNombre[0]).toMatchObject({ nombre: nombre.toUpperCase(), cuit: '20-11111111-2', domicilio: 'Calle 1' });
    expect(porNombre[0].unidades[0]).toMatchObject({ patente: pat, unidad: 'IVECO TECTOR' });
    expect(porNombre[0]).toMatchObject({ ing_brutos: '', cond_venta: 'contado' });
    expect((await get(`/api/presupuestos/clientes/buscar?q=${pat}`, { token })).data.some(c => c.nombre === nombre.toUpperCase())).toBe(true);
    expect((await get(`/api/presupuestos/clientes/buscar?q=20-11111111`, { token })).data).toHaveLength(1);
    const otra = await post('/api/presupuestos', base({ cliente: nombre, patente: pat }), { token });          // ya existen: no se duplican
    expect(otra.data).toMatchObject({ cliente_creado: false, unidad_creada: false });
});

test('Clientes y unidades guarda domicilio, Ing. Brutos y condición de venta', async () => {
    const nombre = 'Fiscal ' + sufijo, pat = 'FS' + sufijo;
    expect((await post('/api/unidades', { patente: pat, cliente: nombre, unidad: 'IVECO', domicilio: 'Ruta 7 km 3', ing_brutos: '901-123', cond_venta: 'cta_cte' }, { token })).status).toBe(200);
    const lista = (await get('/api/unidades', { token })).data.find(u => u.patente === pat);
    expect(lista).toMatchObject({ cliente_domicilio: 'Ruta 7 km 3', cliente_ing_brutos: '901-123', cliente_cond_venta: 'cta_cte' });
    expect((await post('/api/unidades', { patente: pat + 'X', cliente: nombre, unidad: 'IVECO', cond_venta: 'rara' }, { token })).status).toBe(400);
    const b = (await get(`/api/presupuestos/clientes/buscar?q=${pat}`, { token })).data[0];
    expect(b).toMatchObject({ domicilio: 'Ruta 7 km 3', cond_venta: 'cta_cte' });
});

test('el buscador completa teléfono y correo del contacto con lo que tenga en otras unidades del mismo cliente', async () => {
    const nombre = 'Duenio ' + sufijo, p1 = 'DA' + sufijo, p2 = 'DB' + sufijo;
    expect((await post('/api/unidades', { patente: p1, cliente: nombre, unidad: 'TECTOR', contacto_nombre: 'Sr. Emanuel Curi', telefono: '2494 111222', correo: 'curi@ejemplo.com' }, { token })).status).toBe(200);
    expect((await post('/api/unidades', { patente: p2, cliente: nombre, unidad: 'DAILY', contacto_nombre: 'SR.  EMANUEL CURI' }, { token })).status).toBe(200);
    const c = (await get(`/api/presupuestos/clientes/buscar?q=${p2}`, { token })).data.find(x => x.nombre === nombre.toUpperCase());
    expect(c).toMatchObject({ contacto_nombre: expect.stringMatching(/CURI/i), telefono: '2494 111222', correo: 'curi@ejemplo.com' });
    const u2 = c.unidades.find(u => u.patente === p2.toUpperCase());
    expect(u2).toMatchObject({ telefono: '2494 111222', correo: 'curi@ejemplo.com' });
});

test('al presupuestar con una unidad existente se completan su teléfono y correo vacíos y el domicilio del cliente', async () => {
    const nombre = 'Guarda ' + sufijo, pat = 'GU' + sufijo;
    await post('/api/unidades', { patente: pat, cliente: nombre, unidad: 'DAILY' }, { token });
    const r = await post('/api/presupuestos', { cliente: nombre, patente: pat, unidad: 'DAILY', contacto_nombre: 'Ana', telefono: '555', correo: 'ana@x.com', domicilio: 'Calle 1', items: [{ tipo: 'repuesto', cantidad: 1, detalle: 'x', precio_unitario: 10 }] }, { token });
    expect(r.status).toBe(200);
    const b = (await get(`/api/presupuestos/clientes/buscar?q=${pat}`, { token })).data.find(x => x.nombre === nombre.toUpperCase());
    expect(b).toMatchObject({ domicilio: 'Calle 1', telefono: '555', correo: 'ana@x.com' });
    expect(b.unidades[0]).toMatchObject({ telefono: '555', correo: 'ana@x.com', contacto_nombre: 'Ana' });
});
