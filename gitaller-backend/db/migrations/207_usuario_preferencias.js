'use strict';
// Preferencias de cada usuario que lo siguen a cualquier PC (por ahora: accesos favoritos del menú). Idempotente.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS usuario_preferencias (
            usuario_id TEXT NOT NULL,
            clave TEXT NOT NULL,
            valor TEXT NOT NULL DEFAULT '',
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (usuario_id, clave)
        )`);
    }
};
