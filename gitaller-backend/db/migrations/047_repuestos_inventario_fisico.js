'use strict';
// Repuestos · inventario físico (conteo). Un conteo se abre con un alcance (todo, un depósito, una ubicación, una categoría),
// los operarios cuentan (a mano o con el escáner) y recién cuando alguien lo APLICA las diferencias pasan al stock como ajustes
// del kardex. Cada pieza guarda el stock del sistema del momento en que se contó: si mientras tanto salieron piezas a una OT,
// el ajuste se calcula contra ese valor y esas salidas no se pisan.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS repuestos_conteos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL,
            alcance TEXT NOT NULL DEFAULT 'todo' CHECK(alcance IN ('todo','deposito','ubicacion','categoria')),
            deposito_id INTEGER REFERENCES repuestos_depositos(id) ON DELETE SET NULL,
            ubicacion_id INTEGER REFERENCES repuestos_ubicaciones(id) ON DELETE SET NULL,
            categoria TEXT DEFAULT '',
            estado TEXT NOT NULL DEFAULT 'abierto' CHECK(estado IN ('abierto','aplicado','cancelado')),
            observaciones TEXT DEFAULT '',
            creado_por TEXT DEFAULT '', creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            cerrado_por TEXT, cerrado_en DATETIME
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_conteos_estado ON repuestos_conteos(estado, id)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_conteo_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conteo_id INTEGER NOT NULL REFERENCES repuestos_conteos(id) ON DELETE CASCADE,
            catalogo_id INTEGER NOT NULL REFERENCES catalogo_repuestos(id) ON DELETE RESTRICT,
            stock_sistema REAL NOT NULL DEFAULT 0,
            contado REAL,
            contado_por TEXT, contado_en DATETIME,
            aplicado_cantidad REAL                  -- ajuste que se hizo al aplicar (+/−)
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_repuestos_conteo_item ON repuestos_conteo_items(conteo_id, catalogo_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_conteo_item_pieza ON repuestos_conteo_items(catalogo_id)`);
    }
};
