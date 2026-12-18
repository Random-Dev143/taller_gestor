'use strict';
// Si la migración 025 se cortó a la mitad, queda la tabla temporal ot_documentos_nueva: el reintento debe seguir de largo.
const sqlite3 = require('sqlite3');
const { up } = require('../db/migrations/025_documentos_de_turno');

const abrir = () => {
    const db = new sqlite3.Database(':memory:');
    const run = (q, p = []) => new Promise((ok, no) => db.run(q, p, function (e) { e ? no(e) : ok(this); }));
    const all = (q, p = []) => new Promise((ok, no) => db.all(q, p, (e, r) => (e ? no(e) : ok(r))));
    return { db, run, all };
};

test('reintenta con la tabla temporal de una corrida cortada y conserva los datos', async () => {
    const { db, run, all } = abrir();
    await run(`CREATE TABLE ordenes (ot TEXT PRIMARY KEY)`);
    await run(`CREATE TABLE turnos (id INTEGER PRIMARY KEY)`);
    await run(`CREATE TABLE ot_documentos (id INTEGER PRIMARY KEY AUTOINCREMENT, ot TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'presupuesto', version INTEGER DEFAULT 1, es_revision INTEGER DEFAULT 0,
        revision_motivo TEXT DEFAULT '', nombre_original TEXT DEFAULT '', ruta_relativa TEXT NOT NULL, tamano INTEGER DEFAULT 0, monto REAL, estado_presupuesto TEXT DEFAULT 'pendiente',
        estado_actualizado_en DATETIME, subido_por TEXT DEFAULT '', subido_en DATETIME DEFAULT CURRENT_TIMESTAMP, borrado_en DATETIME, borrado_por TEXT, borrado_motivo TEXT)`);
    await run(`INSERT INTO ot_documentos (ot, ruta_relativa) VALUES ('100', 'a.pdf')`);
    await run(`CREATE TABLE ot_documentos_nueva (id INTEGER)`); // resto de la corrida cortada
    await up({ run, all });
    expect((await all(`PRAGMA table_info(ot_documentos)`)).map((c) => c.name)).toContain('turno_id');
    expect((await all(`SELECT ot, ruta_relativa FROM ot_documentos`))).toEqual([{ ot: '100', ruta_relativa: 'a.pdf' }]);
    expect(await all(`SELECT name FROM sqlite_master WHERE name = 'ot_documentos_nueva'`)).toEqual([]);
    db.close();
});
