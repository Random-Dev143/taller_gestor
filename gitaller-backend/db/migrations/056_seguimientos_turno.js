'use strict';
// Agenda de llamadas: nuevo tipo de seguimiento «turno» (llamar a confirmar el turno, de 48 a 24 horas hábiles antes).
// El CHECK de `tipo` se amplía reconstruyendo la tabla (SQLite no lo permite con ALTER). Los hijos (contactos, encuestas) conservan su
// vínculo porque las claves foráneas se apagan durante la copia. Contrato: migración de `dev` (22–199), idempotente, indexada. No toca `ordenes`.
async function up({ run, all }) {
    const t = (await all(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'seguimientos'`))[0];
    if (!t) return;                       // la 028 todavía no corrió (se reintenta en la próxima pasada)
    if (!t.sql.includes(`'turno'`)) {
        await run('PRAGMA foreign_keys=OFF');
        try {
            await run(`DROP TABLE IF EXISTS seguimientos_nueva`);
            await run(`CREATE TABLE seguimientos_nueva (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tipo TEXT NOT NULL CHECK(tipo IN ('servicio','pdi','presupuesto','encuesta','inactivo','turno')),
                clave TEXT NOT NULL UNIQUE,
                cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
                patente TEXT,
                ot TEXT,
                turno_id INTEGER,
                documento_id INTEGER,
                fecha_objetivo TEXT NOT NULL,
                asignado_a TEXT DEFAULT '',
                estado TEXT NOT NULL DEFAULT 'pendiente' CHECK(estado IN ('pendiente','agendado','rechazado','cerrado')),
                resultado TEXT DEFAULT '',
                nota TEXT DEFAULT '',
                intentos INTEGER NOT NULL DEFAULT 0,
                datos TEXT DEFAULT '',
                creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
                cerrado_en DATETIME,
                cerrado_por TEXT DEFAULT ''
            )`);
            await run(`INSERT INTO seguimientos_nueva (id, tipo, clave, cliente_id, patente, ot, turno_id, documento_id, fecha_objetivo, asignado_a, estado, resultado, nota, intentos, datos, creado_en, cerrado_en, cerrado_por)
                SELECT id, tipo, clave, cliente_id, patente, ot, turno_id, documento_id, fecha_objetivo, asignado_a, estado, resultado, nota, intentos, datos, creado_en, cerrado_en, cerrado_por FROM seguimientos`);
            await run(`DROP TABLE seguimientos`);
            await run(`ALTER TABLE seguimientos_nueva RENAME TO seguimientos`);
        } finally {
            await run('PRAGMA foreign_keys=ON');
        }
    }
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_pendientes ON seguimientos(fecha_objetivo) WHERE estado = 'pendiente'`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_tipo_estado ON seguimientos(tipo, estado, fecha_objetivo)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_patente ON seguimientos(patente)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_cliente ON seguimientos(cliente_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_asignado ON seguimientos(asignado_a, estado)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_ot ON seguimientos(ot) WHERE ot IS NOT NULL`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_turno ON seguimientos(turno_id) WHERE turno_id IS NOT NULL`);
}
module.exports = { up };
