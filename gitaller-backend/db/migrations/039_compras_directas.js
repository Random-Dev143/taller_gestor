'use strict';
// Cargos directos de la OT cargados desde Facturación: cada COMPRA tiene proveedor (empresa, CUIT, dónde se compró),
// comprobante (puede no tenerlo), descripción y una lista de ítems con precio de compra y de venta, siempre sin IVA.
// Tablas satélite (no se toca `ordenes`). Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS ot_compras (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ot TEXT NOT NULL REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
            categoria TEXT NOT NULL CHECK(categoria IN ('repuesto_directo','trabajo_terceros','trabajos_varios','otros')),
            proveedor_nombre TEXT NOT NULL,
            proveedor_cuit TEXT DEFAULT '',
            lugar_compra TEXT DEFAULT '',
            comprobante TEXT DEFAULT NULL,
            descripcion TEXT DEFAULT '',
            creado_por TEXT DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            anulada_en DATETIME,
            anulada_por TEXT,
            anulada_motivo TEXT
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_compras_ot ON ot_compras(ot)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_compras_proveedor ON ot_compras(proveedor_nombre)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_compras_cuit ON ot_compras(proveedor_cuit)`);

        await run(`CREATE TABLE IF NOT EXISTS ot_compra_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            compra_id INTEGER NOT NULL REFERENCES ot_compras(id) ON DELETE CASCADE ON UPDATE CASCADE,
            orden INTEGER NOT NULL DEFAULT 0,
            cantidad REAL NOT NULL CHECK(cantidad > 0),
            detalle TEXT NOT NULL,
            costo_unitario REAL NOT NULL DEFAULT 0,
            venta_unitario REAL NOT NULL DEFAULT 0,
            costo_total REAL NOT NULL DEFAULT 0,
            venta_total REAL NOT NULL DEFAULT 0
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_compra_items_compra ON ot_compra_items(compra_id)`);
    }
};
