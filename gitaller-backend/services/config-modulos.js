'use strict';
// Ajustes de módulos del taller guardados en `configuracion` (ver migración 024).
// Se leen en cada uso: son pocos campos y así un cambio desde Configuración rige al instante.
const { get } = require('../config/database');

const MODOS_REPUESTOS = ['apagado', 'directo', 'con_confirmacion'];
const DEFECTOS = { minutos_por_ut: 6, repuestos_modo: 'apagado', repuestos_control_stock: false };

async function leer() {
    const c = await get(`SELECT minutos_por_ut, repuestos_modo, repuestos_control_stock FROM configuracion WHERE id = 1`).catch(() => null);
    const min = Number(c && c.minutos_por_ut);
    return {
        minutos_por_ut: Number.isFinite(min) && min > 0 ? min : DEFECTOS.minutos_por_ut,
        repuestos_modo: MODOS_REPUESTOS.includes(c && c.repuestos_modo) ? c.repuestos_modo : DEFECTOS.repuestos_modo,
        repuestos_control_stock: !!(c && c.repuestos_control_stock)
    };
}

module.exports = { leer, MODOS_REPUESTOS, DEFECTOS };
