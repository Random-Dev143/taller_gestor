'use strict';
// Contadores de cambios por tema, mantenidos por TRIGGERS de SQLite. Sirven para dos cosas:
//   · el servidor recalcula (CRM/próximo servicio, tablero) solo cuando algo que influye cambió, en vez de cada minuto;
//   · las pantallas preguntan "¿hay algo nuevo?" (GET /api/cambios, unos pocos bytes) y recién ahí piden los datos pesados.
// Un trigger ve TODO cambio (API, cron, importaciones), no solo los que pasan por una ruta. Tablas satélite: no se toca ninguna existente.
// Contrato: migración de `dev` (22–199), idempotente, todo indexado (la tabla es de pocas filas con PK).
const TEMAS = ['ot', 'turnos', 'repuestos', 'servicios', 'crm'];

// tabla → { cambios: temas que suben con cualquier alta/baja/modificación, columnas: [{ cols, temas }] (modificaciones de esas columnas) }
const FUENTES = {
    ordenes:             { cambios: ['ot'], altaBaja: ['servicios'], columnas: [{ cols: ['patente', 'fecha_apertura', 'kilometraje', 'horas_motor', 'anulada', 'es_retrabajo', 'tipo_servicio'], temas: ['servicios'] }] },
    actividades:         { cambios: ['ot'], altaBaja: ['servicios'], columnas: [{ cols: ['descripcion', 'srt_id', 'ot'], temas: ['servicios'] }] },
    tiempos_actividad:   { cambios: ['ot'] },
    asignaciones:        { cambios: ['ot'] },
    ot_esperas:          { cambios: ['ot'] },
    ot_facturacion:      { cambios: ['ot'] },
    ot_compras:          { cambios: ['ot'] },
    ot_cargos:           { cambios: ['ot', 'repuestos'] },
    ot_tipos_servicio:   { cambios: ['ot', 'servicios'] },
    turnos:              { cambios: ['turnos'] },
    turno_repuestos:     { cambios: ['turnos', 'repuestos'] },
    inventario_lotes:    { cambios: ['repuestos'] },
    movimientos_stock:   { cambios: ['repuestos'] },
    unidades:            { cambios: ['servicios'] },
    srt_operaciones:     { columnas: [{ cols: ['es_servicio'], temas: ['servicios'] }] },
    feriados:            { cambios: ['turnos'] },
    configuracion:       { cambios: ['servicios', 'ot', 'turnos'] },
    ot_documentos:       { cambios: ['servicios'] },
    seguimientos:        { cambios: ['crm'] },
    seguimiento_contactos: { cambios: ['crm'] },
    reclamos:            { cambios: ['crm'] }
};

const subir = (temas) => `UPDATE cambios SET version = version + 1 WHERE tema IN (${temas.map(t => `'${t}'`).join(',')});`;

module.exports = {
    TEMAS, FUENTES,
    async up({ run, get }) {
        await run(`CREATE TABLE IF NOT EXISTS cambios (tema TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0)`);
        for (const t of TEMAS) await run(`INSERT OR IGNORE INTO cambios (tema, version) VALUES (?, 0)`, [t]);
        for (const [tabla, f] of Object.entries(FUENTES)) {
            if (!(await get(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`, [tabla]))) continue;
            const base = `cambios_${tabla}`;
            const altaBaja = [...new Set([...(f.cambios || []), ...(f.altaBaja || [])])];
            if (altaBaja.length) {
                await run(`CREATE TRIGGER IF NOT EXISTS ${base}_ins AFTER INSERT ON ${tabla} BEGIN ${subir(altaBaja)} END`);
                await run(`CREATE TRIGGER IF NOT EXISTS ${base}_del AFTER DELETE ON ${tabla} BEGIN ${subir(altaBaja)} END`);
            }
            if (f.cambios && f.cambios.length) await run(`CREATE TRIGGER IF NOT EXISTS ${base}_upd AFTER UPDATE ON ${tabla} BEGIN ${subir(f.cambios)} END`);
            let i = 0;
            for (const c of (f.columnas || [])) {
                await run(`CREATE TRIGGER IF NOT EXISTS ${base}_upd_c${++i} AFTER UPDATE OF ${c.cols.join(', ')} ON ${tabla} BEGIN ${subir(c.temas)} END`);
            }
        }
    }
};
