'use strict';
// Contabilidad: plan de cuentas, asientos (libro diario), períodos y cierres. Los asientos de los demás módulos se generan solos
// (a partir de comprobantes, cobranzas, compras, pagos, caja y cheques) y NUNCA se borran: se corrigen con un contraasiento.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
const plan = require('../plan_base');
module.exports = {
    async up({ run, get }) {
        await run(`CREATE TABLE IF NOT EXISTS con_cuentas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            codigo TEXT NOT NULL,
            nombre TEXT NOT NULL,
            tipo TEXT NOT NULL CHECK(tipo IN ('activo','pasivo','patrimonio','ingreso','egreso')),
            imputable INTEGER NOT NULL DEFAULT 1 CHECK(imputable IN (0,1)),
            rol TEXT,                                          -- puesto que cumple en los asientos automáticos (único)
            activa INTEGER NOT NULL DEFAULT 1 CHECK(activa IN (0,1)),
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_con_cuentas_codigo ON con_cuentas(codigo)`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_con_cuentas_rol ON con_cuentas(rol) WHERE rol IS NOT NULL`);
        for (const [codigo, nombre, tipo, imputable, rol] of plan) {
            if (!(await get(`SELECT 1 AS x FROM con_cuentas WHERE codigo = ?`, [codigo]))) await run(`INSERT INTO con_cuentas (codigo, nombre, tipo, imputable, rol) VALUES (?, ?, ?, ?, ?)`, [codigo, nombre, tipo, imputable, rol]);
        }

        await run(`CREATE TABLE IF NOT EXISTS con_asientos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            numero INTEGER NOT NULL,
            fecha TEXT NOT NULL,                               -- AAAA-MM-DD
            descripcion TEXT NOT NULL,
            origen TEXT NOT NULL DEFAULT 'manual',             -- manual | venta | xfact | cobranza | compra | pago | mov | chdep | chdeb ...
            origen_ref INTEGER,
            estado TEXT NOT NULL DEFAULT 'registrado' CHECK(estado IN ('registrado','anulado')),   -- anulado: ya tiene su contraasiento
            contra_de INTEGER REFERENCES con_asientos(id) ON DELETE RESTRICT,                       -- si es un contraasiento, el que revierte
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_con_asientos_numero ON con_asientos(numero)`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_con_asientos_vigente ON con_asientos(origen, origen_ref) WHERE origen <> 'manual' AND estado = 'registrado' AND contra_de IS NULL`);
        await run(`CREATE INDEX IF NOT EXISTS idx_con_asientos_fecha ON con_asientos(fecha, numero)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_con_asientos_origen ON con_asientos(origen, origen_ref)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_con_asientos_contra ON con_asientos(contra_de)`);

        await run(`CREATE TABLE IF NOT EXISTS con_asiento_lineas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            asiento_id INTEGER NOT NULL REFERENCES con_asientos(id) ON DELETE CASCADE,
            cuenta_id INTEGER NOT NULL REFERENCES con_cuentas(id) ON DELETE RESTRICT,
            debe REAL NOT NULL DEFAULT 0 CHECK(debe >= 0),
            haber REAL NOT NULL DEFAULT 0 CHECK(haber >= 0),
            detalle TEXT DEFAULT ''
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_con_lineas_asiento ON con_asiento_lineas(asiento_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_con_lineas_cuenta ON con_asiento_lineas(cuenta_id)`);

        await run(`CREATE TABLE IF NOT EXISTS con_periodos (
            periodo TEXT PRIMARY KEY,                          -- AAAA-MM
            estado TEXT NOT NULL DEFAULT 'cerrado' CHECK(estado IN ('abierto','cerrado')),
            cerrado_por TEXT, cerrado_en DATETIME, reabierto_por TEXT, reabierto_en DATETIME, motivo TEXT DEFAULT ''
        )`);
    }
};
