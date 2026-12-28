// db/migrations/203_garantia_plazos.js
// Fase 3 · plazos de garantía. Los plazos (límite de reclamo, conservación de la pieza) ahora se calculan desde las fechas;
// acá solo se agregan los dos hechos que se cargan a mano: cuándo se envió la pieza a la marca y cuándo se descartó.
// Contrato: migración de `dev-2` (200–299), idempotente. Las columnas fecha_limite_reclamo y conservar_hasta de 202 quedan sin uso.
async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(garantia_datos)`)).map(c => c.name);
    if (!cols.length) return;   // 202 todavía no corrió: no hay nada que ampliar
    if (!cols.includes('pieza_enviada')) await run(`ALTER TABLE garantia_datos ADD COLUMN pieza_enviada TEXT DEFAULT NULL`);
    if (!cols.includes('pieza_descartada')) await run(`ALTER TABLE garantia_datos ADD COLUMN pieza_descartada TEXT DEFAULT NULL`);
}
module.exports = { up };
