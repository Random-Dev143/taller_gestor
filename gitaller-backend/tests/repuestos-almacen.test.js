'use strict';
// Repuestos · escáner (códigos), ubicaciones configurables, recepción de mercadería e inventario físico.
const { get, post, put, del, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin, lector, sinPermiso;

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

let n = 0;
const pieza = async (extra = {}) => {
    const r = await post('/api/repuestos/piezas', { np: `AL-${s}-${++n}`, descripcion: 'Pieza de prueba', margen_ganancia: 50, costo_actual: 100, ...extra }, { token: admin });
    expect(r.status).toBe(200);
    return r.data;
};
const stockDe = async (id) => (await get(`/api/repuestos/piezas/${id}`, { token: admin })).data.stock_actual;
const ajustes = (b) => put('/api/configuracion/modulos', b, { token: admin });

beforeAll(async () => {
    admin = await loginAdmin();
    await ajustes({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: true });
    lector = await usuarioConRol('Lector Alm', ['repuesto_ver'], 'Lola Lectora');
    sinPermiso = await usuarioConRol('Sin Rep Alm', ['ot_ver_lista'], 'Sin Permiso');
});
afterAll(async () => { await ajustes({ repuestos_modo: 'apagado', repuestos_control_stock: false }); });

describe('códigos y escáner', () => {
    let p, q;
    beforeAll(async () => { p = await pieza({ np: `5801-777.${s}`, np_alternativo: `ALT-${s}-9` }); q = await pieza(); });

    test('el NP se resuelve sin importar guiones, puntos ni mayúsculas', async () => {
        for (const c of [`5801-777.${s}`, `5801777${s}`, `5801 777 ${s}`.toLowerCase()]) {
            const r = await get(`/api/repuestos/escaneo?codigo=${encodeURIComponent(c)}`, { token: admin });
            expect(r.status).toBe(200);
            expect(r.data.tipo).toBe('pieza');
            expect(r.data.pieza.id).toBe(p.id);
        }
    });

    test('resuelve por NP alternativo y por un código registrado', async () => {
        expect((await get(`/api/repuestos/escaneo?codigo=ALT-${s}-9`, { token: admin })).data.pieza.id).toBe(p.id);
        const ean = `779${s}1234`;
        const a = await post(`/api/repuestos/piezas/${q.id}/codigos`, { codigo: ean, tipo: 'fabrica' }, { token: admin });
        expect(a.status).toBe(200);
        expect(a.data).toHaveLength(1);
        expect((await get(`/api/repuestos/escaneo?codigo=${ean}`, { token: admin })).data.pieza.id).toBe(q.id);
    });

    test('un código desconocido no es error: devuelve tipo null', async () => {
        const r = await get('/api/repuestos/escaneo?codigo=NOEXISTE999', { token: admin });
        expect(r.status).toBe(200);
        expect(r.data.tipo).toBeNull();
        expect((await get('/api/repuestos/escaneo?codigo=', { token: admin })).status).toBe(400);
    });

    test('no se repite un código entre piezas ni se pisa un NP ajeno', async () => {
        const ean = `779${s}5555`;
        expect((await post(`/api/repuestos/piezas/${p.id}/codigos`, { codigo: ean }, { token: admin })).status).toBe(200);
        expect((await post(`/api/repuestos/piezas/${q.id}/codigos`, { codigo: ean }, { token: admin })).status).toBe(409);
        expect((await post(`/api/repuestos/piezas/${q.id}/codigos`, { codigo: p.np }, { token: admin })).status).toBe(409);
        expect((await post(`/api/repuestos/piezas/${q.id}/codigos`, { codigo: '  ' }, { token: admin })).status).toBe(400);
    });

    test('se puede quitar un código', async () => {
        const lista = (await get(`/api/repuestos/piezas/${q.id}/codigos`, { token: admin })).data;
        const r = await del(`/api/repuestos/codigos/${lista[0].id}`, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data).toHaveLength(0);
    });

    test('permisos: ver puede escanear pero no agregar códigos; sin permiso, nada', async () => {
        expect((await get(`/api/repuestos/escaneo?codigo=${p.np}`, { token: lector })).status).toBe(200);
        expect((await post(`/api/repuestos/piezas/${p.id}/codigos`, { codigo: 'XYZ123' }, { token: lector })).status).toBe(403);
        expect((await get(`/api/repuestos/escaneo?codigo=${p.np}`, { token: sinPermiso })).status).toBe(403);
    });
});

describe('ubicaciones configurables', () => {
    let est, dep, niveles;
    beforeAll(async () => { est = (await get('/api/repuestos/estructura', { token: admin })).data; dep = est.depositos[0]; niveles = est.niveles; });

    test('viene con un depósito y los niveles Fila, Estante y Posición', () => {
        expect(est.depositos.length).toBeGreaterThanOrEqual(1);
        expect(niveles.map(x => x.nombre)).toEqual(expect.arrayContaining(['Fila', 'Estante', 'Posición']));
    });

    test('crea una ubicación con etiqueta armada por los niveles', async () => {
        const [fila, estante, pos] = niveles;
        const r = await post('/api/repuestos/ubicaciones', { deposito_id: dep.id, valores: { [fila.id]: 'z', [estante.id]: '03', [pos.id]: '2' } }, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data.etiqueta).toBe('Z-3-2');
        expect((await post('/api/repuestos/ubicaciones', { deposito_id: dep.id, valores: { [fila.id]: 'Z', [estante.id]: '3', [pos.id]: '2' } }, { token: admin })).status).toBe(409);
    });

    test('valida el formato de cada nivel', async () => {
        const [fila, estante] = niveles;
        expect((await post('/api/repuestos/ubicaciones', { deposito_id: dep.id, valores: { [fila.id]: '7', [estante.id]: '1' } }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/ubicaciones', { deposito_id: dep.id, valores: { [fila.id]: 'A', [estante.id]: 'x' } }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/ubicaciones', { deposito_id: dep.id, valores: {} }, { token: admin })).status).toBe(400);
    });

    test('genera todas las combinaciones de unos rangos y saltea las que ya existen', async () => {
        const [fila, estante, pos] = niveles;
        const body = { deposito_id: dep.id, rangos: { [fila.id]: 'M-N', [estante.id]: '1-2', [pos.id]: '1,2,3' } };
        const r = await post('/api/repuestos/ubicaciones/generar', body, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data).toEqual({ creadas: 12, existentes: 0 });
        expect((await post('/api/repuestos/ubicaciones/generar', body, { token: admin })).data).toEqual({ creadas: 0, existentes: 12 });
        const lista = (await get(`/api/repuestos/ubicaciones?deposito_id=${dep.id}&q=M-1`, { token: admin })).data;
        expect(lista.map(u => u.etiqueta)).toEqual(expect.arrayContaining(['M-1-1', 'M-1-3']));
        expect((await post('/api/repuestos/ubicaciones/generar', { deposito_id: dep.id, rangos: { [fila.id]: 'A-Z', [estante.id]: '1-99', [pos.id]: '1-99' } }, { token: admin })).status).toBe(400);
    });

    test('asigna ubicaciones a una pieza y el texto de ubicación del catálogo sigue a la principal', async () => {
        const p = await pieza();
        const u = (await get(`/api/repuestos/ubicaciones?deposito_id=${dep.id}&q=M-2-3`, { token: admin })).data[0];
        const v = (await get(`/api/repuestos/ubicaciones?deposito_id=${dep.id}&q=N-1-1`, { token: admin })).data[0];
        const r = await put(`/api/repuestos/piezas/${p.id}/ubicaciones`, { ubicaciones: [{ ubicacion_id: u.id }, { ubicacion_id: v.id, principal: true }] }, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data.find(x => x.principal).etiqueta).toBe('N-1-1');
        expect((await get(`/api/repuestos/piezas/${p.id}`, { token: admin })).data.ubicacion_fisica).toBe('N-1-1');
        const enU = (await get(`/api/repuestos/ubicaciones/${v.id}/piezas`, { token: admin })).data;
        expect(enU.map(x => x.id)).toContain(p.id);
        // No se desactiva una ubicación con piezas
        expect((await put(`/api/repuestos/ubicaciones/${v.id}`, { activa: false }, { token: admin })).status).toBe(409);
        // Sacar las ubicaciones limpia el texto
        await put(`/api/repuestos/piezas/${p.id}/ubicaciones`, { ubicaciones: [] }, { token: admin });
        expect((await get(`/api/repuestos/piezas/${p.id}`, { token: admin })).data.ubicacion_fisica).toBeNull();
    });

    test('la etiqueta de una ubicación se escanea como UB-<id>', async () => {
        const u = (await get(`/api/repuestos/ubicaciones?deposito_id=${dep.id}&q=Z-3-2`, { token: admin })).data[0];
        const r = await get(`/api/repuestos/escaneo?codigo=UB-${u.id}`, { token: admin });
        expect(r.data.tipo).toBe('ubicacion');
        expect(r.data.ubicacion.etiqueta).toBe('Z-3-2');
    });

    test('con varios depósitos la ubicación del catálogo incluye el nombre del depósito', async () => {
        const d2 = (await post('/api/repuestos/depositos', { nombre: `Sucursal ${s}` }, { token: admin })).data.depositos.find(x => x.nombre === `Sucursal ${s}`);
        expect(d2).toBeTruthy();
        expect((await post('/api/repuestos/depositos', { nombre: `sucursal ${s}` }, { token: admin })).status).toBe(409);
        const [fila, estante, pos] = niveles;
        const u = (await post('/api/repuestos/ubicaciones', { deposito_id: d2.id, valores: { [fila.id]: 'A', [estante.id]: '1', [pos.id]: '1' } }, { token: admin })).data;
        const p = await pieza();
        await put(`/api/repuestos/piezas/${p.id}/ubicaciones`, { ubicaciones: [{ ubicacion_id: u.id }] }, { token: admin });
        expect((await get(`/api/repuestos/piezas/${p.id}`, { token: admin })).data.ubicacion_fisica).toBe(`Sucursal ${s} · A-1-1`);
        await put(`/api/repuestos/piezas/${p.id}/ubicaciones`, { ubicaciones: [] }, { token: admin });
        await put(`/api/repuestos/depositos/${d2.id}`, { activo: false }, { token: admin });
    });

    test('se pueden agregar niveles propios (p. ej. Pasillo) sin romper las etiquetas existentes', async () => {
        const r = await post('/api/repuestos/niveles', { nombre: `Pasillo ${s}`, formato: 'texto' }, { token: admin });
        expect(r.status).toBe(200);
        const nuevo = r.data.niveles.find(x => x.nombre === `Pasillo ${s}`);
        const u0 = (await get(`/api/repuestos/ubicaciones?deposito_id=${dep.id}&q=Z-3-2`, { token: admin })).data[0];
        expect(u0.etiqueta).toBe('Z-3-2');
        // el nivel nuevo queda al final de la etiqueta de las ubicaciones nuevas
        const [fila, estante, pos] = niveles;
        const u = await post('/api/repuestos/ubicaciones', { deposito_id: dep.id, valores: { [fila.id]: 'Y', [estante.id]: '1', [pos.id]: '1', [nuevo.id]: 'p9' } }, { token: admin });
        expect(u.data.etiqueta).toBe('Y-1-1-P9');
        // y se puede desactivar: las etiquetas se rearman
        await put(`/api/repuestos/niveles/${nuevo.id}`, { activo: false }, { token: admin });
        const u2 = (await get(`/api/repuestos/ubicaciones?deposito_id=${dep.id}&q=Y-1-1`, { token: admin })).data[0];
        expect(u2.etiqueta).toBe('Y-1-1');
    });

    test('solo gestionar modifica la estructura', async () => {
        expect((await post('/api/repuestos/depositos', { nombre: 'X' }, { token: lector })).status).toBe(403);
        expect((await get('/api/repuestos/estructura', { token: lector })).status).toBe(200);
    });
});

describe('formato de etiquetas', () => {
    test('valores por defecto, guardado y límites', async () => {
        const base = (await get('/api/repuestos/config-etiquetas', { token: admin })).data;
        expect(base.ancho_mm).toBe(50); expect(base.alto_mm).toBe(30); expect(base.campos.np).toBe(true);
        const r = await put('/api/repuestos/config-etiquetas', { ancho_mm: 100, alto_mm: 50, dpi: 300, salida: 'zpl', campos: { precio: true }, copias: 2 }, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ ancho_mm: 100, alto_mm: 50, dpi: 300, salida: 'zpl', copias: 2 });
        expect(r.data.campos).toMatchObject({ np: true, precio: true });
        const fuera = (await put('/api/repuestos/config-etiquetas', { ancho_mm: 5000, dpi: 77, salida: 'xx' }, { token: admin })).data;
        expect(fuera.ancho_mm).toBe(100); expect(fuera.dpi).toBe(300); expect(fuera.salida).toBe('zpl');
        expect((await put('/api/repuestos/config-etiquetas', { ancho_mm: 50, alto_mm: 30, dpi: 203, salida: 'pdf', copias: 1 }, { token: admin })).status).toBe(200);
        expect((await put('/api/repuestos/config-etiquetas', { ancho_mm: 10 }, { token: lector })).status).toBe(403);
    });
});

describe('recepción de mercadería', () => {
    const cuerpo = (extra = {}) => ({ proveedor_nombre: `Proveedor ${s}`, tipo_comprobante: 'remito', numero_comprobante: `0001-${++n}${s}`, fecha_comprobante: '2026-12-01', items: [], ...extra });

    test('un remito de dos ítems se carga a mano, queda en borrador y no toca el stock', async () => {
        const a = await pieza({ costo_actual: 100 }); const b = await pieza({ costo_actual: 50 });
        const r = await post('/api/repuestos/recepciones', cuerpo({ items: [{ catalogo_id: a.id, cantidad: 3, costo_unitario: 120 }, { catalogo_id: b.id, cantidad: 2, costo_unitario: 60 }] }), { token: admin });
        expect(r.status).toBe(200);
        expect(r.data.estado).toBe('borrador');
        expect(r.data.total_costo).toBe(480);
        expect(r.data.items).toHaveLength(2);
        expect(await stockDe(a.id)).toBe(0);
        // el proveedor escrito a mano se dio de alta
        const provs = (await get(`/api/repuestos/proveedores?q=${encodeURIComponent('Proveedor ' + s)}`, { token: admin })).data;
        expect(provs).toHaveLength(1);
    });

    test('al confirmar entra al stock con lote, kardex, costo nuevo y ubicación', async () => {
        const a = await pieza({ costo_actual: 100 });
        const est = (await get('/api/repuestos/estructura', { token: admin })).data;
        const u = (await get(`/api/repuestos/ubicaciones?deposito_id=${est.depositos[0].id}&q=M-1-1`, { token: admin })).data[0];
        const r = (await post('/api/repuestos/recepciones', cuerpo({ numero_comprobante: `CONF-${s}`, items: [{ catalogo_id: a.id, cantidad: 4, costo_unitario: 150, ubicacion_id: u.id }] }), { token: admin })).data;
        const c = await post(`/api/repuestos/recepciones/${r.id}/confirmar`, {}, { token: admin });
        expect(c.status).toBe(200);
        expect(c.data.estado).toBe('confirmada');
        expect(c.data.items[0].lote_id).toBeTruthy();
        const p = (await get(`/api/repuestos/piezas/${a.id}`, { token: admin })).data;
        expect(p.stock_actual).toBe(4);
        expect(p.costo_actual).toBe(150);
        expect(p.ubicacion_fisica).toBe('M-1-1');
        const k = (await get(`/api/repuestos/piezas/${a.id}/kardex`, { token: admin })).data;
        expect(k[0].tipo_movimiento).toBe('Ingreso_Compra');
        expect(k[0].referencia).toContain(`CONF-${s}`);
        // ya no se edita ni se confirma dos veces
        expect((await put(`/api/repuestos/recepciones/${r.id}`, cuerpo({ items: [{ catalogo_id: a.id, cantidad: 1 }] }), { token: admin })).status).toBe(409);
        expect((await post(`/api/repuestos/recepciones/${r.id}/confirmar`, {}, { token: admin })).status).toBe(409);
    });

    test('un NP que no está en el catálogo se puede crear al confirmar; sin eso, no deja confirmar', async () => {
        const np = `NUEVO-${s}-1`;
        const r = (await post('/api/repuestos/recepciones', cuerpo({ items: [{ np_texto: np, descripcion: 'Pieza nueva del remito', cantidad: 2, costo_unitario: 80 }] }), { token: admin })).data;
        const sin = await post(`/api/repuestos/recepciones/${r.id}/confirmar`, {}, { token: admin });
        expect(sin.status).toBe(409);
        await put(`/api/repuestos/recepciones/${r.id}`, cuerpo({ numero_comprobante: r.numero_comprobante, items: [{ np_texto: np, descripcion: 'Pieza nueva del remito', cantidad: 2, costo_unitario: 80, crear_pieza: true }] }), { token: admin });
        const c = await post(`/api/repuestos/recepciones/${r.id}/confirmar`, {}, { token: admin });
        expect(c.status).toBe(200);
        const p = (await get(`/api/repuestos/escaneo?codigo=${np}`, { token: admin })).data.pieza;
        expect(p.stock_actual).toBe(2);
        expect(p.costo_actual).toBe(80);
    });

    test('un NP que ya existe se vincula solo a la pieza del catálogo', async () => {
        const a = await pieza();
        const r = (await post('/api/repuestos/recepciones', cuerpo({ items: [{ np_texto: a.np.toLowerCase().replace(/-/g, ' '), cantidad: 1, costo_unitario: 10 }] }), { token: admin })).data;
        expect(r.items[0].catalogo_id).toBe(a.id);
    });

    test('avisa si el mismo comprobante del mismo proveedor ya está cargado (y deja forzar)', async () => {
        const a = await pieza();
        const base = cuerpo({ numero_comprobante: `DUP-${s}`, items: [{ catalogo_id: a.id, cantidad: 1 }] });
        const uno = await post('/api/repuestos/recepciones', base, { token: admin });
        expect(uno.status).toBe(200);
        const dos = await post('/api/repuestos/recepciones', base, { token: admin });
        expect(dos.status).toBe(409);
        expect(dos.data.duplicada).toBe(uno.data.id);
        expect((await post('/api/repuestos/recepciones', { ...base, forzar: true }, { token: admin })).status).toBe(200);
        // anulada no cuenta como duplicada
        await post(`/api/repuestos/recepciones/${uno.data.id}/anular`, {}, { token: admin });
    });

    test('valida cantidades, costos, fechas y proveedor', async () => {
        const a = await pieza();
        const mal = async (extra, items) => (await post('/api/repuestos/recepciones', cuerpo({ items, ...extra }), { token: admin })).status;
        expect(await mal({}, [{ catalogo_id: a.id, cantidad: 0 }])).toBe(400);
        expect(await mal({}, [{ catalogo_id: a.id, cantidad: 1, costo_unitario: -5 }])).toBe(400);
        expect(await mal({ fecha_comprobante: '01/12/2026' }, [{ catalogo_id: a.id, cantidad: 1 }])).toBe(400);
        expect(await mal({ proveedor_nombre: '' }, [{ catalogo_id: a.id, cantidad: 1 }])).toBe(400);
        expect(await mal({}, [])).toBe(400);
        expect(await mal({}, [{ cantidad: 1 }])).toBe(400);
    });

    test('anular una recepción confirmada devuelve el stock si no se usó; si ya salió stock, no deja', async () => {
        const a = await pieza();
        const r = (await post('/api/repuestos/recepciones', cuerpo({ items: [{ catalogo_id: a.id, cantidad: 5, costo_unitario: 10 }] }), { token: admin })).data;
        await post(`/api/repuestos/recepciones/${r.id}/confirmar`, {}, { token: admin });
        expect(await stockDe(a.id)).toBe(5);
        expect((await post(`/api/repuestos/recepciones/${r.id}/anular`, {}, { token: admin })).status).toBe(400);   // falta motivo
        const an = await post(`/api/repuestos/recepciones/${r.id}/anular`, { motivo: 'Se cargó dos veces' }, { token: admin });
        expect(an.status).toBe(200);
        expect(an.data.estado).toBe('anulada');
        expect(await stockDe(a.id)).toBe(0);
        const k = (await get(`/api/repuestos/piezas/${a.id}/kardex`, { token: admin })).data;
        expect(k[0].tipo_movimiento).toBe('Ajuste_Negativo');
        expect(k[0].motivo).toContain('Se cargó dos veces');

        const b = await pieza();
        const r2 = (await post('/api/repuestos/recepciones', cuerpo({ items: [{ catalogo_id: b.id, cantidad: 5, costo_unitario: 10 }] }), { token: admin })).data;
        await post(`/api/repuestos/recepciones/${r2.id}/confirmar`, {}, { token: admin });
        await post(`/api/repuestos/piezas/${b.id}/ajuste-negativo`, { cantidad: 1, motivo: 'rotura' }, { token: admin });
        expect((await post(`/api/repuestos/recepciones/${r2.id}/anular`, { motivo: 'x' }, { token: admin })).status).toBe(409);
        expect(await stockDe(b.id)).toBe(4);
    });

    test('todo o nada: si un ítem falla al confirmar no entra ninguno', async () => {
        const a = await pieza(); const b = await pieza();
        const r = (await post('/api/repuestos/recepciones', cuerpo({ items: [{ catalogo_id: a.id, cantidad: 2, costo_unitario: 5 }, { catalogo_id: b.id, cantidad: 2, costo_unitario: 5 }] }), { token: admin })).data;
        await put(`/api/repuestos/piezas/${b.id}`, { estado: 'Inactivo' }, { token: admin });
        expect((await post(`/api/repuestos/recepciones/${r.id}/confirmar`, {}, { token: admin })).status).toBe(409);
        expect(await stockDe(a.id)).toBe(0);
        expect((await get(`/api/repuestos/recepciones/${r.id}`, { token: admin })).data.estado).toBe('borrador');
    });

    test('lista con filtros y permisos', async () => {
        const l = await get(`/api/repuestos/recepciones?estado=confirmada&q=${encodeURIComponent('proveedor ' + s)}`, { token: admin });
        expect(l.status).toBe(200);
        expect(l.data.length).toBeGreaterThan(0);
        expect(l.data.every(x => x.estado === 'confirmada')).toBe(true);
        expect((await get('/api/repuestos/recepciones', { token: lector })).status).toBe(200);
        expect((await post('/api/repuestos/recepciones', cuerpo({ items: [{ cantidad: 1, descripcion: 'x' }] }), { token: lector })).status).toBe(403);
    });

    test('proveedores: formato decimal y duplicados', async () => {
        const r = await post('/api/repuestos/proveedores', { nombre: `Prov Dec ${s}`, cuit: '30-12345678-9', formato_decimal: 'coma', alias: 'PROV DECIMAL SA' }, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data.formato_decimal).toBe('coma');
        expect((await post('/api/repuestos/proveedores', { nombre: `prov dec ${s}` }, { token: admin })).status).toBe(409);
        expect((await post('/api/repuestos/proveedores', { nombre: 'A', formato_decimal: 'raro' }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/proveedores', { nombre: 'B', cuit: 'abc' }, { token: admin })).status).toBe(400);
        const u = await put(`/api/repuestos/proveedores/${r.data.id}`, { formato_decimal: 'punto' }, { token: admin });
        expect(u.data.formato_decimal).toBe('punto');
        expect(u.data.alias).toBe('PROV DECIMAL SA');
    });

    test('sin control de stock no se puede confirmar', async () => {
        const a = await pieza();
        const r = (await post('/api/repuestos/recepciones', cuerpo({ items: [{ catalogo_id: a.id, cantidad: 1 }] }), { token: admin })).data;
        await ajustes({ repuestos_control_stock: false });
        expect((await post(`/api/repuestos/recepciones/${r.id}/confirmar`, {}, { token: admin })).status).toBe(409);
        await ajustes({ repuestos_control_stock: true });
    });
});

describe('inventario físico', () => {
    const cargarStock = async (p, cantidad) => (await post(`/api/repuestos/piezas/${p.id}/ingreso`, { cantidad, costo_unitario: 100 }, { token: admin })).status;
    let cat;
    beforeAll(() => { cat = `Cat Inv ${s}`; });

    test('cuenta con el escáner (suma de a uno), muestra diferencias y las aplica como ajustes', async () => {
        const a = await pieza({ categoria: cat }); const b = await pieza({ categoria: cat }); const c = await pieza({ categoria: cat });
        for (const p of [a, b, c]) expect(await cargarStock(p, 10)).toBe(200);
        const k = (await post('/api/repuestos/conteos', { nombre: 'Prueba', alcance: 'categoria', categoria: cat }, { token: admin })).data;
        expect(k.estado).toBe('abierto');
        let det = (await get(`/api/repuestos/conteos/${k.id}`, { token: admin })).data;
        expect(det.items).toHaveLength(3);
        expect(det.resumen).toMatchObject({ total: 3, contadas: 0 });

        // a: 8 lecturas (faltan 2); b: se fija en 12 (sobran 2); c: sin contar
        for (let i = 0; i < 8; i++) expect((await post(`/api/repuestos/conteos/${k.id}/contar`, { codigo: a.np }, { token: admin })).status).toBe(200);
        const fb = await post(`/api/repuestos/conteos/${k.id}/contar`, { catalogo_id: b.id, cantidad: 12, modo: 'fijar' }, { token: admin });
        expect(fb.data.item.diferencia).toBe(2);
        det = (await get(`/api/repuestos/conteos/${k.id}?filtro=diferencias`, { token: admin })).data;
        expect(det.items.map(i => i.catalogo_id).sort()).toEqual([a.id, b.id].sort());
        expect(det.resumen).toMatchObject({ contadas: 2, con_diferencia: 2, valor_sobrante: 200, valor_faltante: 200 });
        expect((await get(`/api/repuestos/conteos/${k.id}?filtro=pendientes`, { token: admin })).data.items.map(i => i.catalogo_id)).toEqual([c.id]);

        expect(await stockDe(a.id)).toBe(10);
        const ap = await post(`/api/repuestos/conteos/${k.id}/aplicar`, {}, { token: admin });
        expect(ap.status).toBe(200);
        expect(ap.data.estado).toBe('aplicado');
        expect(ap.data.ajustadas).toBe(2);
        expect(await stockDe(a.id)).toBe(8);
        expect(await stockDe(b.id)).toBe(12);
        expect(await stockDe(c.id)).toBe(10);
        const kd = (await get(`/api/repuestos/piezas/${a.id}/kardex`, { token: admin })).data;
        expect(kd[0].motivo).toContain(`Inventario físico #${k.id}`);
        expect((await post(`/api/repuestos/conteos/${k.id}/aplicar`, {}, { token: admin })).status).toBe(409);
        expect((await post(`/api/repuestos/conteos/${k.id}/contar`, { catalogo_id: a.id }, { token: admin })).status).toBe(409);
    });

    test('un conteo por ubicación solo incluye las piezas de esa ubicación; un código desconocido no cuenta', async () => {
        const est = (await get('/api/repuestos/estructura', { token: admin })).data;
        const u = (await get(`/api/repuestos/ubicaciones?deposito_id=${est.depositos[0].id}&q=N-2-3`, { token: admin })).data[0];
        const a = await pieza(); const b = await pieza();
        await put(`/api/repuestos/piezas/${a.id}/ubicaciones`, { ubicaciones: [{ ubicacion_id: u.id }] }, { token: admin });
        const k = (await post('/api/repuestos/conteos', { alcance: 'ubicacion', ubicacion_id: u.id }, { token: admin })).data;
        const det = (await get(`/api/repuestos/conteos/${k.id}`, { token: admin })).data;
        expect(det.items.map(i => i.catalogo_id)).toEqual([a.id]);
        expect((await post(`/api/repuestos/conteos/${k.id}/contar`, { codigo: 'NOEXISTE-XYZ' }, { token: admin })).status).toBe(404);
        // contar una pieza fuera del alcance la agrega
        await post(`/api/repuestos/conteos/${k.id}/contar`, { catalogo_id: b.id }, { token: admin });
        expect((await get(`/api/repuestos/conteos/${k.id}`, { token: admin })).data.items).toHaveLength(2);
        expect((await post(`/api/repuestos/conteos/${k.id}/cancelar`, {}, { token: admin })).data.estado).toBe('cancelado');
        await put(`/api/repuestos/piezas/${a.id}/ubicaciones`, { ubicaciones: [] }, { token: admin });
    });

    test('si salió stock después de contar, aplicar no baja de más', async () => {
        const a = await pieza({ categoria: `${cat} 2` });
        await cargarStock(a, 5);
        const k = (await post('/api/repuestos/conteos', { alcance: 'categoria', categoria: `${cat} 2` }, { token: admin })).data;
        await post(`/api/repuestos/conteos/${k.id}/contar`, { catalogo_id: a.id, cantidad: 3, modo: 'fijar' }, { token: admin });   // faltan 2
        await post(`/api/repuestos/piezas/${a.id}/ajuste-negativo`, { cantidad: 4, motivo: 'salida' }, { token: admin });          // ahora hay 1
        await post(`/api/repuestos/conteos/${k.id}/aplicar`, {}, { token: admin });
        expect(await stockDe(a.id)).toBe(0);     // baja 1 (lo que quedaba), no 2
    });

    test('validaciones y permisos', async () => {
        expect((await post('/api/repuestos/conteos', { alcance: 'categoria' }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/conteos', { alcance: 'deposito', deposito_id: 99999 }, { token: admin })).status).toBe(400);
        expect((await post('/api/repuestos/conteos', {}, { token: lector })).status).toBe(403);
        expect((await get('/api/repuestos/conteos', { token: lector })).status).toBe(200);
        expect((await get('/api/repuestos/conteos/999999', { token: admin })).status).toBe(404);
    });

    test('sin control de stock no se puede aplicar', async () => {
        const a = await pieza({ categoria: `${cat} 3` });
        const k = (await post('/api/repuestos/conteos', { alcance: 'categoria', categoria: `${cat} 3` }, { token: admin })).data;
        await post(`/api/repuestos/conteos/${k.id}/contar`, { catalogo_id: a.id }, { token: admin });
        await ajustes({ repuestos_control_stock: false });
        expect((await post(`/api/repuestos/conteos/${k.id}/aplicar`, {}, { token: admin })).status).toBe(409);
        await ajustes({ repuestos_control_stock: true });
    });
});
