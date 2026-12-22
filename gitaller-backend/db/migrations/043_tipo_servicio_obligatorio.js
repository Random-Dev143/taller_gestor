'use strict';
// Ajuste de Configuración: exigir al menos un tipo de servicio al crear o editar una OT (por defecto SÍ).
// Es lo que alimenta las estadísticas de motivos de ingreso y el próximo service. Idempotente.
async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(configuracion)`)).map(c => c.name);
    if (!cols.includes('tipo_servicio_obligatorio')) await run(`ALTER TABLE configuracion ADD COLUMN tipo_servicio_obligatorio INTEGER DEFAULT 1`);
    await run(`UPDATE configuracion SET tipo_servicio_obligatorio = 1 WHERE tipo_servicio_obligatorio IS NULL`);
}
module.exports = { up };
