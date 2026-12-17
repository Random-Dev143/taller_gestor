'use strict';
// Migraciones del módulo de repuestos, probadas sobre bases en memoria (no usan el server de test):
//   · base nueva: 013 (esquema final) + 022 -> todo lo necesario, kardex de solo agregado
//   · base con la 013 VIEJA de la rama `repuestos`: la 022 la actualiza sin perder datos
const sqlite3 = require('sqlite3');
const m013 = require('../db/migrations/013_modulo_repuestos');
const m022 = require('../db/migrations/022_repuestos_pedidos_y_reversos');

function nuevaBase() {
    const db = new sqlite3.Database(':memory:');
    const run = (sql, p = []) => new Promise((res, rej) => db.run(sql, p, function (e) { e ? rej(e) : res(this); }));
    const all = (sql, p = []) => new Promise((res, rej) => db.all(sql, p, (e, r) => e ? rej(e) : res(r)));
    const get = (sql, p = []) => new Promise((res, rej) => db.get(sql, p, (e, r) => e ? rej(e) : res(r)));
    return { db, run, all, get, withTransaction: async (fn) => fn() };
}

// Tablas mínimas de las que dependen las FK del módulo
async function tablasBase(h) {
    await h.run(`PRAGMA foreign_keys = ON`);
    await h.run(`CREATE TABLE legajos (legajo TEXT PRIMARY KEY)`);
    await h.run(`CREATE TABLE ordenes (ot TEXT PRIMARY KEY, monto_repuestos REAL DEFAULT 0)`);
    await h.run(`INSERT INTO legajos (legajo) VALUES ('ADMIN')`);
    await h.run(`INSERT INTO ordenes (ot, monto_repuestos) VALUES ('1001', 500)`);
}

// Esquema de la 013 de la rama `repuestos` (antes de esta fase)
async function esquemaViejo(h) {
    await h.run(`CREATE TABLE catalogo_repuestos (id INTEGER PRIMARY KEY AUTOINCREMENT, np TEXT UNIQUE NOT NULL, np_alternativo TEXT DEFAULT NULL, descripcion TEXT NOT NULL, marca TEXT DEFAULT NULL, categoria TEXT DEFAULT NULL, costo_actual REAL DEFAULT 0, margen_ganancia REAL NOT NULL DEFAULT 40.0, precio_venta_actual REAL DEFAULT 0, stock_actual REAL DEFAULT 0, stock_minimo REAL DEFAULT 0, unidad_medida TEXT DEFAULT 'Unidad', ubicacion_fisica TEXT DEFAULT NULL, proveedor_habitual TEXT DEFAULT NULL, fecha_ultimo_ingreso DATETIME, fecha_ultima_salida DATETIME, fecha_ultima_actualizacion DATETIME DEFAULT CURRENT_TIMESTAMP, estado TEXT DEFAULT 'Activo' CHECK(estado IN ('Activo', 'Inactivo')))`);
    await h.run(`CREATE TABLE inventario_lotes (id INTEGER PRIMARY KEY AUTOINCREMENT, catalogo_id INTEGER NOT NULL, movimiento_ingreso_id INTEGER NOT NULL, cantidad_inicial REAL NOT NULL CHECK(cantidad_inicial > 0), cantidad_disponible REAL NOT NULL CHECK(cantidad_disponible >= 0), costo_unitario REAL NOT NULL, fecha_ingreso DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT)`);
    await h.run(`CREATE TABLE movimientos_stock (id INTEGER PRIMARY KEY AUTOINCREMENT, catalogo_id INTEGER NOT NULL, lote_id INTEGER DEFAULT NULL, tipo_movimiento TEXT NOT NULL CHECK(tipo_movimiento IN ('Ingreso_Excel', 'Ingreso_Manual', 'Ajuste_Positivo', 'Salida_OT', 'Ajuste_Negativo')), cantidad REAL NOT NULL, costo_unitario REAL NOT NULL, precio_venta REAL NOT NULL, saldo_stock REAL NOT NULL, referencia TEXT DEFAULT NULL, legajo_usuario TEXT NOT NULL, fecha_movimiento DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT, FOREIGN KEY(lote_id) REFERENCES inventario_lotes(id) ON DELETE SET NULL, FOREIGN KEY(legajo_usuario) REFERENCES legajos(legajo) ON DELETE RESTRICT)`);
    await h.run(`CREATE TABLE ot_cargos (id INTEGER PRIMARY KEY AUTOINCREMENT, ot TEXT NOT NULL, tipo_cargo TEXT NOT NULL CHECK(tipo_cargo IN ('Catalogo', 'Compra_Directa', 'Servicio_Tercero')), catalogo_id INTEGER DEFAULT NULL, np_referencia TEXT DEFAULT NULL, descripcion_cargo TEXT NOT NULL, cantidad REAL NOT NULL CHECK(cantidad > 0), costo_interno_total REAL NOT NULL, precio_venta_unitario REAL NOT NULL, es_garantia INTEGER DEFAULT 0 CHECK(es_garantia IN (0,1)), nro_factura_tercero TEXT DEFAULT NULL, monto_total_factura REAL DEFAULT NULL, comprobante_path TEXT DEFAULT NULL, legajo_cargo TEXT NOT NULL, fecha_cargo DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(ot) REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE, FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT, FOREIGN KEY(legajo_cargo) REFERENCES legajos(legajo) ON DELETE RESTRICT)`);
}

const insertarMovimiento = (h, tipo) => h.run(
    `INSERT INTO movimientos_stock (catalogo_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock, usuario_nombre) VALUES (1, ?, 1, 10, 15, 1, 'Test')`, [tipo]);

describe('base nueva (013 final + 022)', () => {
    let h;
    beforeAll(async () => {
        h = nuevaBase(); await tablasBase(h);
        await m013.up(h); await m022.up(h);
        await h.run(`INSERT INTO catalogo_repuestos (np, descripcion) VALUES ('5801-123.456', 'Filtro de aceite')`);
    });

    test('el tipo Ingreso_Compra es válido (en la rama vieja rompía con CHECK constraint)', async () => {
        await expect(insertarMovimiento(h, 'Ingreso_Compra')).resolves.toBeDefined();
        await expect(insertarMovimiento(h, 'Reverso_Salida_OT')).resolves.toBeDefined();
        await expect(insertarMovimiento(h, 'Tipo_Inventado')).rejects.toThrow(/CHECK/);
    });

    test('el kardex es de solo agregado: no se modifica ni se borra un movimiento', async () => {
        await expect(h.run(`UPDATE movimientos_stock SET cantidad = 99`)).rejects.toThrow(/solo agregado/);
        await expect(h.run(`DELETE FROM movimientos_stock`)).rejects.toThrow(/solo agregado/);
        expect((await h.get(`SELECT COUNT(*) AS n FROM movimientos_stock`)).n).toBe(2);
    });

    test('no hay un legajo por defecto: un movimiento sin usuario queda con usuario_nombre vacío, no "ADMIN"', async () => {
        await h.run(`INSERT INTO movimientos_stock (catalogo_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock) VALUES (1, 'Ingreso_Manual', 1, 1, 1, 1)`);
        const f = await h.get(`SELECT legajo_usuario, usuario_nombre FROM movimientos_stock ORDER BY id DESC LIMIT 1`);
        expect(f.legajo_usuario).toBeNull();
        expect(f.usuario_nombre).toBe('');
    });

    test('la 022 es idempotente (se puede correr dos veces)', async () => {
        await expect(m022.up(h)).resolves.toBeUndefined();
        await expect(m022.up(h)).resolves.toBeUndefined();
    });

    test('ordenes recibe las columnas de contribución de los cargos', async () => {
        const cols = (await h.all(`PRAGMA table_info(ordenes)`)).map(c => c.name);
        expect(cols).toEqual(expect.arrayContaining(['monto_cargos_aplicado', 'monto_cargos_garantia_aplicado']));
    });
});

describe('base con la 013 vieja de la rama repuestos', () => {
    let h;
    beforeAll(async () => {
        h = nuevaBase(); await tablasBase(h); await esquemaViejo(h);
        await h.run(`INSERT INTO catalogo_repuestos (np, descripcion, marca, stock_actual, costo_actual, precio_venta_actual) VALUES ('ABC-001', 'Pastilla de freno', 'Iveco', 4, 100, 140)`);
        await h.run(`INSERT INTO inventario_lotes (catalogo_id, movimiento_ingreso_id, cantidad_inicial, cantidad_disponible, costo_unitario) VALUES (1, 1, 5, 4, 100)`);
        await h.run(`INSERT INTO movimientos_stock (catalogo_id, lote_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock, legajo_usuario) VALUES (1, 1, 'Ingreso_Manual', 5, 100, 140, 5, 'ADMIN')`);
        await h.run(`INSERT INTO movimientos_stock (catalogo_id, lote_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock, referencia, legajo_usuario) VALUES (1, 1, 'Salida_OT', 1, 100, 140, 4, 'OT 1001', 'ADMIN')`);
        await h.run(`INSERT INTO ot_cargos (ot, tipo_cargo, catalogo_id, np_referencia, descripcion_cargo, cantidad, costo_interno_total, precio_venta_unitario, legajo_cargo) VALUES ('1001', 'Catalogo', 1, 'ABC-001', 'Pastilla de freno', 1, 100, 140, 'ADMIN')`);
        // Con el esquema viejo, Ingreso_Compra no se podía registrar
        await expect(h.run(`INSERT INTO movimientos_stock (catalogo_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock, legajo_usuario) VALUES (1, 'Ingreso_Compra', 1, 1, 1, 1, 'ADMIN')`)).rejects.toThrow(/CHECK/);
        await m022.up(h);
    });

    test('conserva los movimientos y deja a nombre de quien los hizo el legajo que tenían', async () => {
        const f = await h.all(`SELECT tipo_movimiento, cantidad, saldo_stock, legajo_usuario, usuario_nombre FROM movimientos_stock ORDER BY id`);
        expect(f.map(x => x.tipo_movimiento)).toEqual(['Ingreso_Manual', 'Salida_OT']);
        expect(f[1]).toMatchObject({ cantidad: 1, saldo_stock: 4, legajo_usuario: 'ADMIN', usuario_nombre: 'ADMIN' });
    });

    test('los cargos viejos (que se entregaban en el acto) quedan "entregado" con su venta calculada', async () => {
        const c = await h.get(`SELECT estado, cantidad, cantidad_entregada, venta_total, precio_venta_unitario, solicitado_por FROM ot_cargos`);
        expect(c).toMatchObject({ estado: 'entregado', cantidad: 1, cantidad_entregada: 1, venta_total: 140, precio_venta_unitario: 140, solicitado_por: 'ADMIN' });
    });

    test('rellena las columnas de búsqueda del catálogo (NP sin guiones, sin tildes)', async () => {
        const p = await h.get(`SELECT np_norm, busqueda FROM catalogo_repuestos`);
        expect(p.np_norm).toBe('ABC001');
        expect(p.busqueda).toContain('pastilla de freno');
        expect(p.busqueda).toContain('abc001');
    });

    test('ahora acepta Ingreso_Compra y el kardex queda de solo agregado', async () => {
        await expect(insertarMovimiento(h, 'Ingreso_Compra')).resolves.toBeDefined();
        await expect(h.run(`DELETE FROM movimientos_stock WHERE id = 1`)).rejects.toThrow(/solo agregado/);
    });

    test('las FK siguen valiendo: no se puede borrar una OT sin que se vayan sus cargos, ni una pieza con cargos', async () => {
        await expect(h.run(`DELETE FROM catalogo_repuestos WHERE id = 1`)).rejects.toThrow(/FOREIGN KEY/);
    });

    test('correrla de nuevo no cambia nada', async () => {
        const antes = await h.get(`SELECT (SELECT COUNT(*) FROM movimientos_stock) AS m, (SELECT COUNT(*) FROM ot_cargos) AS c`);
        await m022.up(h);
        expect(await h.get(`SELECT (SELECT COUNT(*) FROM movimientos_stock) AS m, (SELECT COUNT(*) FROM ot_cargos) AS c`)).toEqual(antes);
    });
});
