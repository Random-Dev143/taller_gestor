// Planificación de capacidad:
//   turnos.mecanico_legajo               Mecánico (o jefe) que se prevé que haga el trabajo del turno.
//   configuracion.horas_productivas_dia  Horas de trabajo efectivo por persona y día (8 por defecto).
// Idempotente: se puede re-evaluar sin romper nada.
async function up({ run, all }) {
    const cols = async (t) => (await all(`PRAGMA table_info(${t})`)).map(c => c.name);
    if (!(await cols('turnos')).includes('mecanico_legajo')) {
        await run(`ALTER TABLE turnos ADD COLUMN mecanico_legajo TEXT REFERENCES legajos(legajo) ON UPDATE CASCADE ON DELETE SET NULL`);
    }
    if (!(await cols('configuracion')).includes('horas_productivas_dia')) {
        await run(`ALTER TABLE configuracion ADD COLUMN horas_productivas_dia REAL DEFAULT 8`);
        await run(`UPDATE configuracion SET horas_productivas_dia = 8 WHERE horas_productivas_dia IS NULL`);
    }
    await run(`CREATE INDEX IF NOT EXISTS idx_turnos_mecanico ON turnos(mecanico_legajo)`);
}

module.exports = { up };
