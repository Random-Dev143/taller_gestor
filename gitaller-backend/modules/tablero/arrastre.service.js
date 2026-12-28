'use strict';
// Facturación de arrastre. Hay OT entregadas desde antes de empezar a usar el libro (cientos, de meses atrás) cuya factura se emitió por
// fuera. Cargarlas a mano ahora las fecharía todas hoy (el libro y la cuenta corriente las verían como de este mes), así que se las MARCA
// como «arrastre»: dejan de alertar y de sumar en «por facturar», y quedan a la espera de importarse más adelante con su fecha real.
const { run, all, get, withTransaction } = require('../../config/database');
const fail = (status, message) => Object.assign(new Error(message), { status });
const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || '';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const hoyAr = async () => (await get(`SELECT date('now', '-3 hours') AS d`)).d;

// Entregadas, finalizadas, sin factura cargada, cerradas hasta la fecha de corte (inclusive) y todavía no marcadas.
const DONDE = `o.ot != '0000' AND COALESCE(o.anulada, 0) = 0 AND o.estado_actual = 'Finalizada'
    AND f.entregada_en IS NOT NULL AND COALESCE(f.factura_nro, '') = ''
    AND date(COALESCE(o.fecha_cierre, o.fecha_apertura), 'localtime') <= ?
    AND NOT EXISTS (SELECT 1 FROM ot_arrastre a WHERE a.ot = o.ot)`;
const DESDE = `FROM ordenes o LEFT JOIN ot_facturacion f ON f.ot = o.ot`;

async function validarFecha(hasta) {
    const h = String(hasta || '').trim();
    if (!FECHA.test(h) || isNaN(Date.parse(h))) throw fail(400, 'Indicá la fecha de corte (AAAA-MM-DD).');
    if (h > await hoyAr()) throw fail(400, 'La fecha de corte no puede ser futura.');
    return h;
}

async function resumen() {
    const r = await get(`SELECT COUNT(*) AS total, MIN(fecha_corte) AS desde_corte, MAX(fecha_corte) AS hasta_corte FROM ot_arrastre`);
    return { total: r.total, ultima_fecha_corte: r.hasta_corte || null };
}

async function vista(hasta) {
    const h = await validarFecha(hasta);
    const filas = await all(`SELECT o.ot, o.patente, date(COALESCE(o.fecha_cierre, o.fecha_apertura), 'localtime') AS fecha ${DESDE} WHERE ${DONDE} ORDER BY fecha, o.ot`, [h]);
    return { hasta: h, total: filas.length, desde: filas.length ? filas[0].fecha : null, ejemplos: filas.slice(0, 8), ya_marcadas: (await resumen()).total };
}

async function marcar(hasta, usuario) {
    const h = await validarFecha(hasta);
    const quien = nombreUsuario(usuario);
    let n = 0;
    await withTransaction(async () => {
        const r = await run(`INSERT INTO ot_arrastre (ot, fecha_corte, marcado_por) SELECT o.ot, ?, ? ${DESDE} WHERE ${DONDE}`, [h, quien, h]);
        n = r.changes || 0;
    });
    return { status: n ? `${n} OT marcadas como arrastre` : 'No había OT para marcar', marcadas: n };
}

async function quitar(ot) {
    const r = await run(`DELETE FROM ot_arrastre WHERE ot = ?`, [String(ot)]);
    if (!r.changes) throw fail(404, 'Esa OT no está marcada como arrastre.');
    return { status: 'La OT volvió a Facturación' };
}

module.exports = { resumen, vista, marcar, quitar };
