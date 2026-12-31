'use strict';
// Firma del cliente en pantalla táctil (OT de apertura y orden de cierre). Idempotente.
//  - firmas_solicitudes: el pedido del asesor y su estado; la pantalla del cliente toma el pendiente.
//  - firmas_cliente: la firma (o el registro de «sin firma» con su motivo). NO se modifica ni se borra: los triggers lo impiden.
//  - firmas_pdf: el PDF firmado que quedó en el legajo de la OT (aparte para que el registro de la firma no se toque).
module.exports = {
    async up({ run }) {
        await run(`CREATE TABLE IF NOT EXISTS firmas_solicitudes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ot TEXT NOT NULL,
            tipo TEXT NOT NULL CHECK(tipo IN ('ingreso','cierre')),
            estado TEXT NOT NULL DEFAULT 'pendiente' CHECK(estado IN ('pendiente','firmada','cancelada','vencida')),
            pantalla TEXT NOT NULL DEFAULT '',
            huella TEXT NOT NULL DEFAULT '',
            hash_doc TEXT NOT NULL DEFAULT '',
            creado_por TEXT NOT NULL DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
            cerrado_en DATETIME
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_firmas_sol_estado ON firmas_solicitudes(estado, id)`);
        await run(`CREATE INDEX IF NOT EXISTS idx_firmas_sol_ot ON firmas_solicitudes(ot, tipo, id)`);

        await run(`CREATE TABLE IF NOT EXISTS firmas_cliente (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ot TEXT NOT NULL,
            tipo TEXT NOT NULL CHECK(tipo IN ('ingreso','cierre')),
            estado TEXT NOT NULL CHECK(estado IN ('firmada','omitida')),
            solicitud_id INTEGER,
            hash_doc TEXT NOT NULL DEFAULT '',
            huella TEXT NOT NULL DEFAULT '',
            firmante_nombre TEXT NOT NULL DEFAULT '',
            firmante_dni TEXT NOT NULL DEFAULT '',
            relacion TEXT NOT NULL DEFAULT '',
            acepto INTEGER NOT NULL DEFAULT 0,
            trazo_json TEXT NOT NULL DEFAULT '',
            png TEXT NOT NULL DEFAULT '',
            hash_firma TEXT NOT NULL DEFAULT '',
            motivo TEXT NOT NULL DEFAULT '',
            registrado_por TEXT NOT NULL DEFAULT '',
            pantalla_usuario TEXT NOT NULL DEFAULT '',
            ip TEXT NOT NULL DEFAULT '',
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
        await run(`CREATE INDEX IF NOT EXISTS idx_firmas_ot ON firmas_cliente(ot, tipo, id)`);
        await run(`CREATE TRIGGER IF NOT EXISTS firmas_cliente_no_update BEFORE UPDATE ON firmas_cliente
                   BEGIN SELECT RAISE(ABORT, 'La firma del cliente no se puede modificar.'); END`);
        await run(`CREATE TRIGGER IF NOT EXISTS firmas_cliente_no_delete BEFORE DELETE ON firmas_cliente
                   BEGIN SELECT RAISE(ABORT, 'La firma del cliente no se puede borrar.'); END`);

        await run(`CREATE TABLE IF NOT EXISTS firmas_pdf (
            firma_id INTEGER PRIMARY KEY,
            documento_id INTEGER NOT NULL,
            creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
    }
};
