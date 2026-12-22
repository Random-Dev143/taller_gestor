'use strict';
// Desglose del monto de una OT en mano de obra, repuestos y cargos directos (compras directas y servicios de terceros).
// Todo sin IVA. Los cargos directos entran en el monto de repuestos de la OT (lo que repuestos entrega y las compras de Facturación
// se suman ahí), así que acá se separan: el total no cambia, solo se reparte en tres.
// Lo que es GARANTÍA se lleva aparte (monto_*_garantia): no lo paga el cliente, se reclama a la marca en un claim.
// El desglose tiene dos partes: la del CLIENTE (lo que se factura) y la de GARANTÍA (lo que va al claim).
const { all } = require('../config/database');

const TIPOS_DIRECTOS = `('Compra_Directa','Servicio_Tercero')`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Fragmentos para usar en consultas sobre `ordenes` (sin alias). `g` = 0 (cliente) o 1 (garantía).
const ventaDirectos = (g) => `(COALESCE((SELECT SUM(c.venta_total) FROM ot_cargos c WHERE c.ot = ordenes.ot AND c.tipo_cargo IN ${TIPOS_DIRECTOS} AND c.estado IN ('parcial','entregado') AND COALESCE(c.es_garantia,0) = ${g}), 0)
    + COALESCE((SELECT SUM(i.venta_total) FROM ot_compra_items i JOIN ot_compras k ON k.id = i.compra_id WHERE k.ot = ordenes.ot AND k.anulada_en IS NULL AND k.es_garantia = ${g}), 0))`;
const costoDirectos = (g) => `(COALESCE((SELECT SUM(c.costo_interno_total) FROM ot_cargos c WHERE c.ot = ordenes.ot AND c.tipo_cargo IN ${TIPOS_DIRECTOS} AND c.estado IN ('parcial','entregado') AND COALESCE(c.es_garantia,0) = ${g}), 0)
    + COALESCE((SELECT SUM(i.costo_total) FROM ot_compra_items i JOIN ot_compras k ON k.id = i.compra_id WHERE k.ot = ordenes.ot AND k.anulada_en IS NULL AND k.es_garantia = ${g}), 0))`;
// Lo que de cada monto de repuestos corresponde a cargos directos (nunca más que el monto de repuestos de ese lado).
const directosEnRepuestos = (g) => `MIN(${ventaDirectos(g)}, COALESCE(${g ? 'monto_repuestos_garantia' : 'monto_repuestos'}, 0))`;

const SQL_VENTA_DIRECTOS = `(${ventaDirectos(0)} + ${ventaDirectos(1)})`;
const SQL_COSTO_DIRECTOS = `(${costoDirectos(0)} + ${costoDirectos(1)})`;
const SQL_DIRECTOS_EN_REPUESTOS = `(${directosEnRepuestos(0)} + ${directosEnRepuestos(1)})`;
const SQL_DESCUENTO_AUTORIZADO = `(CASE WHEN descuento_estado = 'autorizado' THEN COALESCE(monto_descuento,0) ELSE 0 END)`;

async function desglose(ots) {
    const lista = [...new Set((ots || []).map(String))];
    const res = new Map();
    for (let i = 0; i < lista.length; i += 400) {
        const trozo = lista.slice(i, i + 400);
        const filas = await all(
            `SELECT ot, COALESCE(es_garantia,0) AS es_garantia,
                    COALESCE(monto_mano_obra,0) AS mano, COALESCE(monto_repuestos,0) AS rep, ${directosEnRepuestos(0)} AS dir, ${costoDirectos(0)} AS costo_dir,
                    COALESCE(monto_mano_obra_garantia,0) AS mano_g, COALESCE(monto_repuestos_garantia,0) AS rep_g, ${directosEnRepuestos(1)} AS dir_g, ${costoDirectos(1)} AS costo_dir_g,
                    ${SQL_DESCUENTO_AUTORIZADO} AS descuento
             FROM ordenes WHERE ot IN (${trozo.map(() => '?').join(',')})`, trozo);
        for (const f of filas) {
            const lado = (mano, rep, dir, costo) => {
                const directos = r2(dir), repuestos = r2(Math.max(0, rep - directos)), mano_obra = r2(mano);
                return { mano_obra, repuestos, cargos_directos: directos, costo_cargos_directos: r2(costo), margen_cargos_directos: r2(directos - costo), total: r2(mano_obra + repuestos + directos) };
            };
            const cliente = lado(f.mano, f.rep, f.dir, f.costo_dir), garantia = lado(f.mano_g, f.rep_g, f.dir_g, f.costo_dir_g);
            const descuento = r2(f.descuento);
            // Los campos de primer nivel son los del CLIENTE (lo que se factura); la garantía va en `garantia`.
            res.set(f.ot, { ...cliente, descuento, total: r2(cliente.total - descuento), es_garantia: !!f.es_garantia, garantia });
        }
    }
    return res;
}

module.exports = { desglose, SQL_DIRECTOS_EN_REPUESTOS, SQL_COSTO_DIRECTOS, SQL_VENTA_DIRECTOS, SQL_DESCUENTO_AUTORIZADO };
