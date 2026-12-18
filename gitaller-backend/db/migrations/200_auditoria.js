// db/migrations/200_auditoria.js
// Fase 1 · Identidad y auditoría (serie 2xx del contrato dev / dev-2). Solo crea objetos nuevos. Idempotente.
//   · bitacora: registro de solo agregado. Cada fila lleva el hash de la anterior (cadena), así que
//     cambiar, borrar o intercalar una fila rompe la cadena y la verificación lo detecta.
//   · bitacora_anclas: hash de cierre de cada día, para guardarlo FUERA del equipo (detecta que se recortó el final de la cadena).
//   · cumplimiento_config: ajustes de cumplimiento (clave/valor).
//   · Triggers: la base misma se niega a modificar o borrar filas de la bitácora.
async function up({ run }) {
    await run(`CREATE TABLE IF NOT EXISTS bitacora (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        creado_en DATETIME NOT NULL,
        entidad TEXT NOT NULL,
        entidad_id TEXT NOT NULL DEFAULT '',
        accion TEXT NOT NULL,
        antes TEXT,
        despues TEXT,
        causa TEXT NOT NULL DEFAULT '',
        usuario TEXT NOT NULL DEFAULT '',
        usuario_id TEXT NOT NULL DEFAULT '',
        legajo TEXT NOT NULL DEFAULT '',
        canal TEXT NOT NULL DEFAULT '',
        ip TEXT NOT NULL DEFAULT '',
        ruta TEXT NOT NULL DEFAULT '',
        hash_prev TEXT NOT NULL,
        hash TEXT NOT NULL
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_bitacora_entidad ON bitacora(entidad, entidad_id, id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_bitacora_usuario ON bitacora(usuario_id, id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_bitacora_creado ON bitacora(creado_en)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_bitacora_accion ON bitacora(accion, id)`);

    await run(`CREATE TRIGGER IF NOT EXISTS bitacora_no_update BEFORE UPDATE ON bitacora
               BEGIN SELECT RAISE(ABORT, 'La bitácora es de solo agregado: no se puede modificar.'); END`);
    await run(`CREATE TRIGGER IF NOT EXISTS bitacora_no_delete BEFORE DELETE ON bitacora
               BEGIN SELECT RAISE(ABORT, 'La bitácora es de solo agregado: no se puede borrar.'); END`);

    await run(`CREATE TABLE IF NOT EXISTS bitacora_anclas (
        fecha TEXT PRIMARY KEY,
        ultimo_id INTEGER NOT NULL,
        hash TEXT NOT NULL,
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE TRIGGER IF NOT EXISTS bitacora_anclas_no_update BEFORE UPDATE ON bitacora_anclas
               BEGIN SELECT RAISE(ABORT, 'Las anclas no se pueden modificar.'); END`);
    await run(`CREATE TRIGGER IF NOT EXISTS bitacora_anclas_no_delete BEFORE DELETE ON bitacora_anclas
               BEGIN SELECT RAISE(ABORT, 'Las anclas no se pueden borrar.'); END`);

    await run(`CREATE TABLE IF NOT EXISTS cumplimiento_config (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL DEFAULT ''
    )`);
    for (const [clave, valor] of [['identidad_estricta', '0'], ['causa_obligatoria_cerradas', '1'], ['bloqueo_inactividad_min', '0'], ['habilitacion_minutos', '30']]) {
        await run(`INSERT OR IGNORE INTO cumplimiento_config (clave, valor) VALUES (?, ?)`, [clave, valor]);
    }
}
module.exports = { up };
