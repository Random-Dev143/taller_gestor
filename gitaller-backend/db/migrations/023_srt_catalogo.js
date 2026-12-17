// db/migrations/023_srt_catalogo.js
// Catálogo de operaciones SRT (código de operación + descripción + tiempo en UT). 1 UT = 6 minutos.
// Se va completando a medida que se usan las operaciones (alta desde el propio buscador) o por importación.
async function up({ run }) {
    await run(`CREATE TABLE IF NOT EXISTS srt_operaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        codigo TEXT NOT NULL,
        codigo_norm TEXT NOT NULL UNIQUE,
        descripcion TEXT NOT NULL,
        ut REAL NOT NULL DEFAULT 0 CHECK(ut >= 0),
        grupo TEXT DEFAULT NULL,
        busqueda TEXT NOT NULL DEFAULT '',
        estado TEXT NOT NULL DEFAULT 'Activo' CHECK(estado IN ('Activo', 'Inactivo')),
        creado_por TEXT NOT NULL DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
        actualizado_por TEXT DEFAULT NULL,
        actualizado_en DATETIME DEFAULT NULL,
        usos INTEGER NOT NULL DEFAULT 0,
        ultimo_uso DATETIME DEFAULT NULL
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_srt_codigo_norm ON srt_operaciones(codigo_norm)`);
}

module.exports = { up };
