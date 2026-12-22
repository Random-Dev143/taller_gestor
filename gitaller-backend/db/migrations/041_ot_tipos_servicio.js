'use strict';
// Una OT puede tener VARIOS tipos de servicio (p. ej. Servicio M1 + Reparación cargo cliente).
// Tabla satélite `ot_tipos_servicio` (no se toca `ordenes`): ordenes.tipo_servicio queda como "principal" (el primero elegido)
// para no romper lo que ya lo lee. Se copia lo ya cargado.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS ot_tipos_servicio (
            ot TEXT NOT NULL REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
            tipo TEXT NOT NULL,
            orden INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (ot, tipo)
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_tipos_servicio_tipo ON ot_tipos_servicio(tipo, ot)`);
        await run(`INSERT OR IGNORE INTO ot_tipos_servicio (ot, tipo, orden)
                   SELECT ot, tipo_servicio, 0 FROM ordenes WHERE tipo_servicio IS NOT NULL AND tipo_servicio != ''`);
        // turnos.ot se consulta en muchos listados (¿esta OT vino con turno?) y no tenía índice.
        await run(`CREATE INDEX IF NOT EXISTS idx_turnos_ot ON turnos(ot) WHERE ot IS NOT NULL`);
    }
};
