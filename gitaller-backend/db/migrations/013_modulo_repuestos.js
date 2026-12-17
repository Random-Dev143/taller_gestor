// db/migrations/013_modulo_repuestos.js
// Módulo de repuestos: catálogo por NP, lotes (FIFO), kardex y cargos de piezas a las OT.
//
// Esta migración crea el esquema FINAL para bases nuevas. Las bases que ya habían corrido la 013 de la
// rama `repuestos` (esquema anterior) las pone al día la 022 (ver ese archivo).
//
// Reglas del diseño:
//   · El kardex (movimientos_stock) es de SOLO AGREGADO: nunca se edita ni se borra un movimiento; un error se
//     corrige con un movimiento contrario. Los triggers están en la 022.
//   · Cada movimiento y cada cargo guardan quién lo hizo (usuario y, si tiene, legajo); no existe un "ADMIN" por defecto.
//   · Un cargo nace SOLICITADO por el asesor o el jefe de taller y recién descuenta stock cuando repuestos lo CONFIRMA.
async function up({ run }) {
    await run(`CREATE TABLE IF NOT EXISTS catalogo_repuestos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        np TEXT UNIQUE NOT NULL,
        np_alternativo TEXT DEFAULT NULL,
        descripcion TEXT NOT NULL,
        marca TEXT DEFAULT NULL,
        categoria TEXT DEFAULT NULL,
        costo_actual REAL DEFAULT 0,
        margen_ganancia REAL NOT NULL DEFAULT 40.0,
        precio_venta_actual REAL DEFAULT 0,
        stock_actual REAL DEFAULT 0,
        stock_minimo REAL DEFAULT 0,
        unidad_medida TEXT DEFAULT 'Unidad',
        ubicacion_fisica TEXT DEFAULT NULL,
        proveedor_habitual TEXT DEFAULT NULL,
        np_norm TEXT DEFAULT NULL,
        busqueda TEXT DEFAULT NULL,
        fecha_ultimo_ingreso DATETIME,
        fecha_ultima_salida DATETIME,
        fecha_ultima_actualizacion DATETIME DEFAULT CURRENT_TIMESTAMP,
        estado TEXT DEFAULT 'Activo' CHECK(estado IN ('Activo', 'Inactivo'))
    )`);

    await run(`CREATE TABLE IF NOT EXISTS inventario_lotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        catalogo_id INTEGER NOT NULL,
        movimiento_ingreso_id INTEGER NOT NULL,
        cantidad_inicial REAL NOT NULL CHECK(cantidad_inicial > 0),
        cantidad_disponible REAL NOT NULL CHECK(cantidad_disponible >= 0),
        costo_unitario REAL NOT NULL,
        fecha_ingreso DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT
    )`);

    await run(`CREATE TABLE IF NOT EXISTS movimientos_stock (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        catalogo_id INTEGER NOT NULL,
        lote_id INTEGER DEFAULT NULL,
        tipo_movimiento TEXT NOT NULL CHECK(tipo_movimiento IN ('Ingreso_Excel', 'Ingreso_Manual', 'Ingreso_Compra', 'Ajuste_Positivo', 'Ajuste_Negativo', 'Salida_OT', 'Reverso_Salida_OT')),
        cantidad REAL NOT NULL,
        costo_unitario REAL NOT NULL,
        precio_venta REAL NOT NULL,
        saldo_stock REAL NOT NULL,
        referencia TEXT DEFAULT NULL,
        cargo_id INTEGER DEFAULT NULL,
        motivo TEXT DEFAULT NULL,
        legajo_usuario TEXT DEFAULT NULL,
        usuario_id INTEGER DEFAULT NULL,
        usuario_nombre TEXT NOT NULL DEFAULT '',
        fecha_movimiento DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT
    )`);

    await run(`CREATE TABLE IF NOT EXISTS ot_cargos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ot TEXT NOT NULL,
        tipo_cargo TEXT NOT NULL CHECK(tipo_cargo IN ('Catalogo', 'Compra_Directa', 'Servicio_Tercero')),
        catalogo_id INTEGER DEFAULT NULL,
        np_referencia TEXT DEFAULT NULL,
        descripcion_cargo TEXT NOT NULL,
        cantidad REAL NOT NULL CHECK(cantidad > 0),
        cantidad_entregada REAL NOT NULL DEFAULT 0,
        estado TEXT NOT NULL DEFAULT 'solicitado' CHECK(estado IN ('solicitado', 'parcial', 'entregado', 'rechazado', 'anulado')),
        costo_interno_total REAL NOT NULL DEFAULT 0,
        venta_total REAL NOT NULL DEFAULT 0,
        precio_venta_unitario REAL NOT NULL DEFAULT 0,
        es_garantia INTEGER DEFAULT 0 CHECK(es_garantia IN (0,1)),
        nro_factura_tercero TEXT DEFAULT NULL,
        monto_total_factura REAL DEFAULT NULL,
        comprobante_path TEXT DEFAULT NULL,
        actividad_id INTEGER DEFAULT NULL,
        nota TEXT DEFAULT NULL,
        legajo_cargo TEXT DEFAULT NULL,
        solicitado_por_id INTEGER DEFAULT NULL,
        solicitado_por TEXT NOT NULL DEFAULT '',
        fecha_cargo DATETIME DEFAULT CURRENT_TIMESTAMP,
        confirmado_por_id INTEGER DEFAULT NULL,
        confirmado_por TEXT DEFAULT NULL,
        confirmado_en DATETIME DEFAULT NULL,
        motivo_cierre TEXT DEFAULT NULL,
        cerrado_por TEXT DEFAULT NULL,
        cerrado_en DATETIME DEFAULT NULL,
        FOREIGN KEY(ot) REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
        FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT
    )`);

    const indices = [
        `CREATE INDEX IF NOT EXISTS idx_catalogo_np ON catalogo_repuestos(np)`,
        `CREATE INDEX IF NOT EXISTS idx_lotes_catalogo ON inventario_lotes(catalogo_id)`,
        `CREATE INDEX IF NOT EXISTS idx_lotes_disponible ON inventario_lotes(cantidad_disponible)`,
        `CREATE INDEX IF NOT EXISTS idx_movimientos_catalogo ON movimientos_stock(catalogo_id)`,
        `CREATE INDEX IF NOT EXISTS idx_movimientos_fecha ON movimientos_stock(fecha_movimiento)`,
        `CREATE INDEX IF NOT EXISTS idx_cargos_ot ON ot_cargos(ot)`
    ];
    for (const sql of indices) await run(sql);
}

module.exports = { up };
