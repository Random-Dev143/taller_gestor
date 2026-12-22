'use strict';
// Registro del mantenimiento automático de la base (optimización, chequeo de integridad, compactación). Chico y con índice. Idempotente.
async function up({ run }) {
    await run(`CREATE TABLE IF NOT EXISTS mantenimiento_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fecha TEXT NOT NULL,            -- AAAA-MM-DD (día local en que corrió)
        creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        tarea TEXT NOT NULL,            -- optimize | quick_check | analyze | vacuum
        ok INTEGER NOT NULL DEFAULT 1,
        duracion_ms INTEGER,
        detalle TEXT
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_mantenimiento_tarea ON mantenimiento_log(tarea, id)`);
}
module.exports = { up };
