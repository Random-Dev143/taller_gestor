'use strict';
// ─── CONEXIÓN A LA BASE DE DATOS ────────────────────────────────────
// Responsabilidad única de este archivo: abrir el archivo .db en
// %APPDATA%\GITaller\taller.db y exponer los helpers Promise-based
// (run/all/get) + un runner de transacciones. No define tablas ni
// migraciones (eso vive en db/migrations/*.js, orquestado por
// db/migrator.js) ni setea PRAGMAs (los setea migrator.js al arrancar).

const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const os = require('os');
const fs = require('fs');

const appDataPath = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

// Aislamiento dev/producción en la MISMA PC: por defecto usa la carpeta de
// siempre (%APPDATA%\GITaller, donde vive la base real del taller). Para
// correr un backend de pruebas en la misma máquina sin arriesgar la base
// de producción (que es exactamente lo que generó el incidente de
// corrupción de WAL que motivó este cambio), seteá la variable de entorno
// GITALLER_APPDATA_FOLDER (por ejemplo en gitaller-backend/.env, que no se
// versiona) a un nombre distinto, como 'GITaller-dev'. Con eso, el backend
// de pruebas abre su PROPIO archivo .db, completamente separado del real.
const nombreCarpeta = process.env.GITALLER_APPDATA_FOLDER || 'GITaller';
const appFolder = path.join(appDataPath, nombreCarpeta);

if (!fs.existsSync(appFolder)) {
    fs.mkdirSync(appFolder, { recursive: true });
}

const DB_PATH = path.join(appFolder, 'taller.db');
const db = new sqlite3.Database(DB_PATH);

const run = (sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, function (err) { if (err) reject(err); else resolve(this); });
});
const all = (sql, params = []) => new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => { if (err) reject(err); else resolve(rows); });
});
const get = (sql, params = []) => new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => { if (err) reject(err); else resolve(row); });
});

const withTransaction = async (callback) => {
    await run('BEGIN TRANSACTION');
    try {
        const result = await callback();
        await run('COMMIT');
        return result;
    } catch (error) {
        await run('ROLLBACK');
        console.error('⚠️ Transacción revertida:', error.message);
        throw error;
    }
};

// ─── Conexión de SOLO LECTURA para informes y estadísticas ──────────
// Con la base en modo WAL, un lector no bloquea al escritor (ni al revés): un informe pesado que corre en esta conexión no frena
// a quien está cargando una OT. Se abre recién en el primer uso (para que el archivo y el modo WAL ya existan) y, si por algo no
// se puede abrir, las consultas siguen por la conexión principal: nunca deja de funcionar, solo pierde el paralelismo.
let dbLectura = null;
let lecturaFallida = false;
const abrirLectura = () => new Promise((resolve) => {
    const c = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY, (err) => {
        if (err) { lecturaFallida = true; console.warn('⚠️ No se pudo abrir la conexión de solo lectura; los informes usan la principal:', err.message); return resolve(null); }
        c.configure('busyTimeout', 5000);
        c.run('PRAGMA query_only = ON', () => c.run('PRAGMA cache_size = -16000', () => resolve(c)));
    });
});
const lectura = async () => {
    if (dbLectura) return dbLectura;
    if (lecturaFallida) return null;
    dbLectura = await abrirLectura();
    return dbLectura;
};
// Mismas firmas que all/get, pero por la conexión de lectura (con respaldo a la principal).
const allLectura = async (sql, params = []) => {
    const c = await lectura();
    if (!c) return all(sql, params);
    return new Promise((resolve, reject) => c.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))));
};
const getLectura = async (sql, params = []) => {
    const c = await lectura();
    if (!c) return get(sql, params);
    return new Promise((resolve, reject) => c.get(sql, params, (err, row) => (err ? reject(err) : resolve(row))));
};
const cerrarLectura = () => new Promise((resolve) => { if (!dbLectura) return resolve(); const c = dbLectura; dbLectura = null; c.close(() => resolve()); });

module.exports = { db, run, all, get, withTransaction, allLectura, getLectura, cerrarLectura, DB_PATH, appFolder };
