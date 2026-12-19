'use strict';
// Preferencias de cada usuario sobre qué indicadores del tablero de procesos quiere ver (rueda de activar/desactivar).
// Sin fila = activo. Contrato: migración de `dev` (22–199), idempotente, indexada.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS tablero_indicadores_pref (
            usuario TEXT NOT NULL,
            indicador TEXT NOT NULL,
            activo INTEGER NOT NULL DEFAULT 1,
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (usuario, indicador)
        )`);
    }
};
