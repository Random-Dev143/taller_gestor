const fs = require('fs');
const path = require('path');
const { db, run, all, get, withTransaction } = require('./connection');

// Si una migración falla, el arranque sigue (config/database.js solo lo imprime) pero la base queda a medio actualizar: acá se guarda
// cuál fue y por qué, para dejarlo en errores.log y mostrarlo en los errores internos en vez de fallar en silencio.
const estado = { fallida: null };

async function ensureMigrationsTable() {
    await run(`CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        aplicada_en DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
}

function cargarMigraciones() {
    const dir = path.join(__dirname, 'migrations');
    return fs.readdirSync(dir)
        .filter(f => f.endsWith('.js'))
        .sort() // el prefijo numérico (001_, 002_...) define el orden de aplicación
        .map(f => ({ id: f.replace('.js', ''), mod: require(path.join(dir, f)) }));
}

// Cada migración es idempotente por diseño (verifica columnas/tablas antes de tocar
// nada, igual que hacía la vieja migrarEstructura()), así que es seguro que en una
// instalación existente se re-evalúen todas la primera vez que arranca con este
// sistema: las que ya estaban aplicadas no van a hacer nada, y quedan igual
// registradas en schema_migrations para no volver a evaluarlas en el próximo boot.
async function migrar() {
    await run('PRAGMA foreign_keys = ON');
    const modo = await get('PRAGMA journal_mode = WAL');
    await run('PRAGMA busy_timeout = 5000');
    // Ajustes de rendimiento que NO tocan la integridad de los datos:
    //  - cache_size: 16 MB de caché de páginas (antes ~2 MB), para que las consultas repetidas no relean el disco.
    //  - temp_store: los ordenamientos temporales se hacen en memoria en vez de crear archivos temporales.
    //  - synchronous=NORMAL (solo con WAL confirmado): menos esperas de disco en cada escritura. La base NUNCA queda corrupta; ante un
    //    corte de luz en el peor caso se pierden los últimos segundos de cambios confirmados. Para volver al modo más estricto: 'FULL'.
    await run('PRAGMA cache_size = -16000');
    await run('PRAGMA temp_store = MEMORY');
    if (String((modo && modo.journal_mode) || '').toLowerCase() === 'wal') await run('PRAGMA synchronous = NORMAL');

    await ensureMigrationsTable();
    const aplicadas = new Set((await all(`SELECT id FROM schema_migrations`)).map(r => r.id));
    const migraciones = cargarMigraciones();

    for (const { id, mod } of migraciones) {
        if (aplicadas.has(id)) continue;
        console.log(`⏳ Aplicando migración: ${id}`);
        try {
            await mod.up({ db, run, all, get, withTransaction });
            await run(`INSERT INTO schema_migrations (id) VALUES (?)`, [id]);
            console.log(`✅ Migración aplicada: ${id}`);
        } catch (error) {
            console.error(`❌ Error en migración ${id}:`, error.message);
            estado.fallida = { id, mensaje: String(error.message || error) };
            try { require('../services/errores').registrar(`MIGRACIÓN ${id} FALLÓ`, null, error); } catch (_) { /* el registro nunca debe tapar el error original */ }
            throw error;
        }
    }
}

module.exports = { migrar, estado };
