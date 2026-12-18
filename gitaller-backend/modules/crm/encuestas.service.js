'use strict';
// ─── ENCUESTAS Y NPS INTERNO ─────────────────────────────────────────────────────
// Toda OT controlada genera una encuesta para el día siguiente (seguimiento tipo 'encuesta'). Por ahora la llamada y la
// carga de la nota son manuales; más adelante la automatización escribe en la misma tabla.
// NPS clásico: % promotores (9–10) − % detractores (1–6); neutros 7–8. Objetivo configurable (85 por defecto).
const { run, all, get, withTransaction } = require('../../config/database');
const configModulos = require('../../services/config-modulos');
const f = require('./fechas');

async function crearParaOt(ot) {
    const o = await get(`SELECT o.ot, o.patente, o.asesor_legajo, COALESCE(o.anulada,0) AS anulada, u.cliente_id FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente WHERE o.ot = ?`, [ot]);
    if (!o || o.ot === '0000' || o.anulada) return null;
    const r = await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, patente, ot, fecha_objetivo, datos) VALUES ('encuesta', ?, ?, ?, ?, ?, ?)`,
        [`encuesta:${ot}`, o.cliente_id, o.patente, ot, f.sumarDias(f.hoy(), 1), JSON.stringify({ asesor_legajo: o.asesor_legajo })]);
    return r.changes ? { creada: true } : { creada: false };
}

function categoria(n) { return n >= 9 ? 'promotor' : n >= 7 ? 'neutral' : 'detractor'; }

async function cargar(seguimientoId, { nota, comentario } = {}, usuario = '') {
    const s = await get(`SELECT * FROM seguimientos WHERE id = ? AND tipo = 'encuesta'`, [seguimientoId]);
    if (!s) throw f.falla(404, 'La encuesta no existe.');
    if (s.estado === 'cerrado' && s.resultado.startsWith('Respondida')) throw f.falla(409, 'Esta encuesta ya tiene respuesta.');
    const n = Number(nota);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw f.falla(400, 'La nota tiene que ser un número entero entre 1 y 10.');
    const o = await get(`SELECT asesor_legajo FROM ordenes WHERE ot = ?`, [s.ot]);
    await withTransaction(async () => {
        await run(`INSERT INTO encuestas_respuestas (seguimiento_id, ot, patente, cliente_id, asesor_legajo, nota, comentario, cargada_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [s.id, s.ot, s.patente, s.cliente_id, o && o.asesor_legajo, n, f.texto(comentario, 600), usuario]);
        await run(`INSERT INTO seguimiento_contactos (seguimiento_id, usuario, resultado, nota) VALUES (?, ?, 'encuesta', ?)`, [s.id, usuario, `Nota ${n}`]);
        await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = ?, cerrado_en = CURRENT_TIMESTAMP, cerrado_por = ?, asignado_a = COALESCE(NULLIF(asignado_a,''), ?) WHERE id = ?`,
            [`Respondida: ${n}`, usuario, usuario, s.id]);
    });
    return { status: 'Encuesta cargada', categoria: categoria(n) };
}

const calcularNps = (p, n, d) => { const t = p + n + d; return t ? Math.round(1000 * (p - d) / t) / 10 : null; };

async function resumen({ desde, hasta, asesor } = {}) {
    const cfg = await configModulos.leer();
    const fin = hasta || f.hoy(), ini = desde || f.sumarDias(fin, -29);
    const cond = [`date(e.fecha, 'localtime') >= ?`, `date(e.fecha, 'localtime') <= ?`], p = [ini, fin];
    if (asesor) { cond.push('e.asesor_legajo = ?'); p.push(asesor); }
    const where = cond.join(' AND ');
    const agg = (alias = 'e') => `COUNT(*) AS total, SUM(CASE WHEN ${alias}.nota >= 9 THEN 1 ELSE 0 END) AS promotores,
        SUM(CASE WHEN ${alias}.nota BETWEEN 7 AND 8 THEN 1 ELSE 0 END) AS neutros, SUM(CASE WHEN ${alias}.nota <= 6 THEN 1 ELSE 0 END) AS detractores, AVG(${alias}.nota) AS promedio`;
    const forma = (r) => ({ total: r.total || 0, promotores: r.promotores || 0, neutros: r.neutros || 0, detractores: r.detractores || 0,
        promedio: r.promedio == null ? null : Math.round(r.promedio * 10) / 10, nps: calcularNps(r.promotores || 0, r.neutros || 0, r.detractores || 0) });

    const g = forma(await get(`SELECT ${agg()} FROM encuestas_respuestas e WHERE ${where}`, p));
    const controladas = await get(`SELECT COUNT(*) AS n FROM ordenes o WHERE o.controlada = 1 AND o.ot != '0000' AND COALESCE(o.anulada,0) = 0
                                   AND date(o.fecha_cierre, 'localtime') >= ? AND date(o.fecha_cierre, 'localtime') <= ? ${asesor ? 'AND o.asesor_legajo = ?' : ''}`, asesor ? [ini, fin, asesor] : [ini, fin]);
    const pendientes = await get(`SELECT COUNT(*) AS n FROM seguimientos WHERE tipo = 'encuesta' AND estado = 'pendiente'`);

    const desdeSerie = f.sumarMeses(fin.slice(0, 8) + '01', -11);
    const meses = await all(`SELECT strftime('%Y-%m', e.fecha, 'localtime') AS mes, ${agg()} FROM encuestas_respuestas e
                             WHERE date(e.fecha, 'localtime') >= ? ${asesor ? 'AND e.asesor_legajo = ?' : ''} GROUP BY mes ORDER BY mes`, asesor ? [desdeSerie, asesor] : [desdeSerie]);
    const porAsesor = await all(`SELECT e.asesor_legajo AS legajo, COALESCE(l.nombre, e.asesor_legajo, 'Sin asesor') AS nombre, ${agg()}
                                 FROM encuestas_respuestas e LEFT JOIN legajos l ON l.legajo = e.asesor_legajo WHERE ${where} GROUP BY e.asesor_legajo ORDER BY total DESC`, p);
    const detractores = await all(`SELECT e.id, e.ot, e.patente, e.nota, e.comentario, e.fecha, c.nombre AS cliente FROM encuestas_respuestas e LEFT JOIN clientes c ON c.id = e.cliente_id
                                   WHERE ${where} AND e.nota <= 6 ORDER BY e.fecha DESC LIMIT 20`, p);
    return {
        desde: ini, hasta: fin, objetivo: cfg.nps_objetivo, ...g,
        cumple: g.nps == null ? null : g.nps >= cfg.nps_objetivo,
        controladas: controladas.n, cobertura_pct: controladas.n ? Math.round(1000 * g.total / controladas.n) / 10 : null,
        pendientes_de_llamar: pendientes.n,
        meses: meses.map(m => ({ mes: m.mes, ...forma(m) })),
        por_asesor: porAsesor.map(a => ({ legajo: a.legajo, nombre: a.nombre, ...forma(a) })),
        detractores_recientes: detractores
    };
}

module.exports = { crearParaOt, cargar, resumen, categoria, calcularNps };
