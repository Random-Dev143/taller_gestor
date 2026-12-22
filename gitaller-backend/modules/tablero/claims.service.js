'use strict';
// ─── CLAIMS DE GARANTÍA ────────────────────────────────────────────
// Las garantías se reclaman a la marca en un claim con número. Un claim agrupa varias garantías (varias OT de garantía).
// El número lo da quien carga; si no existe se crea, si existe la OT se suma a ese claim.

const { run, all, get } = require('../../config/database');
const { desglose } = require('../../services/montos-ot');

const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => (v === undefined || v === null) ? '' : String(v).trim();
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || '';

// Las OT de un claim con lo que cada una aporta (garantía, sin IVA).
async function ordenesDe(claimId) {
    const filas = await all(`SELECT x.ot, u.patente, u.unidad, c.nombre AS cliente FROM ot_garantia_claim x JOIN ordenes o ON o.ot = x.ot
                             JOIN unidades u ON u.patente = o.patente JOIN clientes c ON c.id = u.cliente_id WHERE x.claim_id = ? ORDER BY x.asignado_en, x.ot`, [claimId]);
    const m = await desglose(filas.map(f => f.ot));
    return filas.map(f => {
        const g = (m.get(f.ot) || {}).garantia || { mano_obra: 0, repuestos: 0, cargos_directos: 0, total: 0 };
        return { ...f, mano_obra: g.mano_obra, repuestos: g.repuestos, cargos_directos: g.cargos_directos, total: g.total };
    });
}

// El claim al que pertenece una OT (o null), con las demás OT que van en el mismo claim.
async function delaOt(ot) {
    const c = await get(`SELECT g.id, g.numero, g.nota FROM ot_garantia_claim x JOIN garantia_claims g ON g.id = x.claim_id WHERE x.ot = ?`, [ot]);
    if (!c) return null;
    const ordenes = await ordenesDe(c.id);
    return { ...c, ordenes, total: r2(ordenes.reduce((t, o) => t + o.total, 0)) };
}

// Los importes de garantía salen del claim: sin número de claim no se cargan montos de garantía.
async function exigirClaim(ot) {
    if (!(await get(`SELECT 1 AS ok FROM ot_garantia_claim WHERE ot = ?`, [ot]))) throw fail(409, 'Asigná primero el número de claim de la garantía: los importes de garantía se cargan contra un claim.');
}

// Pone la OT en el claim con ese número (lo crea si no existe). Número vacío = sacar la OT de su claim.
async function asignar(ot, numero, usuario) {
    const o = await get(`SELECT ot, COALESCE(es_garantia,0) AS es_garantia, COALESCE(anulada,0) AS anulada FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw fail(404, 'La OT no existe.');
    const n = txt(numero);
    if (!n) {
        const imp = await get(`SELECT COALESCE(monto_mano_obra_garantia,0) + COALESCE(monto_repuestos_garantia,0) AS m,
                                      (SELECT COUNT(*) FROM ot_compras c WHERE c.ot = o.ot AND c.es_garantia = 1 AND c.anulada_en IS NULL) AS compras FROM ordenes o WHERE o.ot = ?`, [ot]);
        if (imp && (imp.m > 0 || imp.compras > 0)) throw fail(409, 'La OT tiene importes de garantía cargados: no puede quedar sin claim. Cambiá el número de claim o anulá primero esos importes.');
        await run(`DELETE FROM ot_garantia_claim WHERE ot = ?`, [ot]); return { status: 'La OT salió del claim', claim: null }; }
    if (!o.es_garantia) throw fail(400, 'La OT no es de garantía: solo las OT de garantía van en un claim.');
    if (o.anulada) throw fail(409, 'La OT está anulada.');
    if (n.length > 40) throw fail(400, 'El número de claim es demasiado largo (hasta 40 caracteres).');
    let g = await get(`SELECT id FROM garantia_claims WHERE numero = ? COLLATE NOCASE`, [n]);
    if (!g) g = { id: (await run(`INSERT INTO garantia_claims (numero, creado_por) VALUES (?, ?)`, [n, nombreUsuario(usuario)])).lastID };
    await run(`INSERT INTO ot_garantia_claim (ot, claim_id, asignado_por) VALUES (?, ?, ?)
               ON CONFLICT(ot) DO UPDATE SET claim_id = excluded.claim_id, asignado_por = excluded.asignado_por, asignado_en = CURRENT_TIMESTAMP`, [ot, g.id, nombreUsuario(usuario)]);
    return { status: 'OT agregada al claim', claim: await delaOt(ot) };
}

async function listar(q) {
    const b = txt(q);
    const w = b ? `WHERE g.numero LIKE ? OR EXISTS (SELECT 1 FROM ot_garantia_claim y WHERE y.claim_id = g.id AND y.ot LIKE ?)` : '';
    const a = b ? [`%${b}%`, `%${b}%`] : [];
    const claims = await all(`SELECT g.id, g.numero, g.nota, g.creado_en FROM garantia_claims g ${w} ORDER BY g.id DESC LIMIT 100`, a);
    for (const c of claims) { c.ordenes = await ordenesDe(c.id); c.total = r2(c.ordenes.reduce((t, o) => t + o.total, 0)); }
    return claims;
}

module.exports = { delaOt, asignar, listar, exigirClaim };
