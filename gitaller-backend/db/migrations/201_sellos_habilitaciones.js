// db/migrations/201_sellos_habilitaciones.js
// Fase 1 · Sellado de la OT y habilitación de modificación con dos personas distintas. Solo crea objetos nuevos.
//   · os_sellos: una OT sellada (la sella el jefe de taller) ya no se modifica sin una habilitación.
//   · os_habilitaciones: pedido de habilitar la modificación de una OT sellada. Se abre con dos aprobaciones de personas
//     distintas, vence a los N minutos (por defecto 30) y se usa una sola vez.
async function up({ run }) {
    await run(`CREATE TABLE IF NOT EXISTS os_sellos (
        ot TEXT PRIMARY KEY,
        sellada_en DATETIME NOT NULL,
        sellada_por TEXT NOT NULL,
        sellada_por_id TEXT NOT NULL DEFAULT ''
    )`);
    await run(`CREATE TABLE IF NOT EXISTS os_habilitaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ot TEXT NOT NULL,
        causa TEXT NOT NULL,
        solicitante TEXT NOT NULL,
        solicitante_id TEXT NOT NULL DEFAULT '',
        creada_en DATETIME NOT NULL,
        aprobador_1 TEXT, aprobador_1_id TEXT, aprobado_1_en DATETIME, aprobado_1_como TEXT,
        aprobador_2 TEXT, aprobador_2_id TEXT, aprobado_2_en DATETIME, aprobado_2_como TEXT,
        estado TEXT NOT NULL DEFAULT 'pendiente' CHECK(estado IN ('pendiente','habilitada','usada','vencida','rechazada')),
        habilitada_en DATETIME,
        vence_en DATETIME,
        usos INTEGER NOT NULL DEFAULT 0,
        usada_en DATETIME,
        rechazada_por TEXT
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_os_habilitaciones_ot ON os_habilitaciones(ot, estado)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_os_habilitaciones_estado ON os_habilitaciones(estado, creada_en)`);
}
module.exports = { up };
