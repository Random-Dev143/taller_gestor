'use strict';
// Tipos de servicio de una OT (varios por OT). Fuente: tabla ot_tipos_servicio; ordenes.tipo_servicio guarda el principal
// (el primero) para compatibilidad. Acepta `tipos_servicio` (arreglo) o el viejo `tipo_servicio` (texto).
const { run, all } = require('../config/database');
const tipos = require('./tipos-servicio');

// undefined = el cuerpo no trae nada (no tocar). Si trae algo, devuelve la lista validada (puede ser []).
function desdeCuerpo(body = {}) {
    if (body.tipos_servicio !== undefined) return tipos.validarLista(body.tipos_servicio);
    if (body.tipo_servicio !== undefined) return tipos.validarLista(body.tipo_servicio);
    return undefined;
}

async function guardar(ot, lista) {
    await run(`DELETE FROM ot_tipos_servicio WHERE ot = ?`, [ot]);
    for (let i = 0; i < lista.length; i++) await run(`INSERT INTO ot_tipos_servicio (ot, tipo, orden) VALUES (?, ?, ?)`, [ot, lista[i], i]);
    await run(`UPDATE ordenes SET tipo_servicio = ? WHERE ot = ?`, [lista[0] || null, ot]);
}

async function deLaOt(ot) {
    return (await all(`SELECT tipo FROM ot_tipos_servicio WHERE ot = ? ORDER BY orden, tipo`, [ot])).map(r => r.tipo);
}

// Varias OT de una vez (una consulta, para listados): Map ot → [tipos]
async function deLasOts(ots) {
    const mapa = new Map();
    if (!ots.length) return mapa;
    for (let i = 0; i < ots.length; i += 500) {
        const lote = ots.slice(i, i + 500);
        const filas = await all(`SELECT ot, tipo FROM ot_tipos_servicio WHERE ot IN (${lote.map(() => '?').join(',')}) ORDER BY orden, tipo`, lote);
        for (const r of filas) { if (!mapa.has(r.ot)) mapa.set(r.ot, []); mapa.get(r.ot).push(r.tipo); }
    }
    return mapa;
}

module.exports = { desdeCuerpo, guardar, deLaOt, deLasOts };
