// db/migrations/053_presupuesto_ot.js
// Presupuesto asociado a una OT: presupuestos.ot (la OT a la que pertenece) y presupuestos.documento_id (el PDF que quedó
// guardado en el legajo de la OT/unidad, en ot_documentos). Contrato: migración de `dev` (22–199), idempotente, indexada. No toca `ordenes`.
async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(presupuestos)`)).map((c) => c.name);
    if (!cols.includes('ot')) await run(`ALTER TABLE presupuestos ADD COLUMN ot TEXT`);
    if (!cols.includes('documento_id')) await run(`ALTER TABLE presupuestos ADD COLUMN documento_id INTEGER`);
    await run(`CREATE INDEX IF NOT EXISTS idx_presupuestos_ot ON presupuestos(ot) WHERE ot IS NOT NULL`);
    await run(`CREATE INDEX IF NOT EXISTS idx_presupuestos_documento ON presupuestos(documento_id) WHERE documento_id IS NOT NULL`);
}

module.exports = { up };
