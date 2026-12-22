'use strict';
// Garantía: lo que es garantía se carga como garantía, y se reclama a la marca en un CLAIM con número.
// Un claim agrupa varias garantías (varias OT). Tablas satélite: no se toca `ordenes`.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run, all }) {
        const cols = (await all(`PRAGMA table_info(ot_compras)`)).map(c => c.name);
        if (!cols.includes('es_garantia')) await run(`ALTER TABLE ot_compras ADD COLUMN es_garantia INTEGER NOT NULL DEFAULT 0`);

        await run(`CREATE TABLE IF NOT EXISTS garantia_claims (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            numero TEXT NOT NULL UNIQUE,
            nota TEXT DEFAULT '',
            creado_por TEXT DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE TABLE IF NOT EXISTS ot_garantia_claim (
            ot TEXT PRIMARY KEY REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
            claim_id INTEGER NOT NULL REFERENCES garantia_claims(id) ON DELETE CASCADE ON UPDATE CASCADE,
            asignado_por TEXT DEFAULT '',
            asignado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_garantia_claim_claim ON ot_garantia_claim(claim_id)`);
    }
};
