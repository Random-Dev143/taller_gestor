// db/migrations/022_repuestos_pedidos_y_reversos.js
// Completa el módulo de repuestos sobre la 013:
//   · Pone al día las bases que ya habían corrido la 013 VIEJA (la de la rama `repuestos`): reconstruye
//     movimientos_stock y ot_cargos con el esquema nuevo conservando todos sus datos.
//   · Agrega las columnas de búsqueda del catálogo (np_norm, busqueda) y las rellena.
//   · Crea ot_cargos_lotes (de qué lotes salió cada pieza, para poder revertir una entrega).
//   · Hace el kardex de SOLO AGREGADO con triggers.
// Es idempotente: en una base nueva (013 ya con el esquema final) solo crea lo que falta.

const normalizarTexto = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const normalizarNp = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function up({ run, all, get }) {
    const cols = async (t) => (await all(`PRAGMA table_info(${t})`)).map(c => c.name);
    const sqlDe = async (t) => ((await get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, [t])) || {}).sql || '';

    // ── 1) Catálogo: columnas de búsqueda ──
    const colsCat = await cols('catalogo_repuestos');
    if (!colsCat.includes('np_norm')) await run(`ALTER TABLE catalogo_repuestos ADD COLUMN np_norm TEXT DEFAULT NULL`);
    if (!colsCat.includes('busqueda')) await run(`ALTER TABLE catalogo_repuestos ADD COLUMN busqueda TEXT DEFAULT NULL`);
    const sinBusqueda = await all(`SELECT id, np, np_alternativo, descripcion, marca, categoria FROM catalogo_repuestos WHERE busqueda IS NULL OR np_norm IS NULL`);
    for (const c of sinBusqueda) {
        const busqueda = normalizarTexto([c.np, c.np_alternativo, c.descripcion, c.marca, c.categoria, normalizarNp(c.np), normalizarNp(c.np_alternativo)].filter(Boolean).join(' '));
        await run(`UPDATE catalogo_repuestos SET np_norm = ?, busqueda = ? WHERE id = ?`, [normalizarNp(c.np), busqueda, c.id]);
    }
    await run(`CREATE INDEX IF NOT EXISTS idx_catalogo_np_norm ON catalogo_repuestos(np_norm)`);

    // ── 2) Kardex del esquema viejo -> nuevo (agrega tipos de movimiento y la identidad de quien lo hizo) ──
    if (!(await sqlDe('movimientos_stock')).includes('Reverso_Salida_OT')) {
        await run(`ALTER TABLE movimientos_stock RENAME TO movimientos_stock_old`);
        await run(`CREATE TABLE movimientos_stock (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            catalogo_id INTEGER NOT NULL,
            lote_id INTEGER DEFAULT NULL,
            tipo_movimiento TEXT NOT NULL CHECK(tipo_movimiento IN ('Ingreso_Excel', 'Ingreso_Manual', 'Ingreso_Compra', 'Ajuste_Positivo', 'Ajuste_Negativo', 'Salida_OT', 'Reverso_Salida_OT')),
            cantidad REAL NOT NULL,
            costo_unitario REAL NOT NULL,
            precio_venta REAL NOT NULL,
            saldo_stock REAL NOT NULL,
            referencia TEXT DEFAULT NULL,
            cargo_id INTEGER DEFAULT NULL,
            motivo TEXT DEFAULT NULL,
            legajo_usuario TEXT DEFAULT NULL,
            usuario_id INTEGER DEFAULT NULL,
            usuario_nombre TEXT NOT NULL DEFAULT '',
            fecha_movimiento DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT
        )`);
        await run(`INSERT INTO movimientos_stock (id, catalogo_id, lote_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock, referencia, legajo_usuario, usuario_nombre, fecha_movimiento)
                   SELECT id, catalogo_id, lote_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock, referencia, legajo_usuario, COALESCE(legajo_usuario, ''), fecha_movimiento
                   FROM movimientos_stock_old`);
        await run(`DROP TABLE movimientos_stock_old`);
        await run(`CREATE INDEX IF NOT EXISTS idx_movimientos_catalogo ON movimientos_stock(catalogo_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_movimientos_fecha ON movimientos_stock(fecha_movimiento)`);
    }

    // ── 3) Cargos del esquema viejo -> nuevo (los viejos se entregaban en el acto: quedan "entregado") ──
    if (!(await cols('ot_cargos')).includes('estado')) {
        await run(`ALTER TABLE ot_cargos RENAME TO ot_cargos_old`);
        await run(`CREATE TABLE ot_cargos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ot TEXT NOT NULL,
            tipo_cargo TEXT NOT NULL CHECK(tipo_cargo IN ('Catalogo', 'Compra_Directa', 'Servicio_Tercero')),
            catalogo_id INTEGER DEFAULT NULL,
            np_referencia TEXT DEFAULT NULL,
            descripcion_cargo TEXT NOT NULL,
            cantidad REAL NOT NULL CHECK(cantidad > 0),
            cantidad_entregada REAL NOT NULL DEFAULT 0,
            estado TEXT NOT NULL DEFAULT 'solicitado' CHECK(estado IN ('solicitado', 'parcial', 'entregado', 'rechazado', 'anulado')),
            costo_interno_total REAL NOT NULL DEFAULT 0,
            venta_total REAL NOT NULL DEFAULT 0,
            precio_venta_unitario REAL NOT NULL DEFAULT 0,
            es_garantia INTEGER DEFAULT 0 CHECK(es_garantia IN (0,1)),
            nro_factura_tercero TEXT DEFAULT NULL,
            monto_total_factura REAL DEFAULT NULL,
            comprobante_path TEXT DEFAULT NULL,
            actividad_id INTEGER DEFAULT NULL,
            nota TEXT DEFAULT NULL,
            legajo_cargo TEXT DEFAULT NULL,
            solicitado_por_id INTEGER DEFAULT NULL,
            solicitado_por TEXT NOT NULL DEFAULT '',
            fecha_cargo DATETIME DEFAULT CURRENT_TIMESTAMP,
            confirmado_por_id INTEGER DEFAULT NULL,
            confirmado_por TEXT DEFAULT NULL,
            confirmado_en DATETIME DEFAULT NULL,
            motivo_cierre TEXT DEFAULT NULL,
            cerrado_por TEXT DEFAULT NULL,
            cerrado_en DATETIME DEFAULT NULL,
            FOREIGN KEY(ot) REFERENCES ordenes(ot) ON DELETE CASCADE ON UPDATE CASCADE,
            FOREIGN KEY(catalogo_id) REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT
        )`);
        await run(`INSERT INTO ot_cargos (id, ot, tipo_cargo, catalogo_id, np_referencia, descripcion_cargo, cantidad, cantidad_entregada, estado,
                       costo_interno_total, venta_total, precio_venta_unitario, es_garantia, nro_factura_tercero, monto_total_factura, comprobante_path,
                       legajo_cargo, solicitado_por, fecha_cargo, confirmado_por, confirmado_en)
                   SELECT id, ot, tipo_cargo, catalogo_id, np_referencia, descripcion_cargo, cantidad, cantidad, 'entregado',
                       costo_interno_total, cantidad * precio_venta_unitario, precio_venta_unitario, es_garantia, nro_factura_tercero, monto_total_factura, comprobante_path,
                       legajo_cargo, COALESCE(legajo_cargo, ''), fecha_cargo, legajo_cargo, fecha_cargo
                   FROM ot_cargos_old`);
        await run(`DROP TABLE ot_cargos_old`);
        await run(`CREATE INDEX IF NOT EXISTS idx_cargos_ot ON ot_cargos(ot)`);
    }
    await run(`CREATE INDEX IF NOT EXISTS idx_cargos_estado ON ot_cargos(estado)`);

    // ── 4) De qué lotes salió cada entrega (permite revertirla devolviendo la pieza a su lote) ──
    await run(`CREATE TABLE IF NOT EXISTS ot_cargos_lotes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cargo_id INTEGER NOT NULL,
        lote_id INTEGER NOT NULL,
        cantidad REAL NOT NULL,
        costo_unitario REAL NOT NULL,
        precio_venta_unitario REAL NOT NULL,
        FOREIGN KEY(cargo_id) REFERENCES ot_cargos(id) ON DELETE CASCADE,
        FOREIGN KEY(lote_id) REFERENCES inventario_lotes(id) ON DELETE RESTRICT
    )`);
    await run(`CREATE INDEX IF NOT EXISTS idx_cargos_lotes_cargo ON ot_cargos_lotes(cargo_id)`);

    // ── 5) Kardex de solo agregado ──
    await run(`CREATE TRIGGER IF NOT EXISTS trg_movimientos_stock_no_update BEFORE UPDATE ON movimientos_stock
               BEGIN SELECT RAISE(ABORT, 'El kardex es de solo agregado: un movimiento no se modifica. Corregí con un movimiento contrario.'); END`);
    await run(`CREATE TRIGGER IF NOT EXISTS trg_movimientos_stock_no_delete BEFORE DELETE ON movimientos_stock
               BEGIN SELECT RAISE(ABORT, 'El kardex es de solo agregado: un movimiento no se borra. Corregí con un movimiento contrario.'); END`);

    // ── 6) Contribución de los cargos al monto de repuestos de la OT ──
    // El monto de la OT sigue siendo editable a mano (como hasta ahora). Lo que aportan los cargos entregados se
    // lleva aparte: al recalcular, se resta lo aplicado antes y se suma lo nuevo, así lo tipeado a mano no se pisa.
    const colsOrd = await cols('ordenes');
    if (!colsOrd.includes('monto_cargos_aplicado')) await run(`ALTER TABLE ordenes ADD COLUMN monto_cargos_aplicado REAL NOT NULL DEFAULT 0`);
    if (!colsOrd.includes('monto_cargos_garantia_aplicado')) await run(`ALTER TABLE ordenes ADD COLUMN monto_cargos_garantia_aplicado REAL NOT NULL DEFAULT 0`);
}

module.exports = { up };
