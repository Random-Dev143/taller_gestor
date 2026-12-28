'use strict';
// Recordatorios de turno por mail: un registro por turno avisado (evita mandar dos veces) y el motivo si falló.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS recordatorios_turno (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            turno_id INTEGER NOT NULL,
            destino TEXT NOT NULL DEFAULT '',
            estado TEXT NOT NULL DEFAULT 'enviado' CHECK(estado IN ('enviado','error')),
            detalle TEXT NOT NULL DEFAULT '',
            intentos INTEGER NOT NULL DEFAULT 1,
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_recordatorios_turno ON recordatorios_turno(turno_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_recordatorios_estado ON recordatorios_turno(estado, id)`);
    }
};
