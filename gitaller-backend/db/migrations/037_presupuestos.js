'use strict';
// Presupuestos sin turno: el cliente pide un presupuesto y todavía no hay turno ni OT.
// Tablas satélite (no se toca `ordenes` ni `turnos`). Importes siempre sin IVA.
// Número "00000048-1" = correlativo + versión (cada ampliación o cambio es una versión nueva).
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS presupuestos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            numero INTEGER NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            estado TEXT NOT NULL DEFAULT 'solicitado'
                CHECK(estado IN ('solicitado','enviado','aprobado','aprobado_parcial','rechazado','anulado')),
            fecha TEXT NOT NULL,
            valido_hasta TEXT,
            cliente TEXT NOT NULL,
            cuit TEXT DEFAULT '',
            domicilio TEXT DEFAULT '',
            contacto_nombre TEXT DEFAULT '',
            telefono TEXT DEFAULT '',
            correo TEXT DEFAULT '',
            unidad TEXT DEFAULT '',
            chasis TEXT DEFAULT '',
            patente TEXT DEFAULT '',
            descripcion TEXT DEFAULT '',
            cond_venta TEXT NOT NULL DEFAULT 'contado' CHECK(cond_venta IN ('contado','cta_cte')),
            ing_brutos TEXT DEFAULT '',
            nota TEXT DEFAULT '',
            medio TEXT DEFAULT '',
            monto_mano_obra REAL NOT NULL DEFAULT 0,
            monto_repuestos REAL NOT NULL DEFAULT 0,
            monto_cargos_directos REAL NOT NULL DEFAULT 0,
            monto_total REAL NOT NULL DEFAULT 0,
            monto_aprobado REAL,
            motivo_cierre TEXT DEFAULT '',
            asesor_legajo TEXT,
            turno_id INTEGER REFERENCES turnos(id) ON DELETE SET NULL ON UPDATE CASCADE,
            enviado_en DATETIME,
            respondido_en DATETIME,
            creado_por TEXT DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_presupuestos_num_ver ON presupuestos(numero, version)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_presupuestos_estado ON presupuestos(estado)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_presupuestos_patente ON presupuestos(patente)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_presupuestos_cliente ON presupuestos(cliente)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_presupuestos_turno ON presupuestos(turno_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_presupuestos_fecha ON presupuestos(fecha)`);

        await run(`CREATE TABLE IF NOT EXISTS presupuesto_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            presupuesto_id INTEGER NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE ON UPDATE CASCADE,
            orden INTEGER NOT NULL DEFAULT 0,
            tipo TEXT NOT NULL DEFAULT 'repuesto' CHECK(tipo IN ('repuesto','mano_obra','cargo_directo')),
            cantidad REAL NOT NULL DEFAULT 1,
            detalle TEXT NOT NULL,
            precio_unitario REAL NOT NULL DEFAULT 0,
            importe REAL NOT NULL DEFAULT 0
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_presupuesto_items_p ON presupuesto_items(presupuesto_id)`);

        await run(`CREATE TABLE IF NOT EXISTS presupuesto_eventos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            presupuesto_id INTEGER NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE ON UPDATE CASCADE,
            tipo TEXT NOT NULL,
            detalle TEXT DEFAULT '',
            usuario TEXT DEFAULT '',
            ts DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_presupuesto_eventos_p ON presupuesto_eventos(presupuesto_id)`);
    }
};
