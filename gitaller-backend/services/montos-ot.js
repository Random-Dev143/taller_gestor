'use strict';
// Desglose del monto de una OT en mano de obra, repuestos y cargos directos (compras directas y servicios de terceros).
// Todo sin IVA. Los cargos directos entran hoy en `ordenes.monto_repuestos` (lo que repuestos entrega se suma ahí), así que
// acá se separan: el total no cambia, solo se reparte en tres. Un cargo directo cuenta cuando está entregado (total o parcial).
const { all } = require('../config/database');

const TIPOS_DIRECTOS = `('Compra_Directa','Servicio_Tercero')`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Fragmentos para usar en consultas sobre `ordenes` (sin alias): lo vendido y lo que costó en cargos directos de cada OT.
const SQL_VENTA_DIRECTOS = `COALESCE((SELECT SUM(c.venta_total) FROM ot_cargos c WHERE c.ot = ordenes.ot AND c.tipo_cargo IN ${TIPOS_DIRECTOS} AND c.estado IN ('parcial','entregado')), 0)`;
const SQL_COSTO_DIRECTOS = `COALESCE((SELECT SUM(c.costo_interno_total) FROM ot_cargos c WHERE c.ot = ordenes.ot AND c.tipo_cargo IN ${TIPOS_DIRECTOS} AND c.estado IN ('parcial','entregado')), 0)`;
// Lo que de monto_repuestos corresponde a cargos directos (nunca más que el monto de repuestos de la OT).
const SQL_DIRECTOS_EN_REPUESTOS = `MIN(${SQL_VENTA_DIRECTOS}, COALESCE(monto_repuestos,0) + COALESCE(monto_repuestos_garantia,0))`;
const SQL_DESCUENTO_AUTORIZADO = `(CASE WHEN descuento_estado = 'autorizado' THEN COALESCE(monto_descuento,0) ELSE 0 END)`;

async function desglose(ots) {
    const lista = [...new Set((ots || []).map(String))];
    const res = new Map();
    for (let i = 0; i < lista.length; i += 400) {
        const trozo = lista.slice(i, i + 400);
        const filas = await all(
            `SELECT ot, COALESCE(monto_mano_obra,0) + COALESCE(monto_mano_obra_garantia,0) AS mano_obra,
                    COALESCE(monto_repuestos,0) + COALESCE(monto_repuestos_garantia,0) AS repuestos_total,
                    ${SQL_DIRECTOS_EN_REPUESTOS} AS directos, ${SQL_COSTO_DIRECTOS} AS costo_directos,
                    ${SQL_DESCUENTO_AUTORIZADO} AS descuento
             FROM ordenes WHERE ot IN (${trozo.map(() => '?').join(',')})`, trozo);
        for (const f of filas) {
            const directos = r2(f.directos), repuestos = r2(Math.max(0, f.repuestos_total - directos)), mano = r2(f.mano_obra), descuento = r2(f.descuento);
            res.set(f.ot, {
                mano_obra: mano, repuestos, cargos_directos: directos, descuento,
                total: r2(mano + repuestos + directos - descuento),
                costo_cargos_directos: r2(f.costo_directos), margen_cargos_directos: r2(directos - f.costo_directos)
            });
        }
    }
    return res;
}

module.exports = { desglose, SQL_DIRECTOS_EN_REPUESTOS, SQL_COSTO_DIRECTOS, SQL_VENTA_DIRECTOS, SQL_DESCUENTO_AUTORIZADO };
