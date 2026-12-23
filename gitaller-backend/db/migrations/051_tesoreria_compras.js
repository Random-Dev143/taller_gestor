'use strict';
// Tesorería (cajas, bancos, movimientos, arqueos, extractos y cheques) y Compras (comprobantes de proveedores y órdenes de pago).
// Los saldos de caja y banco NO se guardan: salen de las líneas de los asientos de la cuenta contable de cada caja o banco.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run, all, get }) {
        const colsCob = (await all(`PRAGMA table_info(fin_cobranzas)`)).map(c => c.name);
        if (!colsCob.includes('tesoreria_id')) await run(`ALTER TABLE fin_cobranzas ADD COLUMN tesoreria_id INTEGER`);

        await run(`CREATE TABLE IF NOT EXISTS fin_tesorerias (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT NOT NULL CHECK(tipo IN ('caja','banco')),
            nombre TEXT NOT NULL,
            banco TEXT DEFAULT '', nro_cuenta TEXT DEFAULT '', cbu TEXT DEFAULT '',
            cuenta_id INTEGER NOT NULL REFERENCES con_cuentas(id) ON DELETE RESTRICT,
            activa INTEGER NOT NULL DEFAULT 1 CHECK(activa IN (0,1)),
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_tes_cuenta ON fin_tesorerias(cuenta_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_tes_tipo ON fin_tesorerias(tipo, activa)`);

        // Una caja y un banco de arranque, enlazados a las cuentas base del plan (el contador puede cambiarlos o agregar más).
        if (!(await get(`SELECT 1 AS x FROM fin_tesorerias LIMIT 1`))) {
            for (const [rol, tipo, nombre] of [['caja', 'caja', 'Caja principal'], ['banco', 'banco', 'Banco cuenta corriente']]) {
                const c = await get(`SELECT id FROM con_cuentas WHERE rol = ?`, [rol]);
                if (c) await run(`INSERT INTO fin_tesorerias (tipo, nombre, cuenta_id) VALUES (?, ?, ?)`, [tipo, nombre, c.id]);
            }
        }

        await run(`CREATE TABLE IF NOT EXISTS fin_caja_movimientos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            fecha TEXT NOT NULL,
            tipo TEXT NOT NULL CHECK(tipo IN ('ingreso','egreso','transferencia')),
            tesoreria_id INTEGER NOT NULL REFERENCES fin_tesorerias(id) ON DELETE RESTRICT,   -- caja o banco que se mueve (origen en una transferencia)
            tesoreria_destino_id INTEGER REFERENCES fin_tesorerias(id) ON DELETE RESTRICT,
            cuenta_id INTEGER REFERENCES con_cuentas(id) ON DELETE RESTRICT,                  -- contrapartida (gasto, ingreso, etc.); vacío en transferencias
            importe REAL NOT NULL CHECK(importe > 0),
            concepto TEXT NOT NULL, referencia TEXT DEFAULT '',
            estado TEXT NOT NULL DEFAULT 'registrado' CHECK(estado IN ('registrado','anulado')),
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            anulado_por TEXT, anulado_en DATETIME, anulado_motivo TEXT
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_mov_tes ON fin_caja_movimientos(tesoreria_id, fecha)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_mov_destino ON fin_caja_movimientos(tesoreria_destino_id)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_arqueos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tesoreria_id INTEGER NOT NULL REFERENCES fin_tesorerias(id) ON DELETE RESTRICT,
            fecha TEXT NOT NULL,
            saldo_sistema REAL NOT NULL, contado REAL NOT NULL, diferencia REAL NOT NULL,
            detalle TEXT DEFAULT '',                           -- JSON con el conteo por denominación
            observaciones TEXT DEFAULT '',
            movimiento_id INTEGER REFERENCES fin_caja_movimientos(id) ON DELETE SET NULL,   -- ajuste por diferencia, si se registró
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_arq_tes ON fin_arqueos(tesoreria_id, fecha)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_extractos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tesoreria_id INTEGER NOT NULL REFERENCES fin_tesorerias(id) ON DELETE CASCADE,
            fecha TEXT NOT NULL, descripcion TEXT DEFAULT '', referencia TEXT DEFAULT '',
            importe REAL NOT NULL,                             -- + acreditación, − débito
            linea_id INTEGER REFERENCES con_asiento_lineas(id) ON DELETE SET NULL,           -- línea de asiento con la que se conciliado
            conciliado_por TEXT, conciliado_en DATETIME,
            importado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_ext_tes ON fin_extractos(tesoreria_id, fecha)`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_ext_linea ON fin_extractos(linea_id) WHERE linea_id IS NOT NULL`);

        await run(`CREATE TABLE IF NOT EXISTS fin_cheques (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT NOT NULL CHECK(tipo IN ('recibido','emitido')),
            numero TEXT NOT NULL, banco TEXT DEFAULT '', librador TEXT DEFAULT '',
            importe REAL NOT NULL CHECK(importe > 0),
            fecha_emision TEXT, fecha_pago TEXT,               -- fecha_pago: cuándo se puede cobrar (cheque diferido)
            estado TEXT NOT NULL DEFAULT 'cartera' CHECK(estado IN ('cartera','depositado','endosado','rechazado','pendiente','debitado','anulado')),
            cobranza_id INTEGER REFERENCES fin_cobranzas(id) ON DELETE SET NULL,
            pago_id INTEGER,
            tesoreria_id INTEGER REFERENCES fin_tesorerias(id) ON DELETE SET NULL,   -- banco donde se depositó o del que se emite
            fecha_estado TEXT, observaciones TEXT DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_chq_estado ON fin_cheques(tipo, estado, fecha_pago)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_chq_cobranza ON fin_cheques(cobranza_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_chq_pago ON fin_cheques(pago_id)`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_chq_numero ON fin_cheques(tipo, banco, numero) WHERE estado <> 'anulado'`);

        await run(`CREATE TABLE IF NOT EXISTS fin_compras (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT NOT NULL CHECK(tipo IN ('FA','FB','FC','NCA','NCB','NCC','NDA','NDB','NDC','R')),   -- R: recibo, ticket u otro sin IVA discriminado
            proveedor_id INTEGER NOT NULL REFERENCES repuestos_proveedores(id) ON DELETE RESTRICT,
            proveedor_nombre TEXT NOT NULL, cuit TEXT DEFAULT '',
            numero_texto TEXT NOT NULL,
            fecha TEXT NOT NULL,                               -- fecha del comprobante
            fecha_imputacion TEXT NOT NULL,                    -- mes en que entra al Libro IVA compras
            vencimiento TEXT,
            neto REAL NOT NULL DEFAULT 0, iva REAL NOT NULL DEFAULT 0, no_gravado REAL NOT NULL DEFAULT 0,
            perc_iva REAL NOT NULL DEFAULT 0, perc_iibb REAL NOT NULL DEFAULT 0, otros_tributos REAL NOT NULL DEFAULT 0,
            total REAL NOT NULL,
            cuenta_id INTEGER REFERENCES con_cuentas(id) ON DELETE RESTRICT,   -- cuenta de gasto o compra; vacío = «Compras de repuestos»
            comprobante_asoc_id INTEGER REFERENCES fin_compras(id) ON DELETE SET NULL,
            recepcion_id INTEGER REFERENCES repuestos_recepciones(id) ON DELETE SET NULL,
            estado TEXT NOT NULL DEFAULT 'emitido' CHECK(estado IN ('emitido','anulado')),
            observaciones TEXT DEFAULT '',
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            anulado_por TEXT, anulado_en DATETIME, anulado_motivo TEXT
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_compras_numero ON fin_compras(proveedor_id, tipo, numero_texto) WHERE estado <> 'anulado'`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_compras_imputacion ON fin_compras(fecha_imputacion, estado)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_compras_prov ON fin_compras(proveedor_id, estado)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_compras_venc ON fin_compras(vencimiento, estado)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_compras_recepcion ON fin_compras(recepcion_id)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_compra_alicuotas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            compra_id INTEGER NOT NULL REFERENCES fin_compras(id) ON DELETE CASCADE,
            alicuota REAL NOT NULL, neto REAL NOT NULL, iva REAL NOT NULL
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_compra_ali ON fin_compra_alicuotas(compra_id)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_pagos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            numero INTEGER NOT NULL,                           -- orden de pago interna, correlativa
            fecha TEXT NOT NULL,
            proveedor_id INTEGER NOT NULL REFERENCES repuestos_proveedores(id) ON DELETE RESTRICT,
            proveedor_nombre TEXT NOT NULL,
            medio TEXT NOT NULL DEFAULT 'efectivo' CHECK(medio IN ('efectivo','transferencia','cheque_propio','cheque_tercero','otro')),
            importe REAL NOT NULL CHECK(importe > 0),          -- deuda que cancela
            retenciones REAL NOT NULL DEFAULT 0,               -- parte que se retiene (no sale de la caja)
            tesoreria_id INTEGER REFERENCES fin_tesorerias(id) ON DELETE RESTRICT,
            referencia TEXT DEFAULT '', observaciones TEXT DEFAULT '',
            estado TEXT NOT NULL DEFAULT 'registrado' CHECK(estado IN ('registrado','anulado')),
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            anulado_por TEXT, anulado_en DATETIME, anulado_motivo TEXT
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_pagos_numero ON fin_pagos(numero)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_pagos_prov ON fin_pagos(proveedor_id, estado)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_pagos_fecha ON fin_pagos(fecha, id)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_compra_imputaciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            compra_id INTEGER NOT NULL REFERENCES fin_compras(id) ON DELETE CASCADE,
            origen TEXT NOT NULL CHECK(origen IN ('pago','nc')),
            origen_id INTEGER NOT NULL,
            importe REAL NOT NULL CHECK(importe > 0),
            anulada INTEGER NOT NULL DEFAULT 0
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_cimp_compra ON fin_compra_imputaciones(compra_id, anulada)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_cimp_origen ON fin_compra_imputaciones(origen, origen_id)`);
    }
};
