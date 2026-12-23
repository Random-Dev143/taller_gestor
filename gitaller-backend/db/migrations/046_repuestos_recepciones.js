'use strict';
// Repuestos · proveedores y recepción de mercadería (remito / factura) con varios ítems.
// Una recepción nace en borrador (se puede editar y completar) y al CONFIRMARLA entra al stock: un lote y un movimiento del
// kardex por ítem (Ingreso_Compra), con el comprobante como referencia. Los datos de la cabecera quedan como se cargaron
// (snapshot del proveedor), aunque después se edite el proveedor.
// `formato_decimal` guarda cómo escribe los números ese proveedor (coma o punto decimal) para leer bien sus comprobantes.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS repuestos_proveedores (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL,
            nombre_norm TEXT NOT NULL,
            cuit TEXT DEFAULT '',
            formato_decimal TEXT NOT NULL DEFAULT 'auto' CHECK(formato_decimal IN ('auto','coma','punto')),
            alias TEXT DEFAULT '',                -- otros nombres con los que aparece en sus comprobantes, separados por salto de línea
            contacto TEXT DEFAULT '',
            notas TEXT DEFAULT '',
            activo INTEGER NOT NULL DEFAULT 1 CHECK(activo IN (0,1)),
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_repuestos_prov_nombre ON repuestos_proveedores(nombre_norm)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_prov_cuit ON repuestos_proveedores(cuit)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_recepciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            proveedor_id INTEGER REFERENCES repuestos_proveedores(id) ON DELETE SET NULL,
            proveedor_nombre TEXT NOT NULL,
            proveedor_norm TEXT NOT NULL,
            tipo_comprobante TEXT NOT NULL DEFAULT 'remito' CHECK(tipo_comprobante IN ('remito','factura','otro')),
            numero_comprobante TEXT NOT NULL DEFAULT '',
            fecha_comprobante TEXT,                -- AAAA-MM-DD
            fecha_recepcion TEXT NOT NULL,         -- AAAA-MM-DD (cuándo llegó)
            estado TEXT NOT NULL DEFAULT 'borrador' CHECK(estado IN ('borrador','confirmada','anulada')),
            origen TEXT NOT NULL DEFAULT 'manual' CHECK(origen IN ('manual','pdf')),
            observaciones TEXT DEFAULT '',
            total_costo REAL NOT NULL DEFAULT 0,
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            confirmada_por TEXT, confirmada_en DATETIME,
            anulada_por TEXT, anulada_en DATETIME, anulada_motivo TEXT
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_rec_estado ON repuestos_recepciones(estado, fecha_recepcion)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_rec_prov ON repuestos_recepciones(proveedor_norm, tipo_comprobante, numero_comprobante)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_rec_proveedor_id ON repuestos_recepciones(proveedor_id)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_recepcion_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recepcion_id INTEGER NOT NULL REFERENCES repuestos_recepciones(id) ON DELETE CASCADE,
            orden INTEGER NOT NULL DEFAULT 0,
            catalogo_id INTEGER REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT,
            np_texto TEXT DEFAULT '',              -- NP tal cual vino en el comprobante
            descripcion TEXT NOT NULL DEFAULT '',
            cantidad REAL NOT NULL CHECK(cantidad > 0),
            costo_unitario REAL NOT NULL DEFAULT 0,
            ubicacion_id INTEGER REFERENCES repuestos_ubicaciones(id) ON DELETE SET NULL,
            crear_pieza INTEGER NOT NULL DEFAULT 0 CHECK(crear_pieza IN (0,1)),
            lote_id INTEGER, movimiento_id INTEGER  -- se completan al confirmar
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_rec_items_rec ON repuestos_recepcion_items(recepcion_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_rec_items_pieza ON repuestos_recepcion_items(catalogo_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_rec_items_lote ON repuestos_recepcion_items(lote_id)`);
    }
};
