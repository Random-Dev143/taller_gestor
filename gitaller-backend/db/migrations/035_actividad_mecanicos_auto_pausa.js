'use strict';
// La marca "lo pausó el sistema (almuerzo), hay que reanudarlo solo" estaba en la actividad, entonces al volver del
// almuerzo se reanudaba a TODOS los de la tarea que estuvieran pausados, aunque uno de ellos nunca hubiera estado
// trabajando (o la hubiera pausado él a propósito). Ahora la marca es de cada mecánico.
// Contrato: migración de `dev` (22–199), idempotente. No se toca `ordenes`.
module.exports = {
    async up({ run, all }) {
        const cols = (await all(`PRAGMA table_info(actividad_mecanicos)`)).map(c => c.name);
        if (!cols.includes('auto_pausa')) await run(`ALTER TABLE actividad_mecanicos ADD COLUMN auto_pausa INTEGER NOT NULL DEFAULT 0`);
    }
};
