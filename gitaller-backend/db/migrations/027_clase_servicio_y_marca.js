// db/migrations/027_clase_servicio_y_marca.js
// Clasificación del servicio POR TAREA (no por OT: una OT puede tener un servicio y una reparación de frenos):
//   'ligero' (por defecto) | 'regular' | 'pesado' | 'electrico'
// Se elige al crear la tarea y se guarda en la operación del SRT (srt_operaciones.clase_servicio), de modo que
// la próxima vez que se use esa operación la clase venga sola. Qué clases entran en la métrica de servicios
// en plazo es configurable (configuracion.eficiencia_clases, por defecto solo 'ligero').
// El plazo corre desde que el mecánico comienza la tarea (primer tiempos_actividad.inicio) y es de reloj corrido.
// Marca blanca: nombre de la marca y de la métrica configurables (vacío = no se nombra ninguna marca).
// Solo ALTER ... ADD COLUMN e índices: idempotente y sin reconstruir tablas (serie dev 022–199).
async function up({ run, all }) {
    const tiene = async (tabla, col) => (await all(`PRAGMA table_info(${tabla})`)).some(c => c.name === col);
    const add = async (tabla, col, def) => { if (!(await tiene(tabla, col))) await run(`ALTER TABLE ${tabla} ADD COLUMN ${col} ${def}`); };
    const CLASES = `('ligero','regular','pesado','electrico')`;

    await add('actividades', 'clase_servicio', `TEXT NOT NULL DEFAULT 'ligero' CHECK(clase_servicio IN ${CLASES})`);
    await add('actividades', 'srt_id', 'INTEGER REFERENCES srt_operaciones(id) ON DELETE SET NULL');
    await add('srt_operaciones', 'clase_servicio', `TEXT DEFAULT NULL CHECK(clase_servicio IS NULL OR clase_servicio IN ${CLASES})`);

    await add('configuracion', 'marca_nombre', `TEXT DEFAULT ''`);
    await add('configuracion', 'eficiencia_nombre', `TEXT DEFAULT ''`);
    await add('configuracion', 'eficiencia_meta_pct', 'REAL DEFAULT 100');
    await add('configuracion', 'eficiencia_clases', `TEXT DEFAULT 'ligero'`);
    await add('configuracion', 'eficiencia_horas', 'REAL DEFAULT 24');
    await run(`UPDATE configuracion SET marca_nombre = '' WHERE marca_nombre IS NULL`);
    await run(`UPDATE configuracion SET eficiencia_nombre = '' WHERE eficiencia_nombre IS NULL`);
    await run(`UPDATE configuracion SET eficiencia_meta_pct = 100 WHERE eficiencia_meta_pct IS NULL`);
    await run(`UPDATE configuracion SET eficiencia_clases = 'ligero' WHERE eficiencia_clases IS NULL OR eficiencia_clases = ''`);
    await run(`UPDATE configuracion SET eficiencia_horas = 24 WHERE eficiencia_horas IS NULL`);

    // La métrica recorre las tareas de las OT cerradas del período, filtrando por clase.
    await run(`CREATE INDEX IF NOT EXISTS idx_actividades_ot_clase ON actividades(ot, clase_servicio)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_actividades_srt ON actividades(srt_id) WHERE srt_id IS NOT NULL`);
    await run(`CREATE INDEX IF NOT EXISTS idx_tiempos_actividad_act ON tiempos_actividad(actividad_id, inicio, fin)`);
}
module.exports = { up };
