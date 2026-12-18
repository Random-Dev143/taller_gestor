// db/migrations/032_turnos_codigo.js
// Cada turno tiene un código propio y legible: T-{año}-{número}, con el número correlativo dentro del año (T-2026-0001).
// El año es el de la creación del turno (hora de Argentina). Los turnos existentes se numeran en el orden en que se crearon.
// Idempotente.
async function up({ run, all }) {
    const cols = (await all(`PRAGMA table_info(turnos)`)).map(c => c.name);
    for (const [c, tipo] of [['anio', 'INTEGER'], ['numero', 'INTEGER'], ['codigo', 'TEXT']]) {
        if (!cols.includes(c)) await run(`ALTER TABLE turnos ADD COLUMN ${c} ${tipo}`);
    }
    const pendientes = await all(`SELECT id, CAST(strftime('%Y', datetime(creado_en, '-3 hours')) AS INTEGER) AS anio FROM turnos WHERE codigo IS NULL ORDER BY id`);
    const ultimo = {};
    for (const t of pendientes) {
        if (!(t.anio in ultimo)) ultimo[t.anio] = (await all(`SELECT COALESCE(MAX(numero), 0) AS n FROM turnos WHERE anio = ?`, [t.anio]))[0].n;
        const n = ++ultimo[t.anio];
        await run(`UPDATE turnos SET anio = ?, numero = ?, codigo = ? WHERE id = ?`, [t.anio, n, `T-${t.anio}-${String(n).padStart(4, '0')}`, t.id]);
    }
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_turnos_anio_numero ON turnos(anio, numero)`);
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_turnos_codigo ON turnos(codigo)`);
}
module.exports = { up };
