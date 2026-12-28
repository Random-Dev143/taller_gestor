'use strict';
// PDI y garantías: en lugar de facturarse al cliente se «reclaman» a la marca; la factura la emite la marca después.
//   · garantias_reclamos.factura_marca: N.º de la factura que emite la marca por el claim.
//   · garantias_reclamos.numero_sap: N.º de SAP con el que se presentó el claim (distinto del N.º de proforma).
//   · ot_facturas: facturas ADICIONALES de una OT (la principal sigue en ot_facturacion): al cliente por partes, o a la marca (garantía).
//   · Triggers de cambios: reclamar una OT mueve el tablero de procesos y las listas (tema «ot»).
// Contrato: migración de `dev` (22–199), idempotente, indexada. No toca `ordenes`.
async function up({ run, all }) {
    const t = await all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'garantias_reclamos'`);
    if (!t.length) return;     // la 018 todavía no corrió
    const cols = (await all(`PRAGMA table_info(garantias_reclamos)`)).map(c => c.name);
    if (!cols.includes('factura_marca')) await run(`ALTER TABLE garantias_reclamos ADD COLUMN factura_marca TEXT`);
    if (!cols.includes('numero_sap')) await run(`ALTER TABLE garantias_reclamos ADD COLUMN numero_sap TEXT`);
    await run(`CREATE INDEX IF NOT EXISTS idx_garantias_reclamos_factura ON garantias_reclamos(factura_marca)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_garantias_reclamos_sap ON garantias_reclamos(numero_sap)`);
    await run(`CREATE TABLE IF NOT EXISTS ot_facturas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ot TEXT NOT NULL,
        tipo TEXT NOT NULL DEFAULT 'cliente' CHECK (tipo IN ('cliente', 'marca')),
        numero TEXT NOT NULL,
        monto_neto REAL,
        concepto TEXT DEFAULT '',
        creado_por TEXT DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
        anulada_en DATETIME
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_facturas_ot ON ot_facturas(ot, anulada_en)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_facturas_numero ON ot_facturas(numero)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_facturas_tipo ON ot_facturas(tipo)`);
    if ((await all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'cambios'`)).length) {
        const subir = `UPDATE cambios SET version = version + 1 WHERE tema IN ('ot');`;
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_garantias_reclamos_ins AFTER INSERT ON garantias_reclamos BEGIN ${subir} END`);
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_garantias_reclamos_del AFTER DELETE ON garantias_reclamos BEGIN ${subir} END`);
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_garantias_reclamos_upd AFTER UPDATE ON garantias_reclamos BEGIN ${subir} END`);
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_ot_facturas_ins AFTER INSERT ON ot_facturas BEGIN ${subir} END`);
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_ot_facturas_upd AFTER UPDATE ON ot_facturas BEGIN ${subir} END`);
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_ot_facturas_del AFTER DELETE ON ot_facturas BEGIN ${subir} END`);
    }
}
module.exports = { up };
