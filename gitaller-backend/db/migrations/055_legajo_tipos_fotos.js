'use strict';
// Legajo digital de la OT: además de presupuestos, ahora guarda OT (orden de cierre), OC, FA, fotos, informes técnicos y otros.
// El CHECK de `tipo` se amplía reconstruyendo la tabla (SQLite no lo permite con ALTER) y se suma `nota` (descripción de una foto).
// Las órdenes de cierre que ya se habían guardado como «otro» pasan a «ot».
// Contrato: migración de `dev` (22–199), idempotente, todo indexado. No toca `ordenes`.
const TIPOS = `'presupuesto','ot','oc','fa','foto','informe','otro'`;

async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(ot_documentos)`)).map(c => c.name);
    if (!cols.includes('turno_id')) return;   // la 025 todavía no corrió (se reintenta en la próxima pasada)
    const sql = ((await all(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ot_documentos'`))[0] || {}).sql || '';
    if (!(cols.includes('nota') && sql.includes(`'foto'`))) {
        await run('PRAGMA foreign_keys=OFF');
        try {
            await run(`DROP TABLE IF EXISTS ot_documentos_nueva`);
            await run(`CREATE TABLE ot_documentos_nueva (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ot TEXT REFERENCES ordenes(ot) ON UPDATE CASCADE ON DELETE CASCADE,
                turno_id INTEGER REFERENCES turnos(id) ON DELETE CASCADE,
                tipo TEXT NOT NULL DEFAULT 'presupuesto' CHECK(tipo IN (${TIPOS})),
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
                nota TEXT DEFAULT '',
                CHECK(ot IS NOT NULL OR turno_id IS NOT NULL)
            )`);
            await run(`INSERT INTO ot_documentos_nueva (id, ot, turno_id, tipo, version, es_revision, revision_motivo, nombre_original, ruta_relativa, tamano, monto,
                    estado_presupuesto, estado_actualizado_en, subido_por, subido_en, borrado_en, borrado_por, borrado_motivo)
                SELECT id, ot, turno_id, tipo, version, es_revision, revision_motivo, nombre_original, ruta_relativa, tamano, monto,
                    estado_presupuesto, estado_actualizado_en, subido_por, subido_en, borrado_en, borrado_por, borrado_motivo FROM ot_documentos`);
            await run(`DROP TABLE ot_documentos`);
            await run(`ALTER TABLE ot_documentos_nueva RENAME TO ot_documentos`);
        } finally {
            await run('PRAGMA foreign_keys=ON');
        }
    }
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_documentos_ot ON ot_documentos(ot)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_documentos_turno ON ot_documentos(turno_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_documentos_ot_tipo ON ot_documentos(ot, tipo, borrado_en)`);
    await run(`UPDATE ot_documentos SET tipo = 'ot' WHERE tipo = 'otro' AND nombre_original LIKE 'Orden de cierre%'`);
}
module.exports = { up };
