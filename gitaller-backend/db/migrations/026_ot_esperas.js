// db/migrations/026_ot_esperas.js
// Esperas de una OT con fecha estimada de regreso (repuesto, trabajo de terceros o confirmación del cliente).
// Tabla satélite: NO se toca `ordenes` (la leen otros módulos, entre ellos dev-2, ver docs/dev-2/CONTRATO.md).
//   · tipo: 'repuestos' | 'terceros' | 'cliente'
//   · hasta NULL = espera vigente (como mucho una por OT: índice único parcial)
//   · fecha_estimada: día (YYYY-MM-DD) en que se espera tener el repuesto / la reparación / la respuesta
//   · cierre_motivo: 'aceptada' (alguien confirmó que la situación cambió) | 'cambio_estado' | 'cancelada'
// Idempotente. Serie dev (022–199).
async function up({ run }) {
    await run(`CREATE TABLE IF NOT EXISTS ot_esperas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ot TEXT NOT NULL REFERENCES ordenes(ot) ON UPDATE CASCADE ON DELETE CASCADE,
        tipo TEXT NOT NULL CHECK(tipo IN ('repuestos','terceros','cliente')),
        fecha_estimada TEXT,
        nota TEXT DEFAULT '',
        desde DATETIME DEFAULT CURRENT_TIMESTAMP,
        creado_por TEXT DEFAULT '',
        hasta DATETIME,
        cierre_motivo TEXT,
        cerrado_por TEXT
    )`);
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_ot_esperas_vigente ON ot_esperas(ot) WHERE hasta IS NULL`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_esperas_ot ON ot_esperas(ot, id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_esperas_vigentes_fecha ON ot_esperas(fecha_estimada) WHERE hasta IS NULL`);
}
module.exports = { up };
