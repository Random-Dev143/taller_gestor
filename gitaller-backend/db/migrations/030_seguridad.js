// db/migrations/030_seguridad.js
// Seguridad de acceso (0.1.15). Serie dev (022–199). Idempotente.
//   · login_intentos: fallos de inicio de sesión por cuenta, para el bloqueo temporal (5 fallos → 15 minutos).
//   · seguridad_eventos: registro de inicios de sesión, fallos, bloqueos y backups. Nunca guarda contraseñas ni datos del cliente.
//   · configuracion.backup_cifrado: los backups automáticos se guardan cifrados (AES-256-GCM) cuando está en 1.
async function up({ run, all }) {
    await run(`CREATE TABLE IF NOT EXISTS login_intentos (
        email TEXT PRIMARY KEY,
        fallos INTEGER NOT NULL DEFAULT 0,
        primer_fallo DATETIME,
        bloqueado_hasta DATETIME
    )`);
    await run(`CREATE TABLE IF NOT EXISTS seguridad_eventos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts DATETIME DEFAULT CURRENT_TIMESTAMP,
        tipo TEXT NOT NULL,
        usuario TEXT DEFAULT '',
        ip TEXT DEFAULT '',
        detalle TEXT DEFAULT ''
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguridad_eventos_ts ON seguridad_eventos(ts)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguridad_eventos_tipo ON seguridad_eventos(tipo, ts)`);
    const cols = (await all(`PRAGMA table_info(configuracion)`)).map(c => c.name);
    if (!cols.includes('backup_cifrado')) await run(`ALTER TABLE configuracion ADD COLUMN backup_cifrado INTEGER DEFAULT 0`);
}
module.exports = { up };
