'use strict';
// Próximo día hábil para reprogramar llamadas: se saltan domingos y feriados; el sábado según `configuracion.trabaja_sabados`.
const { get } = require('../../config/database');
const { getFeriadosSet } = require('../../services/feriados.service');
const f = require('./fechas');

function proximoHabil(desde, { sabados, feriados }) {
    let d = f.sumarDias(desde, 1);
    for (let i = 0; i < 15; i++, d = f.sumarDias(d, 1)) {
        const dow = f.deIso(d).getDay();
        if (dow !== 0 && (dow !== 6 || sabados) && !feriados.has(d)) return d;
    }
    return f.sumarDias(desde, 1);
}

async function proximoDiaHabil(desde = f.hoy()) {
    const cfg = (await get(`SELECT trabaja_sabados FROM configuracion WHERE id = 1`).catch(() => null)) || {};
    return proximoHabil(desde, { sabados: cfg.trabaja_sabados !== 0, feriados: await getFeriadosSet() });
}

module.exports = { proximoHabil, proximoDiaHabil };
