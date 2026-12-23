'use strict';
// Etapa 4 de Finanzas: venta de mostrador (repuestos sin OT) y repuestos del catálogo dentro de los presupuestos.
//   fin_mostrador / fin_mostrador_items / fin_mostrador_lotes   la venta, con el costo real (FIFO) y de qué lotes salió el stock
//   presupuesto_items.catalogo_id / cargo_id                    renglón atado a una pieza del catálogo / pedido de la OT al que se pasó
// Contrato: migración de `dev` (22–199), idempotente, todo indexado. No toca `ordenes`.
async function up({ run, all }) {
    const cols = async (t) => (await all(`PRAGMA table_info(${t})`)).map((c) => c.name);
    if (!(await cols('presupuesto_items')).includes('catalogo_id')) await run(`ALTER TABLE presupuesto_items ADD COLUMN catalogo_id INTEGER`);
    if (!(await cols('presupuesto_items')).includes('cargo_id')) await run(`ALTER TABLE presupuesto_items ADD COLUMN cargo_id INTEGER`);   // pedido de la OT al que se pasó
    await run(`CREATE INDEX IF NOT EXISTS idx_presupuesto_items_catalogo ON presupuesto_items(catalogo_id) WHERE catalogo_id IS NOT NULL`);

    await run(`CREATE TABLE IF NOT EXISTS fin_mostrador (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fecha TEXT NOT NULL,
        cliente_id INTEGER NOT NULL REFERENCES clientes(id),
        comprobante_id INTEGER NOT NULL REFERENCES fin_comprobantes(id),
        cobranza_id INTEGER REFERENCES fin_cobranzas(id),
        forma_pago TEXT NOT NULL DEFAULT 'contado' CHECK(forma_pago IN ('contado','cta_cte')),
        total REAL NOT NULL DEFAULT 0,
        costo_total REAL NOT NULL DEFAULT 0,
        estado TEXT NOT NULL DEFAULT 'emitida' CHECK(estado IN ('emitida','anulada')),
        observaciones TEXT NOT NULL DEFAULT '',
        creado_por TEXT NOT NULL DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
        anulado_motivo TEXT,
        anulado_por TEXT,
        anulado_en DATETIME
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fin_mostrador_fecha ON fin_mostrador(fecha, estado)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fin_mostrador_cliente ON fin_mostrador(cliente_id, fecha)`);
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_mostrador_comprobante ON fin_mostrador(comprobante_id)`);

    await run(`CREATE TABLE IF NOT EXISTS fin_mostrador_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mostrador_id INTEGER NOT NULL REFERENCES fin_mostrador(id) ON DELETE CASCADE,
        catalogo_id INTEGER REFERENCES catalogo_repuestos(id),
        descripcion TEXT NOT NULL,
        cantidad REAL NOT NULL,
        precio_unitario REAL NOT NULL,
        costo_total REAL NOT NULL DEFAULT 0
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fin_mostrador_items_venta ON fin_mostrador_items(mostrador_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fin_mostrador_items_cat ON fin_mostrador_items(catalogo_id) WHERE catalogo_id IS NOT NULL`);

    await run(`CREATE TABLE IF NOT EXISTS fin_mostrador_lotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER NOT NULL REFERENCES fin_mostrador_items(id) ON DELETE CASCADE,
        lote_id INTEGER NOT NULL,
        cantidad REAL NOT NULL,
        costo_unitario REAL NOT NULL,
        precio_venta_unitario REAL NOT NULL
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fin_mostrador_lotes_item ON fin_mostrador_lotes(item_id)`);
}
module.exports = { up };
