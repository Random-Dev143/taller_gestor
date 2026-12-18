// db/migrations/033_tablero_procesos.js
// Tablero de procesos: seguimiento semi automático de cada trabajo, del turno a la entrega.
//   turnos.requiere_diagnostico / diagnostico_hecho_*   el asesor lo tilda al dar el turno (servicio ligero = sin diagnóstico)
//   turno_repuestos      lista de repuestos del turno (texto + cantidad) con el check de "repuestos confirma / pre-pull"
//   ot_facturacion       N.º de factura y entrega de la OT (tabla aparte: `ordenes` la leen otros módulos)
//   clientes.cuenta_corriente
//   tablero_tarjetas     una tarjeta por turno (que sigue como OT) o por OT sin turno; guarda la etapa vigente
//   tablero_movimientos  HISTORIAL INALTERABLE de cada paso de la tarjeta (fecha y hora, quién, de qué etapa a cuál)
//   correo_config        pedido de repuestos por correo (SMTP). Tabla aparte: `configuracion` se publica entera en el login.
// Las OT que ya estaban finalizadas y controladas antes de esta versión se marcan como entregadas: el tablero arranca
// solo con lo que está en curso. Idempotente. Serie dev (022–199).
async function up({ run, all }) {
    const cols = async (t) => (await all(`PRAGMA table_info(${t})`)).map(c => c.name);
    const addCol = async (tabla, col, def) => { if (!(await cols(tabla)).includes(col)) await run(`ALTER TABLE ${tabla} ADD COLUMN ${col} ${def}`); };

    await addCol('turnos', 'requiere_diagnostico', 'INTEGER NOT NULL DEFAULT 0');
    await addCol('turnos', 'diagnostico_hecho_en', 'DATETIME');
    await addCol('turnos', 'diagnostico_hecho_por', `TEXT DEFAULT ''`);
    await addCol('turnos', 'diagnostico_nota', `TEXT DEFAULT ''`);
    await addCol('clientes', 'cuenta_corriente', 'INTEGER NOT NULL DEFAULT 0');

    await run(`CREATE TABLE IF NOT EXISTS turno_repuestos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        turno_id INTEGER NOT NULL REFERENCES turnos(id) ON DELETE CASCADE ON UPDATE CASCADE,
        descripcion TEXT NOT NULL,
        cantidad REAL NOT NULL DEFAULT 1,
        confirmado INTEGER NOT NULL DEFAULT 0,
        confirmado_en DATETIME,
        confirmado_por TEXT DEFAULT '',
        pedido_enviado_en DATETIME,
        creado_por TEXT DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
        quitado_en DATETIME,
        quitado_por TEXT DEFAULT ''
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_turno_repuestos_turno ON turno_repuestos(turno_id, quitado_en)`);

    await run(`CREATE TABLE IF NOT EXISTS ot_facturacion (
        ot TEXT PRIMARY KEY REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
        factura_nro TEXT,
        facturada_en DATETIME,
        facturada_por TEXT DEFAULT '',
        entregada_en DATETIME,
        entregada_por TEXT DEFAULT ''
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_facturacion_nro ON ot_facturacion(factura_nro)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ot_facturacion_entrega ON ot_facturacion(entregada_en)`);

    await run(`CREATE TABLE IF NOT EXISTS tablero_tarjetas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        clave TEXT NOT NULL UNIQUE,
        turno_id INTEGER REFERENCES turnos(id) ON DELETE SET NULL ON UPDATE CASCADE,
        ot TEXT REFERENCES ordenes(ot) ON DELETE SET NULL ON UPDATE CASCADE,
        etapa TEXT NOT NULL,
        subestado TEXT NOT NULL DEFAULT '',
        etapa_desde DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        creada_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        cerrada_en DATETIME,
        cerrada_motivo TEXT DEFAULT ''
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_tablero_tarjetas_abiertas ON tablero_tarjetas(cerrada_en, etapa)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_tablero_tarjetas_turno ON tablero_tarjetas(turno_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_tablero_tarjetas_ot ON tablero_tarjetas(ot)`);

    await run(`CREATE TABLE IF NOT EXISTS tablero_movimientos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tarjeta_id INTEGER NOT NULL REFERENCES tablero_tarjetas(id) ON DELETE CASCADE,
        ts DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        etapa_de TEXT,
        etapa_a TEXT NOT NULL,
        subestado TEXT NOT NULL DEFAULT '',
        origen TEXT NOT NULL DEFAULT 'auto',
        usuario TEXT NOT NULL DEFAULT 'sistema',
        causa TEXT NOT NULL DEFAULT ''
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_tablero_mov_tarjeta ON tablero_movimientos(tarjeta_id, id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_tablero_mov_ts ON tablero_movimientos(ts)`);
    await run(`CREATE TRIGGER IF NOT EXISTS tablero_mov_no_update BEFORE UPDATE ON tablero_movimientos
               BEGIN SELECT RAISE(ABORT, 'El historial del tablero es de solo agregado: no se puede modificar.'); END`);
    await run(`CREATE TRIGGER IF NOT EXISTS tablero_mov_no_delete BEFORE DELETE ON tablero_movimientos
               WHEN EXISTS (SELECT 1 FROM tablero_tarjetas WHERE id = OLD.tarjeta_id)
               BEGIN SELECT RAISE(ABORT, 'El historial del tablero es de solo agregado: no se puede borrar.'); END`);

    await run(`CREATE TABLE IF NOT EXISTS correo_config (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        activo INTEGER NOT NULL DEFAULT 0,
        destinatario TEXT DEFAULT '',
        remitente TEXT DEFAULT '',
        asunto TEXT DEFAULT 'Pedido de repuestos',
        smtp_host TEXT DEFAULT '',
        smtp_puerto INTEGER DEFAULT 587,
        smtp_seguro INTEGER DEFAULT 0,
        smtp_usuario TEXT DEFAULT '',
        smtp_clave TEXT DEFAULT ''
    )`);
    await run(`INSERT OR IGNORE INTO correo_config (id) VALUES (1)`);

    // Lo que ya estaba cerrado antes del tablero no vuelve a aparecer en "a facturar".
    await run(`INSERT OR IGNORE INTO ot_facturacion (ot, factura_nro, entregada_en, entregada_por)
               SELECT ot, NULL, COALESCE(fecha_cierre, CURRENT_TIMESTAMP), 'previo al tablero'
               FROM ordenes WHERE controlada = 1 AND estado_actual = 'Finalizada'`);
}
module.exports = { up };
