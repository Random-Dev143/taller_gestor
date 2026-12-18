// db/migrations/025_documentos_de_turno.js
// Los presupuestos/PDFs se pueden cargar desde el turno, antes de que exista la OT.
// ot_documentos pasa a aceptar `ot` vacío con `turno_id` (uno de los dos es obligatorio);
// al generar la OT desde el turno, los documentos se pasan a la OT (ver turnos.service).
// SQLite no cambia NOT NULL con ALTER: se reconstruye la tabla copiando todo. Idempotente.
async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(ot_documentos)`)).map(c => c.name);
    if (cols.includes('turno_id')) return;
    await run('PRAGMA foreign_keys=OFF');
    try {
        // Si una corrida anterior se cortó a mitad de camino quedó esta tabla temporal: se descarta y se rehace.
        await run(`DROP TABLE IF EXISTS ot_documentos_nueva`);
        await run(`CREATE TABLE ot_documentos_nueva (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ot TEXT REFERENCES ordenes(ot) ON UPDATE CASCADE ON DELETE CASCADE,
            turno_id INTEGER REFERENCES turnos(id) ON DELETE CASCADE,
            tipo TEXT NOT NULL DEFAULT 'presupuesto' CHECK(tipo IN ('presupuesto','otro')),
            version INTEGER NOT NULL DEFAULT 1,
            es_revision INTEGER NOT NULL DEFAULT 0,
            revision_motivo TEXT DEFAULT '',
            nombre_original TEXT DEFAULT '',
            ruta_relativa TEXT NOT NULL,
            tamano INTEGER DEFAULT 0,
            monto REAL,
            estado_presupuesto TEXT DEFAULT 'pendiente'
                CHECK(estado_presupuesto IN ('pendiente','aprobado','aprobado_parcial','rechazado')),
            estado_actualizado_en DATETIME,
            subido_por TEXT DEFAULT '',
            subido_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            borrado_en DATETIME,
            borrado_por TEXT,
            borrado_motivo TEXT,
            CHECK(ot IS NOT NULL OR turno_id IS NOT NULL)
        )`);
        await run(`INSERT INTO ot_documentos_nueva (id, ot, tipo, version, es_revision, revision_motivo, nombre_original, ruta_relativa, tamano, monto,
                estado_presupuesto, estado_actualizado_en, subido_por, subido_en, borrado_en, borrado_por, borrado_motivo)
            SELECT id, ot, tipo, version, es_revision, revision_motivo, nombre_original, ruta_relativa, tamano, monto,
                estado_presupuesto, estado_actualizado_en, subido_por, subido_en, borrado_en, borrado_por, borrado_motivo FROM ot_documentos`);
        await run(`DROP TABLE ot_documentos`);
        await run(`ALTER TABLE ot_documentos_nueva RENAME TO ot_documentos`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_documentos_ot ON ot_documentos(ot)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_documentos_turno ON ot_documentos(turno_id)`);
    } finally {
        await run('PRAGMA foreign_keys=ON');
    }
}
module.exports = { up };
