'use strict';
// Versiones por tema (las suben los triggers de la migración 042). Una lectura de 5 filas.
const { all } = require('../config/database');

async function versiones() {
    const o = {};
    for (const r of await all(`SELECT tema, version FROM cambios`)) o[r.tema] = r.version;
    return o;
}
// Texto que cambia cuando cambia cualquiera de los temas (más el día: lo que depende de "hoy" también se recalcula).
async function clave(temas, hoy = '') {
    const v = await versiones();
    return temas.map(t => `${t}:${v[t] || 0}`).join('|') + '|' + hoy;
}
module.exports = { versiones, clave };
