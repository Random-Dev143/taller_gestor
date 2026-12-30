'use strict';
// Sesiones revocables: usuarios.sesion_desde (segundos Unix). Un token emitido antes de ese instante deja de servir.
// Se actualiza al cerrar sesión y al cambiar la contraseña de la cuenta. Idempotente.
module.exports = {
    async up({ run, all }) {
        const cols = await all(`PRAGMA table_info(usuarios)`);
        if (!cols.some(c => c.name === 'sesion_desde')) await run(`ALTER TABLE usuarios ADD COLUMN sesion_desde INTEGER NOT NULL DEFAULT 0`);
    }
};
