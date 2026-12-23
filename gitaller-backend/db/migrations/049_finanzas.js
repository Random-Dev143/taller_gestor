'use strict';
// Finanzas: comprobantes de venta (facturas, notas de crédito/débito), cobranzas (recibos internos) con su imputación, cuenta
// corriente de clientes y bloqueo por deuda. Todo es ADITIVO: no se toca ninguna tabla de OT; en `clientes` solo se agregan columnas.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run, all }) {
        const cols = (await all(`PRAGMA table_info(clientes)`)).map(c => c.name);
        const add = async (n, def) => { if (!cols.includes(n)) await run(`ALTER TABLE clientes ADD COLUMN ${n} ${def}`); };
        await add('condicion_iva', 'INTEGER');                              // código ARCA de la condición frente al IVA (RG 5616)
        await add('plazo_dias', 'INTEGER');                                 // plazo de pago propio; vacío = el de Finanzas
        await add('limite_credito', 'REAL NOT NULL DEFAULT 0');             // 0 = sin límite
        await add('bloqueado', 'INTEGER NOT NULL DEFAULT 0');
        await add('bloqueo_motivo', `TEXT DEFAULT ''`);
        await add('bloqueado_por', 'TEXT');
        await add('bloqueado_en', 'DATETIME');

        await run(`CREATE TABLE IF NOT EXISTS fin_config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_comprobantes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT NOT NULL CHECK(tipo IN ('FA','FB','NCA','NCB','NDA','NDB','X')),   -- X = comprobante interno, no fiscal (no pasa por ARCA)
            pto_vta INTEGER NOT NULL DEFAULT 1,
            numero INTEGER,                                  -- numeración propia/ARCA; vacío mientras es borrador o si vino de otro sistema
            numero_texto TEXT DEFAULT '',                    -- como se muestra: 0001-00001234, o el número que se cargó a mano
            fecha TEXT NOT NULL, vencimiento TEXT,
            cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
            cliente_nombre TEXT NOT NULL, cuit TEXT DEFAULT '', condicion_iva INTEGER, domicilio TEXT DEFAULT '',
            neto REAL NOT NULL DEFAULT 0, iva REAL NOT NULL DEFAULT 0, no_gravado REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
            estado TEXT NOT NULL DEFAULT 'borrador' CHECK(estado IN ('borrador','emitido','anulado','facturado')),   -- facturado: un X que ya se incluyó en una factura
            modo TEXT NOT NULL DEFAULT 'externo' CHECK(modo IN ('externo','arca','interno')),
            origen TEXT NOT NULL DEFAULT 'manual' CHECK(origen IN ('manual','ot','presupuesto','mostrador')),
            origen_ref TEXT DEFAULT '',
            comprobante_asoc_id INTEGER REFERENCES fin_comprobantes(id) ON DELETE SET NULL,
            facturado_en_id INTEGER REFERENCES fin_comprobantes(id) ON DELETE SET NULL,   -- X que se factura "todo junto": la factura que lo incluye
            cae TEXT, cae_vto TEXT, arca_resultado TEXT, arca_obs TEXT,
            observaciones TEXT DEFAULT '',
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            emitido_por TEXT, emitido_en DATETIME,
            anulado_por TEXT, anulado_en DATETIME, anulado_motivo TEXT
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_comp_cliente ON fin_comprobantes(cliente_id, estado)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_comp_fecha ON fin_comprobantes(fecha, id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_comp_estado ON fin_comprobantes(estado, tipo)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_comp_origen ON fin_comprobantes(origen, origen_ref)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_comp_asoc ON fin_comprobantes(comprobante_asoc_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_comp_facturado ON fin_comprobantes(facturado_en_id)`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_comp_numero ON fin_comprobantes(tipo, pto_vta, numero) WHERE numero IS NOT NULL AND estado <> 'anulado'`);

        await run(`CREATE TABLE IF NOT EXISTS fin_comprobante_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            comprobante_id INTEGER NOT NULL REFERENCES fin_comprobantes(id) ON DELETE CASCADE,
            orden INTEGER NOT NULL DEFAULT 0,
            descripcion TEXT NOT NULL, cantidad REAL NOT NULL DEFAULT 1, precio_unitario REAL NOT NULL DEFAULT 0,   -- precio SIN IVA
            alicuota REAL NOT NULL DEFAULT 21, neto REAL NOT NULL DEFAULT 0, iva REAL NOT NULL DEFAULT 0,
            catalogo_id INTEGER REFERENCES catalogo_repuestos(id) ON DELETE SET NULL
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_items_comp ON fin_comprobante_items(comprobante_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_items_pieza ON fin_comprobante_items(catalogo_id)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_cobranzas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            numero INTEGER NOT NULL,                         -- recibo interno, correlativo
            fecha TEXT NOT NULL,
            cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE RESTRICT,
            cliente_nombre TEXT NOT NULL,
            medio TEXT NOT NULL DEFAULT 'efectivo' CHECK(medio IN ('efectivo','transferencia','cheque','tarjeta','retencion','otro')),
            importe REAL NOT NULL CHECK(importe > 0),
            referencia TEXT DEFAULT '', observaciones TEXT DEFAULT '',
            estado TEXT NOT NULL DEFAULT 'registrada' CHECK(estado IN ('registrada','anulada')),
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            anulado_por TEXT, anulado_en DATETIME, anulado_motivo TEXT
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_cobranzas_numero ON fin_cobranzas(numero)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_cobranzas_cliente ON fin_cobranzas(cliente_id, estado)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_cobranzas_fecha ON fin_cobranzas(fecha, id)`);

        await run(`CREATE TABLE IF NOT EXISTS fin_imputaciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            comprobante_id INTEGER NOT NULL REFERENCES fin_comprobantes(id) ON DELETE CASCADE,
            origen TEXT NOT NULL CHECK(origen IN ('cobranza','nc')),
            origen_id INTEGER NOT NULL,
            importe REAL NOT NULL CHECK(importe > 0),
            anulada INTEGER NOT NULL DEFAULT 0
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_imp_comp ON fin_imputaciones(comprobante_id, anulada)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_fin_imp_origen ON fin_imputaciones(origen, origen_id)`);
    }
};
