'use strict';
// Repuestos · devolución de mercadería al proveedor. Cada ítem baja el stock (FIFO, como ajuste negativo del kardex con la
// referencia «Devolución #n») y queda registrado con su costo para poder reclamar la nota de crédito. Nada se borra.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS repuestos_devoluciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            proveedor_id INTEGER REFERENCES repuestos_proveedores(id) ON DELETE SET NULL,
            proveedor_nombre TEXT NOT NULL,
            comprobante TEXT DEFAULT '',            -- remito/factura de origen o N.º de nota de crédito
            motivo TEXT NOT NULL,
            observaciones TEXT DEFAULT '',
            total_costo REAL NOT NULL DEFAULT 0,
            creado_por TEXT DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_devol_prov ON repuestos_devoluciones(proveedor_id, id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_devol_fecha ON repuestos_devoluciones(creado_en)`);
        await run(`CREATE TABLE IF NOT EXISTS repuestos_devolucion_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            devolucion_id INTEGER NOT NULL REFERENCES repuestos_devoluciones(id) ON DELETE CASCADE,
            catalogo_id INTEGER NOT NULL REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT,
            cantidad REAL NOT NULL CHECK(cantidad > 0),
            costo_total REAL NOT NULL DEFAULT 0
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_devol_items ON repuestos_devolucion_items(devolucion_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_devol_items_pieza ON repuestos_devolucion_items(catalogo_id)`);
    }
};
