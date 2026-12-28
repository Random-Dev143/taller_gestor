'use strict';

// no tengan trabajos fuera de garantía (importes a cargo del cliente = 0). En lugar de «Facturar» llevan el paso «Reclamado»;
// la factura de la marca se carga después, en el panel de Garantías (la emite la marca cuando liquida el claim).
const { run, all, get } = require('../config/database');
const { desglose } = require('./montos-ot');

// Tipos de servicio que se reclaman a la marca (la pre-entrega cargo interno y la garantía propia del taller corren por cuenta del taller).
const TIPOS_RECLAMABLES = ['pre_entrega_fabrica', 'reparacion_garantia', 'chapa_garantia'];
const fail = (status, message) => Object.assign(new Error(message), { status });

// Map ot → { reclamable, reclamado, lleva_reclamo }. `reclamado` = ya tiene fecha de reclamo cargada.
async function estados(ots) {
    const lista = [...new Set((ots || []).map(String))];
    const res = new Map(lista.map(ot => [ot, { reclamable: false, reclamado: false, lleva_reclamo: false, rechazado: false, rechazo_causa: '' }]));
    const tipos = TIPOS_RECLAMABLES.map(t => `'${t}'`).join(',');
    for (let i = 0; i < lista.length; i += 400) {
        const trozo = lista.slice(i, i + 400);
        const marcas = trozo.map(() => '?').join(',');
        const cand = await all(
            `SELECT o.ot, (g.fecha_reclamo IS NOT NULL AND g.fecha_reclamo != '') AS reclamado, (g.rechazo_en IS NOT NULL) AS rechazado, g.rechazo_causa
             FROM ordenes o LEFT JOIN garantias_reclamos g ON g.ot = o.ot
             WHERE o.ot IN (${marcas}) AND (COALESCE(o.es_garantia, 0) = 1 OR EXISTS (SELECT 1 FROM ot_tipos_servicio t WHERE t.ot = o.ot AND t.tipo IN (${tipos})))`, trozo);
        if (!cand.length) continue;
        const montos = await desglose(cand.map(c => c.ot));
        for (const c of cand) {
            const m = montos.get(c.ot);
            const clienteTotal = m ? m.mano_obra + m.repuestos + m.cargos_directos : 0;   // lo que pagaría el cliente (antes de descuentos)
            // lleva_reclamo: toda OT de garantía / PDI se reclama a la marca, tenga o no trabajos a cargo del cliente (esos se facturan además).
            // reclamable: la OT es 100 % de la marca (sin importes del cliente): no se factura al cliente, se entrega y se reclama.
            res.set(c.ot, { reclamable: clienteTotal <= 0, reclamado: !!c.reclamado, lleva_reclamo: true, rechazado: !!c.rechazado, rechazo_causa: c.rechazo_causa || '' });
        }
    }
    return res;
}

// «Reclamado»: se presentó el claim a la marca. Exige el N° de SAP y el monto reclamado (total); deja la fecha de reclamo de hoy (si ya había una, se respeta).
async function reclamar(ot, quien = '', datos = {}) {
    const o = await get(`SELECT ot, COALESCE(controlada, 0) AS controlada, COALESCE(anulada, 0) AS anulada FROM ordenes WHERE ot = ?`, [String(ot)]);
    if (!o) throw fail(404, 'La OT no existe.');
    if (o.anulada) throw fail(409, 'La OT está anulada.');
    if (!o.controlada) throw fail(409, 'La OT todavía no fue controlada.');
    const sap = String((datos && (datos.numero_sap)) ?? '').trim();
    const monto = Number(String((datos && datos.monto_reclamado) ?? '').replace(',', '.'));
    if (!sap) throw fail(400, 'Falta el N° de SAP del reclamo.');
    if (sap.length > 60) throw fail(400, 'El N° de SAP es demasiado largo.');
    if (!Number.isFinite(monto) || monto <= 0) throw fail(400, 'Falta el monto reclamado (total, sin IVA), mayor a 0.');
    const e = (await estados([o.ot])).get(o.ot);
    if (!e.lleva_reclamo) throw fail(409, 'Esta OT no se reclama a la marca: no es de PDI ni de garantía.');
    if (e.reclamado) return { status: 'La OT ya estaba reclamada', ot: o.ot };
    // El N° de SAP y el total reclamado («monto solicitado») quedan en el reclamo; la proforma y el monto pagado se cargan después, con la factura de la marca.
    await run(`INSERT INTO garantias_reclamos (ot, fecha_reclamo, monto_solicitado, numero_sap, actualizado_por, actualizado_en) VALUES (?, date('now', '-3 hours'), ?, ?, ?, CURRENT_TIMESTAMP)
               ON CONFLICT(ot) DO UPDATE SET fecha_reclamo = COALESCE(NULLIF(garantias_reclamos.fecha_reclamo, ''), excluded.fecha_reclamo),
                   monto_solicitado = excluded.monto_solicitado, numero_sap = excluded.numero_sap,
                   actualizado_por = excluded.actualizado_por, actualizado_en = CURRENT_TIMESTAMP`, [o.ot, Math.round(monto * 100) / 100, sap, quien]);
    return { status: 'OT marcada como reclamada', ot: o.ot };
}

// La marca rechazó el claim: no habrá factura y tiene que quedar la causa. Se puede deshacer (si se vuelve a reclamar o la marca paga igual).
async function rechazar(ot, causa, quien = '') {
    const c = String(causa || '').trim();
    if (c.length < 5) throw fail(400, 'Indicá la causa del rechazo (al menos 5 caracteres).');
    if (c.length > 500) throw fail(400, 'La causa es demasiado larga (máx. 500).');
    const o = await get(`SELECT ot, COALESCE(anulada, 0) AS anulada FROM ordenes WHERE ot = ?`, [String(ot)]);
    if (!o) throw fail(404, 'La OT no existe.');
    const e = (await estados([o.ot])).get(o.ot);
    if (!e.lleva_reclamo) throw fail(409, 'Esta OT no se reclama a la marca: no es de PDI ni de garantía.');
    if (!e.reclamado) throw fail(409, 'Primero marcá la OT como reclamada (N.º de SAP y monto).');
    const fact = await get(`SELECT 1 AS x FROM ot_facturas WHERE ot = ? AND tipo = 'marca' AND anulada_en IS NULL`, [o.ot]);
    if (fact) throw fail(409, 'La OT ya tiene factura a la marca: no se puede marcar el claim como rechazado.');
    await run(`UPDATE garantias_reclamos SET rechazo_causa = ?, rechazo_en = CURRENT_TIMESTAMP, rechazo_por = ?, actualizado_por = ?, actualizado_en = CURRENT_TIMESTAMP WHERE ot = ?`, [c, quien, quien, o.ot]);
    return { status: 'Claim marcado como rechazado', ot: o.ot };
}
async function quitarRechazo(ot, quien = '') {
    await run(`UPDATE garantias_reclamos SET rechazo_causa = NULL, rechazo_en = NULL, rechazo_por = NULL, actualizado_por = ?, actualizado_en = CURRENT_TIMESTAMP WHERE ot = ?`, [quien, String(ot)]);
    return { status: 'Rechazo quitado', ot: String(ot) };
}

module.exports = { estados, reclamar, rechazar, quitarRechazo, TIPOS_RECLAMABLES };
