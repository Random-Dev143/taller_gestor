'use strict';
// Ajustes de módulos del taller guardados en `configuracion` (ver migración 024).
// Se leen en cada uso: son pocos campos y así un cambio desde Configuración rige al instante.
const { get } = require('../config/database');

const MODOS_REPUESTOS = ['apagado', 'directo', 'con_confirmacion'];
const DEFECTOS = {
    minutos_por_ut: 6, repuestos_modo: 'apagado', repuestos_control_stock: false,
    marca_nombre: '', eficiencia_nombre: '', eficiencia_meta_pct: 100, eficiencia_horas: 24, eficiencia_clases: ['ligero']
};

async function leer() {
    const c = await get(`SELECT minutos_por_ut, repuestos_modo, repuestos_control_stock, marca_nombre, eficiencia_nombre, eficiencia_meta_pct, eficiencia_horas, eficiencia_clases FROM configuracion WHERE id = 1`).catch(() => null);
    const min = Number(c && c.minutos_por_ut);
    return {
        minutos_por_ut: Number.isFinite(min) && min > 0 ? min : DEFECTOS.minutos_por_ut,
        repuestos_modo: MODOS_REPUESTOS.includes(c && c.repuestos_modo) ? c.repuestos_modo : DEFECTOS.repuestos_modo,
        repuestos_control_stock: !!(c && c.repuestos_control_stock),
        marca_nombre: String((c && c.marca_nombre) || '').trim(),
        eficiencia_nombre: String((c && c.eficiencia_nombre) || '').trim(),
        eficiencia_meta_pct: Number(c && c.eficiencia_meta_pct) > 0 ? Number(c.eficiencia_meta_pct) : DEFECTOS.eficiencia_meta_pct,
        eficiencia_horas: Number(c && c.eficiencia_horas) > 0 ? Number(c.eficiencia_horas) : DEFECTOS.eficiencia_horas,
        eficiencia_clases: require('./clases-servicio').listaDeClases(c && c.eficiencia_clases)
    };
}

module.exports = { leer, MODOS_REPUESTOS, DEFECTOS };
