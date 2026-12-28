// db/migrations/202_os_fase2.js
// Fase 2 · OT extendida y Orden de Cierre. Solo crea objetos nuevos (no toca `ordenes`).
//   · os_datos: datos de la OT que pide el manual (retorno, contrato, preorden, hora prometida, falla del cliente, campañas, costo estimado, km de salida, prueba de ruta).
//   · os_operaciones: líneas Requerimiento / Diagnóstico / Operación (SRT, UT, cargo). La baja es lógica, con motivo.
//   · garantia_datos / garantia_piezas: lo que lleva el Anexo de garantía (códigos, autorización previa, causa y corrección, pieza retirada).
//   · unidades_datos: VAN, concesionario vendedor, motor, año/tipo, fin de garantía y última lectura de horas motor.
//   · documentos_impresos: cada impresión (tipo, revisión, copia n.°, sello de integridad, quién).
// Contrato: migración de `dev-2` (200–299), idempotente, todo indexado.
async function up({ run }) {
    await run(`CREATE TABLE IF NOT EXISTS os_datos (
        ot TEXT PRIMARY KEY REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
        retorno INTEGER NOT NULL DEFAULT 0,
        ot_origen_retorno TEXT DEFAULT NULL,
        contrato_mantenimiento INTEGER NOT NULL DEFAULT 0,
        preorden TEXT NOT NULL DEFAULT '',
        hora_prometida TEXT DEFAULT NULL,
        hora_reprogramada TEXT DEFAULT NULL,
        falla_cliente TEXT NOT NULL DEFAULT '',
        fecha_falla TEXT DEFAULT NULL,
        pmp_verificado INTEGER DEFAULT NULL,
        pmp_referencia TEXT NOT NULL DEFAULT '',
        costo_estimado_modo TEXT NOT NULL DEFAULT 'a_presupuestar' CHECK(costo_estimado_modo IN ('a_presupuestar','monto')),
        costo_estimado_monto REAL DEFAULT NULL,
        presupuesto_nro TEXT NOT NULL DEFAULT '',
        km_salida INTEGER DEFAULT NULL,
        prueba_ruta INTEGER NOT NULL DEFAULT 0,
        actualizado_en DATETIME DEFAULT NULL,
        actualizado_por TEXT NOT NULL DEFAULT ''
    )`);
    await run(`CREATE TABLE IF NOT EXISTS os_operaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ot TEXT NOT NULL REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
        orden INTEGER NOT NULL DEFAULT 0,
        requerimiento TEXT NOT NULL DEFAULT '',
        diagnostico TEXT NOT NULL DEFAULT '',
        srt TEXT NOT NULL DEFAULT '',
        descripcion TEXT NOT NULL DEFAULT '',
        ut REAL NOT NULL DEFAULT 0 CHECK(ut >= 0),
        cargo TEXT NOT NULL DEFAULT 'C' CHECK(cargo IN ('C','G','I')),
        actividad_id INTEGER DEFAULT NULL,
        baja INTEGER NOT NULL DEFAULT 0,
        baja_motivo TEXT NOT NULL DEFAULT '',
        baja_por TEXT NOT NULL DEFAULT '',
        baja_en DATETIME DEFAULT NULL,
        creado_por TEXT NOT NULL DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_os_operaciones_ot ON os_operaciones(ot, baja, orden)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_os_operaciones_actividad ON os_operaciones(actividad_id) WHERE actividad_id IS NOT NULL`);
    await run(`CREATE TABLE IF NOT EXISTS garantia_datos (
        ot TEXT PRIMARY KEY REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
        cuenta TEXT NOT NULL DEFAULT '',
        codigo_averia TEXT NOT NULL DEFAULT '',
        codigo_inconveniente TEXT NOT NULL DEFAULT '',
        autorizacion_nro TEXT NOT NULL DEFAULT '',
        autorizacion_monto REAL DEFAULT NULL,
        autorizacion_estado TEXT NOT NULL DEFAULT '',
        causa TEXT NOT NULL DEFAULT '',
        correccion TEXT NOT NULL DEFAULT '',
        fecha_reparacion TEXT DEFAULT NULL,
        fecha_limite_reclamo TEXT DEFAULT NULL,
        fecha_pago TEXT DEFAULT NULL,
        conservar_hasta TEXT DEFAULT NULL,
        envio_scrap TEXT DEFAULT NULL,
        actualizado_en DATETIME DEFAULT NULL,
        actualizado_por TEXT NOT NULL DEFAULT ''
    )`);
    await run(`CREATE TABLE IF NOT EXISTS garantia_piezas (
        ot_cargo_id INTEGER PRIMARY KEY REFERENCES ot_cargos(id) ON DELETE CASCADE,
        ot TEXT NOT NULL,
        es_causante INTEGER NOT NULL DEFAULT 0,
        retirada_etiqueta TEXT NOT NULL DEFAULT '',
        retirada_ubicacion TEXT NOT NULL DEFAULT '',
        retirada_fecha TEXT DEFAULT NULL
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_garantia_piezas_ot ON garantia_piezas(ot)`);
    await run(`CREATE TABLE IF NOT EXISTS unidades_datos (
        patente TEXT PRIMARY KEY,
        van TEXT NOT NULL DEFAULT '',
        concesionario_vendedor TEXT NOT NULL DEFAULT '',
        motor TEXT NOT NULL DEFAULT '',
        anio_tipo TEXT NOT NULL DEFAULT '',
        fin_garantia TEXT DEFAULT NULL,
        horas_motor_ultima INTEGER DEFAULT NULL,
        actualizado_en DATETIME DEFAULT NULL
    )`);
    await run(`CREATE TABLE IF NOT EXISTS documentos_impresos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ot TEXT NOT NULL,
        tipo TEXT NOT NULL CHECK(tipo IN ('ingreso','dorso','cierre','garantia')),
        revision INTEGER NOT NULL DEFAULT 1,
        copia_numero INTEGER NOT NULL DEFAULT 1,
        hash_doc TEXT NOT NULL DEFAULT '',
        usuario TEXT NOT NULL DEFAULT '',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_documentos_impresos_ot ON documentos_impresos(ot, tipo, id)`);
}
module.exports = { up };
