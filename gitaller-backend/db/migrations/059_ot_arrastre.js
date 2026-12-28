'use strict';
// Facturación de arrastre: OT entregadas antes de empezar a usar el libro que ya se facturaron por fuera (se importan más adelante, como historial).
//   · ot_arrastre: las OT marcadas como arrastre. No alertan ni suman en «por facturar».
// Contrato: migración de `dev` (22–199), idempotente, indexada. No toca `ordenes`.
async function up({ run, all }) {
    await run(`CREATE TABLE IF NOT EXISTS ot_arrastre (
        ot TEXT PRIMARY KEY,
        fecha_corte TEXT NOT NULL,
        marcado_por TEXT DEFAULT '',
        marcado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_arrastre_corte ON ot_arrastre(fecha_corte)`);
    if ((await all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'cambios'`)).length) {
        const subir = `UPDATE cambios SET version = version + 1 WHERE tema IN ('ot');`;
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_ot_arrastre_ins AFTER INSERT ON ot_arrastre BEGIN ${subir} END`);
        await run(`CREATE TRIGGER IF NOT EXISTS cambios_ot_arrastre_del AFTER DELETE ON ot_arrastre BEGIN ${subir} END`);
    }
}
module.exports = { up };
