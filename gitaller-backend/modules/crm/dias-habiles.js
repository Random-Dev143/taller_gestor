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

// Contexto (sábados + feriados) para sumar o restar días hábiles sin volver a leer la base en cada cuenta.
async function contextoHabil() {
    const cfg = (await get(`SELECT trabaja_sabados FROM configuracion WHERE id = 1`).catch(() => null)) || {};
    return { sabados: cfg.trabaja_sabados !== 0, feriados: await getFeriadosSet() };
}
function esHabil(dia, { sabados, feriados }) {
    const dow = f.deIso(dia).getDay();
    return dow !== 0 && (dow !== 6 || sabados) && !feriados.has(dia);
}
// Suma (n > 0) o resta (n < 0) días hábiles: sumarHabiles(hoy, 1) = el próximo día hábil; sumarHabiles(lunes, -2) = el jueves anterior (si el sábado no se trabaja).
function sumarHabiles(desde, n, ctx) {
    const paso = n < 0 ? -1 : 1;
    let d = desde, falta = Math.abs(n);
    for (let i = 0; falta > 0 && i < 60; i++) {
        d = f.sumarDias(d, paso);
        if (esHabil(d, ctx)) falta--;
    }
    return d;
}

module.exports = { proximoHabil, proximoDiaHabil, contextoHabil, esHabil, sumarHabiles };
