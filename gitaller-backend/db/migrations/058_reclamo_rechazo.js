'use strict';
// Garantía / PDI: si la marca rechaza el claim no habrá factura a la marca y tiene que quedar la causa.
//   · garantias_reclamos.rechazo_causa / rechazo_en / rechazo_por.
// Contrato: migración de `dev` (22–199), idempotente, indexada. No toca `ordenes`.
async function up({ run, all }) {
    const t = await all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'garantias_reclamos'`);
    if (!t.length) return;     // la 018 todavía no corrió
    const cols = (await all(`PRAGMA table_info(garantias_reclamos)`)).map(c => c.name);
    for (const [c, tipo] of [['rechazo_causa', 'TEXT'], ['rechazo_en', 'DATETIME'], ['rechazo_por', 'TEXT']]) {
        if (!cols.includes(c)) await run(`ALTER TABLE garantias_reclamos ADD COLUMN ${c} ${tipo}`);
    }
    await run(`CREATE INDEX IF NOT EXISTS idx_garantias_reclamos_rechazo ON garantias_reclamos(rechazo_en)`);
}
module.exports = { up };
