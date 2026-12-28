'use strict';
// Ajustes de módulos del taller guardados en `configuracion` (ver migración 024).
// Se leen en cada uso: son pocos campos y así un cambio desde Configuración rige al instante.
const { get } = require('../config/database');

const MODOS_REPUESTOS = ['apagado', 'directo', 'con_confirmacion'];
const DEFECTOS = {
    minutos_por_ut: 6, repuestos_modo: 'apagado', repuestos_control_stock: false,
    marca_nombre: '', eficiencia_nombre: '', eficiencia_meta_pct: 100, eficiencia_horas: 24, eficiencia_clases: ['ligero'],
    crm_anticipo_dias: 7, crm_intervalo_meses: 12, crm_presupuesto_horas: 48, nps_objetivo: 85, crm_inactivo_meses: 12, crm_inactivo_visitas: 3, tipo_servicio_obligatorio: true, contabilidad_activa: true
};

const entero = (v, def) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : def);

async function leer() {
    const c = await get(`SELECT minutos_por_ut, repuestos_modo, repuestos_control_stock, marca_nombre, eficiencia_nombre, eficiencia_meta_pct, eficiencia_horas, eficiencia_clases, crm_anticipo_dias, crm_intervalo_meses, crm_presupuesto_horas, nps_objetivo, crm_inactivo_meses, crm_inactivo_visitas, tipo_servicio_obligatorio, contabilidad_activa FROM configuracion WHERE id = 1`).catch(() => null);
    const min = Number(c && c.minutos_por_ut);
    return {
        minutos_por_ut: Number.isFinite(min) && min > 0 ? min : DEFECTOS.minutos_por_ut,
        repuestos_modo: MODOS_REPUESTOS.includes(c && c.repuestos_modo) ? c.repuestos_modo : DEFECTOS.repuestos_modo,
        repuestos_control_stock: !!(c && c.repuestos_control_stock),
        marca_nombre: String((c && c.marca_nombre) || '').trim(),
        eficiencia_nombre: String((c && c.eficiencia_nombre) || '').trim(),
        eficiencia_meta_pct: Number(c && c.eficiencia_meta_pct) > 0 ? Number(c.eficiencia_meta_pct) : DEFECTOS.eficiencia_meta_pct,
        eficiencia_horas: Number(c && c.eficiencia_horas) > 0 ? Number(c.eficiencia_horas) : DEFECTOS.eficiencia_horas,
        eficiencia_clases: require('./clases-servicio').listaDeClases(c && c.eficiencia_clases),
        crm_anticipo_dias: entero(c && c.crm_anticipo_dias, DEFECTOS.crm_anticipo_dias),
        crm_intervalo_meses: entero(c && c.crm_intervalo_meses, DEFECTOS.crm_intervalo_meses),
        crm_presupuesto_horas: entero(c && c.crm_presupuesto_horas, DEFECTOS.crm_presupuesto_horas),
        nps_objetivo: Number(c && c.nps_objetivo) > 0 ? Number(c.nps_objetivo) : DEFECTOS.nps_objetivo,
        crm_inactivo_meses: entero(c && c.crm_inactivo_meses, DEFECTOS.crm_inactivo_meses),
        crm_inactivo_visitas: entero(c && c.crm_inactivo_visitas, DEFECTOS.crm_inactivo_visitas),
        // Exigir al menos un tipo de servicio en la OT (por defecto sí; solo un 0 explícito lo apaga).
        tipo_servicio_obligatorio: !(c && Number(c.tipo_servicio_obligatorio) === 0),
        // Contabilidad (cuentas corrientes, compras, tesorería, libros): solo un 0 explícito la apaga.
        contabilidad_activa: !(c && Number(c.contabilidad_activa) === 0)
    };
}

module.exports = { leer, MODOS_REPUESTOS, DEFECTOS };
