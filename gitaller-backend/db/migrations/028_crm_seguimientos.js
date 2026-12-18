// db/migrations/028_crm_seguimientos.js
// CRM de posventa (0.1.14). Serie dev (022–199). Idempotente. Todo con índices para que las listas y tableros sean livianos.
//   · ordenes.tipo_servicio / horas_motor      → tipo de servicio (los 13 de docs/dev-2/DEFINICIONES.md) y horas de motor al ingreso.
//   · unidades.*                                → intervalos de servicio por unidad, último servicio manual y fechas de entrega/inicio de garantía.
//   · srt_operaciones.es_servicio               → marca "esta operación es un servicio" (se aprende como la clase de servicio).
//   · seguimientos + seguimiento_contactos      → motor único de llamadas: próximo servicio, PDI, presupuestos 48 h, encuestas, clientes inactivos.
//   · encuestas_respuestas                      → nota 1–10 de la encuesta de satisfacción (base del NPS interno).
//   · reclamos + reclamo_acciones               → reclamos de clientes con acciones, responsable y cumplimiento.
//   · retrabajos_detalle                        → componente, reparación original, operario y solución de cada retrabajo (satélite de ordenes).
async function up({ run, all }) {
    const cols = async (t) => (await all(`PRAGMA table_info(${t})`)).map(c => c.name);
    const agregar = async (tabla, columna, def) => {
        if (!(await cols(tabla)).includes(columna)) await run(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${def}`);
    };

    await agregar('ordenes', 'tipo_servicio', 'TEXT');
    await agregar('ordenes', 'horas_motor', 'INTEGER');
    await run(`CREATE INDEX IF NOT EXISTS idx_ordenes_tipo_servicio ON ordenes(tipo_servicio) WHERE tipo_servicio IS NOT NULL`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ordenes_patente_apertura ON ordenes(patente, fecha_apertura)`);

    await agregar('unidades', 'intervalo_km', 'INTEGER');
    await agregar('unidades', 'intervalo_horas_motor', 'INTEGER');
    await agregar('unidades', 'intervalo_meses', 'INTEGER');
    await agregar('unidades', 'ult_servicio_fecha', 'TEXT');
    await agregar('unidades', 'ult_servicio_km', 'INTEGER');
    await agregar('unidades', 'ult_servicio_hs', 'INTEGER');
    await agregar('unidades', 'fecha_entrega', 'TEXT');
    await agregar('unidades', 'inicio_garantia', 'TEXT');
    await agregar('unidades', 'fecha_entrega_origen', 'TEXT');

    await agregar('srt_operaciones', 'es_servicio', 'INTEGER NOT NULL DEFAULT 0');

    await agregar('configuracion', 'crm_anticipo_dias', 'INTEGER DEFAULT 7');
    await agregar('configuracion', 'crm_intervalo_meses', 'INTEGER DEFAULT 12');
    await agregar('configuracion', 'crm_presupuesto_horas', 'INTEGER DEFAULT 48');
    await agregar('configuracion', 'nps_objetivo', 'REAL DEFAULT 85');

    await run(`CREATE TABLE IF NOT EXISTS seguimientos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo TEXT NOT NULL CHECK(tipo IN ('servicio','pdi','presupuesto','encuesta','inactivo')),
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
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_pendientes ON seguimientos(fecha_objetivo) WHERE estado = 'pendiente'`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_tipo_estado ON seguimientos(tipo, estado, fecha_objetivo)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_patente ON seguimientos(patente)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_cliente ON seguimientos(cliente_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_asignado ON seguimientos(asignado_a, estado)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seguimientos_ot ON seguimientos(ot) WHERE ot IS NOT NULL`);

    await run(`CREATE TABLE IF NOT EXISTS seguimiento_contactos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seguimiento_id INTEGER NOT NULL REFERENCES seguimientos(id) ON DELETE CASCADE,
        fecha DATETIME DEFAULT CURRENT_TIMESTAMP,
        usuario TEXT DEFAULT '',
        resultado TEXT NOT NULL,
        nota TEXT DEFAULT ''
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seg_contactos_seg ON seguimiento_contactos(seguimiento_id, id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_seg_contactos_usuario ON seguimiento_contactos(usuario, fecha)`);

    await run(`CREATE TABLE IF NOT EXISTS encuestas_respuestas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seguimiento_id INTEGER UNIQUE REFERENCES seguimientos(id) ON DELETE SET NULL,
        ot TEXT NOT NULL,
        patente TEXT,
        cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
        asesor_legajo TEXT,
        nota INTEGER NOT NULL CHECK(nota BETWEEN 1 AND 10),
        comentario TEXT DEFAULT '',
        cargada_por TEXT DEFAULT '',
        fecha DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_encuestas_ot ON encuestas_respuestas(ot)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_encuestas_fecha ON encuestas_respuestas(fecha)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_encuestas_asesor ON encuestas_respuestas(asesor_legajo, fecha)`);

    await run(`CREATE TABLE IF NOT EXISTS reclamos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fecha TEXT NOT NULL,
        cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
        cliente_nombre TEXT DEFAULT '',
        patente TEXT,
        ot TEXT,
        canal TEXT DEFAULT '',
        descripcion TEXT NOT NULL,
        estado TEXT NOT NULL DEFAULT 'abierto' CHECK(estado IN ('abierto','resuelto')),
        resolucion TEXT DEFAULT '',
        creado_por TEXT DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
        resuelto_en DATETIME,
        resuelto_por TEXT DEFAULT ''
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_reclamos_estado ON reclamos(estado, fecha)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_reclamos_cliente ON reclamos(cliente_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_reclamos_patente ON reclamos(patente)`);

    await run(`CREATE TABLE IF NOT EXISTS reclamo_acciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        reclamo_id INTEGER NOT NULL REFERENCES reclamos(id) ON DELETE CASCADE,
        accion TEXT NOT NULL,
        responsable TEXT DEFAULT '',
        fecha_compromiso TEXT,
        cumplida_en DATETIME,
        cumplida_por TEXT DEFAULT '',
        nota TEXT DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_reclamo_acciones_reclamo ON reclamo_acciones(reclamo_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_reclamo_acciones_pend ON reclamo_acciones(fecha_compromiso) WHERE cumplida_en IS NULL`);

    await run(`CREATE TABLE IF NOT EXISTS retrabajos_detalle (
        ot TEXT PRIMARY KEY REFERENCES ordenes(ot) ON UPDATE CASCADE ON DELETE CASCADE,
        componente TEXT DEFAULT '',
        reparacion_origen TEXT DEFAULT '',
        operario_legajo TEXT,
        causa TEXT DEFAULT '',
        solucion TEXT DEFAULT '',
        actualizado_por TEXT DEFAULT '',
        actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_retrabajos_operario ON retrabajos_detalle(operario_legajo)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_retrabajos_componente ON retrabajos_detalle(componente)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ordenes_retrabajo ON ordenes(ot_retrabajo_origen) WHERE es_retrabajo = 1`);
}
module.exports = { up };
