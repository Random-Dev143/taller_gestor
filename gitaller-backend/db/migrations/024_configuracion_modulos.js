// db/migrations/024_configuracion_modulos.js
// Ajustes de módulos del taller (se editan desde Configuración):
//   minutos_por_ut           cuánto dura 1 UT del SRT (por defecto 6 minutos)
//   repuestos_modo           'apagado' (por defecto) | 'directo' (el asesor/jefe registra lo usado) |
//                            'con_confirmacion' (repuestos confirma lo pedido)
//   repuestos_control_stock  0 (por defecto): el catálogo se arma de a poco y no hay stock;
//                            1: lotes, kardex y descuento de stock (para cuando se pueda cargar el stock).
// Idempotente.
async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(configuracion)`)).map(c => c.name);
    const add = async (col, def) => { if (!cols.includes(col)) await run(`ALTER TABLE configuracion ADD COLUMN ${col} ${def}`); };
    await add('minutos_por_ut', 'REAL DEFAULT 6');
    await add('repuestos_modo', `TEXT DEFAULT 'apagado'`);
    await add('repuestos_control_stock', 'INTEGER DEFAULT 0');
    await run(`UPDATE configuracion SET minutos_por_ut = 6 WHERE minutos_por_ut IS NULL`);
    await run(`UPDATE configuracion SET repuestos_modo = 'apagado' WHERE repuestos_modo IS NULL OR repuestos_modo NOT IN ('apagado','directo','con_confirmacion')`);
    await run(`UPDATE configuracion SET repuestos_control_stock = 0 WHERE repuestos_control_stock IS NULL`);
}
module.exports = { up };
