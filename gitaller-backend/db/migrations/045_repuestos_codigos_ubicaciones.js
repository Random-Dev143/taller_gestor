'use strict';
// Repuestos · códigos de barras y ubicaciones configurables.
//   · repuestos_codigos: varios códigos por pieza (EAN del fabricante, código propio, del proveedor…). El escáner busca acá y
//     después por NP, así que el catálogo actual ya se puede escanear sin etiquetar nada.
//   · Ubicaciones: depósitos + niveles definidos por el taller (p. ej. Fila = letra, Estante = número, Posición = número).
//     Cada ubicación es una combinación de valores; la etiqueta ("A-3-2") se arma con los niveles activos, en orden.
//   · repuestos_config: ajustes del módulo guardados como JSON (por ahora, el formato de las etiquetas).
// Tablas satélite; no se toca `catalogo_repuestos` (su texto `ubicacion_fisica` se mantiene sincronizado con la ubicación principal).
// Contrato: migración de `dev` (22–199), idempotente, todo indexado.
module.exports = {
    async up({ run, get }) {
        await run(`CREATE TABLE IF NOT EXISTS repuestos_codigos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            catalogo_id INTEGER NOT NULL REFERENCES catalogo_repuestos(id) ON DELETE CASCADE,
            codigo TEXT NOT NULL,
            codigo_norm TEXT NOT NULL,
            tipo TEXT NOT NULL DEFAULT 'otro' CHECK(tipo IN ('fabrica','propio','proveedor','otro')),
            creado_por TEXT DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_repuestos_codigos_norm ON repuestos_codigos(codigo_norm)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_codigos_pieza ON repuestos_codigos(catalogo_id)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_depositos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL,
            nombre_norm TEXT NOT NULL,
            orden INTEGER NOT NULL DEFAULT 0,
            activo INTEGER NOT NULL DEFAULT 1 CHECK(activo IN (0,1))
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_repuestos_depositos_nombre ON repuestos_depositos(nombre_norm)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_niveles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL,
            formato TEXT NOT NULL DEFAULT 'texto' CHECK(formato IN ('letra','numero','texto')),
            orden INTEGER NOT NULL DEFAULT 0,
            activo INTEGER NOT NULL DEFAULT 1 CHECK(activo IN (0,1))
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_niveles_orden ON repuestos_niveles(activo, orden)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_ubicaciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            deposito_id INTEGER NOT NULL REFERENCES repuestos_depositos(id) ON DELETE RESTRICT,
            valores TEXT NOT NULL DEFAULT '{}',          -- JSON { "<id de nivel>": "valor" }
            etiqueta TEXT NOT NULL,                      -- "A-3-2", armada con los niveles activos
            etiqueta_norm TEXT NOT NULL,
            notas TEXT DEFAULT '',
            activa INTEGER NOT NULL DEFAULT 1 CHECK(activa IN (0,1)),
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_repuestos_ubic_unica ON repuestos_ubicaciones(deposito_id, etiqueta_norm)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_ubic_activa ON repuestos_ubicaciones(activa, deposito_id)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_pieza_ubicaciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            catalogo_id INTEGER NOT NULL REFERENCES catalogo_repuestos(id) ON DELETE CASCADE,
            ubicacion_id INTEGER NOT NULL REFERENCES repuestos_ubicaciones(id) ON DELETE RESTRICT,
            principal INTEGER NOT NULL DEFAULT 0 CHECK(principal IN (0,1))
        )`);
        await run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_repuestos_pu_unica ON repuestos_pieza_ubicaciones(catalogo_id, ubicacion_id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_repuestos_pu_ubic ON repuestos_pieza_ubicaciones(ubicacion_id)`);

        await run(`CREATE TABLE IF NOT EXISTS repuestos_config (
            clave TEXT PRIMARY KEY,
            valor TEXT NOT NULL DEFAULT '{}',
            actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // Punto de partida (se puede cambiar o desactivar desde la pantalla): un depósito y Fila / Estante / Posición.
        if (!(await get(`SELECT id FROM repuestos_depositos LIMIT 1`))) {
            await run(`INSERT INTO repuestos_depositos (nombre, nombre_norm, orden) VALUES ('Depósito principal', 'deposito principal', 1)`);
        }
        if (!(await get(`SELECT id FROM repuestos_niveles LIMIT 1`))) {
            await run(`INSERT INTO repuestos_niveles (nombre, formato, orden) VALUES ('Fila', 'letra', 1), ('Estante', 'numero', 2), ('Posición', 'numero', 3)`);
        }
    }
};
