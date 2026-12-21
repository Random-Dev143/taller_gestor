'use strict';
// ─── ENCUESTAS Y NPS INTERNO ─────────────────────────────────────────────────────
// Toda OT controlada genera una encuesta para el día siguiente (seguimiento tipo 'encuesta'). Por ahora la llamada y la
// carga de la nota son manuales; más adelante la automatización escribe en la misma tabla.
// NPS clásico: % promotores (9–10) − % detractores (1–6); neutros 7–8. Objetivo configurable (85 por defecto).
const { run, all, get, withTransaction } = require('../../config/database');
const configModulos = require('../../services/config-modulos');
const f = require('./fechas');
const { proximoDiaHabil } = require('./dias-habiles');
const { MOTIVOS, calcularMotivo } = require('../../services/nps-motivos');

async function crearParaOt(ot) {
    const o = await get(`SELECT o.ot, o.patente, o.asesor_legajo, COALESCE(o.anulada,0) AS anulada, u.cliente_id FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente WHERE o.ot = ?`, [ot]);
    if (!o || o.ot === '0000' || o.anulada) return null;
    // La llamada es el día hábil siguiente al control (sin domingos ni feriados; el sábado según Configuración).
    const r = await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, patente, ot, fecha_objetivo, datos) VALUES ('encuesta', ?, ?, ?, ?, ?, ?)`,
        [`encuesta:${ot}`, o.cliente_id, o.patente, ot, await proximoDiaHabil(f.hoy()), JSON.stringify({ asesor_legajo: o.asesor_legajo })]);
    return r.changes ? { creada: true } : { creada: false };
}

// Las tres preguntas de la encuesta (cada una con nota de 1 a 10). Para el NPS interno cuenta SOLO la del concesionario;
// marca y unidad, y el promedio de las tres, se miran aparte en los paneles de gerencia y posventa.
const PREGUNTAS = ['marca', 'unidad', 'concesionario'];
const ROTULO = { marca: 'Marca', unidad: 'Unidad', concesionario: 'Concesionario' };
const promedio3 = (v) => Math.round((10 * v.reduce((a, b) => a + b, 0)) / v.length) / 10;

function categoria(n) { return n >= 9 ? 'promotor' : n >= 7 ? 'neutral' : 'detractor'; }

async function cargar(seguimientoId, { nota, notas, comentario, comentarios } = {}, usuario = '') {
    const s = await get(`SELECT * FROM seguimientos WHERE id = ? AND tipo = 'encuesta'`, [seguimientoId]);
    if (!s) throw f.falla(404, 'La encuesta no existe.');
    if (s.estado === 'cerrado' && s.resultado.startsWith('Respondida')) throw f.falla(409, 'Esta encuesta ya tiene respuesta.');
    // Con `notas` ({ marca, unidad, concesionario }) la nota del NPS es la del concesionario; `nota` sola (una pregunta) se sigue aceptando.
    let n, detalle = {}, texto = f.texto(comentario, 600);
    if (notas && typeof notas === 'object') {
        const v = PREGUNTAS.map((k) => Number(notas[k]));
        if (v.some((x) => !Number.isInteger(x) || x < 1 || x > 10)) throw f.falla(400, 'Las tres notas (marca, unidad y concesionario) tienen que ser números enteros entre 1 y 10.');
        detalle = { marca: v[0], unidad: v[1], concesionario: v[2], promedio: promedio3(v) };
        n = detalle.concesionario;
        // Cada nota de detractor (1 a 6) lleva su comentario: hay que entender por qué.
        const com = comentarios && typeof comentarios === 'object' ? comentarios : {};
        const partes = [];
        for (const k of PREGUNTAS) {
            const c = f.texto(com[k], 300);
            if (detalle[k] <= 6 && !c) throw f.falla(400, `Anotá qué dijo el cliente sobre ${k === 'unidad' ? 'la unidad' : k === 'marca' ? 'la marca' : 'el concesionario'}: la nota es de detractor.`);
            if (c) partes.push(`${ROTULO[k]}: ${c}`);
        }
        if (texto) partes.push(texto);
        texto = f.texto(partes.join(' | '), 900);
    } else {
        n = Number(nota);
        if (!Number.isInteger(n) || n < 1 || n > 10) throw f.falla(400, 'La nota tiene que ser un número entero entre 1 y 10.');
    }
    const o = await get(`SELECT asesor_legajo FROM ordenes WHERE ot = ?`, [s.ot]);
    await withTransaction(async () => {
        await run(`INSERT INTO encuestas_respuestas (seguimiento_id, ot, patente, cliente_id, asesor_legajo, nota, nota_marca, nota_unidad, nota_concesionario, nota_promedio, comentario, cargada_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [s.id, s.ot, s.patente, s.cliente_id, o && o.asesor_legajo, n, detalle.marca || null, detalle.unidad || null, detalle.concesionario || null, detalle.promedio || null, texto, usuario]);
        await run(`INSERT INTO seguimiento_contactos (seguimiento_id, usuario, resultado, nota) VALUES (?, ?, 'encuesta', ?)`, [s.id, usuario, detalle.marca ? `Marca ${detalle.marca}, unidad ${detalle.unidad}, concesionario ${detalle.concesionario} (promedio ${detalle.promedio})` : `Nota ${n}`]);
        await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = ?, cerrado_en = CURRENT_TIMESTAMP, cerrado_por = ?, asignado_a = COALESCE(NULLIF(asignado_a,''), ?) WHERE id = ?`,
            [`Respondida: ${n}`, usuario, usuario, s.id]);
    });
    return { status: 'Encuesta cargada', nota: n, promedio: detalle.promedio == null ? null : detalle.promedio, categoria: categoria(n) };
}

// ── Descartar una encuesta ──
// Se descarta por las mismas causas que usa la planilla de NPS automático (services/nps-motivos). "Abierta" no aplica: la OT ya está controlada.
const MOTIVOS_DESCARTE = MOTIVOS.filter((m) => m !== 'Abierta');

async function motivoSugerido(seguimientoId) {
    const s = await get(`SELECT ot FROM seguimientos WHERE id = ? AND tipo = 'encuesta'`, [seguimientoId]);
    if (!s) throw f.falla(404, 'La encuesta no existe.');
    const o = await get(`SELECT o.ot, o.es_garantia, o.es_no_iveco, o.fecha_cierre, o.anulada, o.motivo_descarte_manual, c.nombre AS cliente
                         FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id WHERE o.ot = ?`, [s.ot]);
    if (!o) return { motivo: '', motivos: MOTIVOS_DESCARTE };
    const tareas = (await all(`SELECT descripcion FROM actividades WHERE ot = ?`, [s.ot])).map((t) => t.descripcion);
    const m = calcularMotivo({ orden: o, cliente: o.cliente, tareas });
    return { motivo: MOTIVOS_DESCARTE.includes(m) ? m : '', motivos: MOTIVOS_DESCARTE };
}

async function descartar(seguimientoId, { motivo, nota } = {}, usuario = '') {
    const s = await get(`SELECT * FROM seguimientos WHERE id = ? AND tipo = 'encuesta'`, [seguimientoId]);
    if (!s) throw f.falla(404, 'La encuesta no existe.');
    if (s.estado === 'cerrado') throw f.falla(409, 'Esta encuesta ya está cerrada.');
    if (!MOTIVOS_DESCARTE.includes(motivo)) throw f.falla(400, `Elegí un motivo de descarte: ${MOTIVOS_DESCARTE.join(', ')}.`);
    const detalle = f.texto(nota, 300);
    if (motivo === 'Otros' && detalle.length < 3) throw f.falla(400, 'Con el motivo "Otros" contá en una línea por qué se descarta.');
    await withTransaction(async () => {
        await run(`INSERT INTO seguimiento_contactos (seguimiento_id, usuario, resultado, nota) VALUES (?, ?, 'descartada', ?)`, [s.id, usuario, `${motivo}${detalle ? ' — ' + detalle : ''}`]);
        await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = ?, nota = ?, cerrado_en = CURRENT_TIMESTAMP, cerrado_por = ? WHERE id = ?`,
            [`Descartada: ${motivo}`, detalle || s.nota, usuario, s.id]);
    });
    return { status: 'Encuesta descartada', motivo };
}

// Encuestas pendientes de unidades de otra marca (la OT está marcada así): se pueden descartar todas juntas.
async function pendientesOtraMarca() {
    const filas = await all(`SELECT s.id, s.ot, s.patente, c.nombre AS cliente FROM seguimientos s
                             JOIN ordenes o ON o.ot = s.ot LEFT JOIN clientes c ON c.id = s.cliente_id
                             WHERE s.tipo = 'encuesta' AND s.estado = 'pendiente' AND COALESCE(o.es_no_iveco, 0) = 1 AND COALESCE(o.anulada, 0) = 0 ORDER BY s.fecha_objetivo, s.id`);
    const out = [];
    for (const x of filas) if ((await motivoSugerido(x.id)).motivo === 'Otra marca') out.push(x);   // mismo criterio que el NPS automático
    return out;
}

async function descartarOtraMarca(usuario = '') {
    const lista = await pendientesOtraMarca();
    for (const x of lista) await descartar(x.id, { motivo: 'Otra marca', nota: 'Descartada en lote: unidad de otra marca' }, usuario);
    return { status: lista.length ? 'Encuestas descartadas' : 'No había encuestas de otra marca', descartadas: lista.length };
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
                                   AND NOT EXISTS (SELECT 1 FROM seguimientos s WHERE s.tipo = 'encuesta' AND s.ot = o.ot AND s.estado = 'cerrado' AND s.resultado LIKE 'Descartada:%')
                                   AND date(o.fecha_cierre, 'localtime') >= ? AND date(o.fecha_cierre, 'localtime') <= ? ${asesor ? 'AND o.asesor_legajo = ?' : ''}`, asesor ? [ini, fin, asesor] : [ini, fin]);
    const pendientes = await get(`SELECT COUNT(*) AS n FROM seguimientos WHERE tipo = 'encuesta' AND estado = 'pendiente'`);
    // Encuestas que se cerraron sin respuesta en el período: descartadas (con su causa) y clientes que no atendieron las 3 llamadas.
    const cerradas = await all(`SELECT resultado, COUNT(*) AS n FROM seguimientos WHERE tipo = 'encuesta' AND estado = 'cerrado'
                                AND (resultado LIKE 'Descartada:%' OR resultado LIKE 'No atendió%') AND date(cerrado_en, 'localtime') >= ? AND date(cerrado_en, 'localtime') <= ? GROUP BY resultado`, [ini, fin]);
    const descartadas = { total: 0, por_motivo: [] };
    let noAtendieron = 0;
    for (const c of cerradas) {
        if (c.resultado.startsWith('Descartada:')) { descartadas.total += c.n; descartadas.por_motivo.push({ motivo: c.resultado.slice(12), n: c.n }); }
        else noAtendieron += c.n;
    }
    descartadas.por_motivo.sort((a, b) => b.n - a.n);

    const desdeSerie = f.sumarMeses(fin.slice(0, 8) + '01', -11);
    const meses = await all(`SELECT strftime('%Y-%m', e.fecha, 'localtime') AS mes, ${agg()} FROM encuestas_respuestas e
                             WHERE date(e.fecha, 'localtime') >= ? ${asesor ? 'AND e.asesor_legajo = ?' : ''} GROUP BY mes ORDER BY mes`, asesor ? [desdeSerie, asesor] : [desdeSerie]);
    const porAsesor = await all(`SELECT e.asesor_legajo AS legajo, COALESCE(l.nombre, e.asesor_legajo, 'Sin asesor') AS nombre, ${agg()}
                                 FROM encuestas_respuestas e LEFT JOIN legajos l ON l.legajo = e.asesor_legajo WHERE ${where} GROUP BY e.asesor_legajo ORDER BY total DESC`, p);
    const detractores = await all(`SELECT e.id, e.ot, e.patente, e.nota, e.nota_marca, e.nota_unidad, e.nota_concesionario, e.comentario, e.fecha, c.nombre AS cliente FROM encuestas_respuestas e LEFT JOIN clientes c ON c.id = e.cliente_id
                                   WHERE ${where} AND (e.nota <= 6 OR e.nota_marca <= 6 OR e.nota_unidad <= 6) ORDER BY e.fecha DESC LIMIT 20`, p);
    // Las tres preguntas por separado (marca, unidad, concesionario) y el promedio de las tres. Solo cuentan las respuestas
    // con las tres notas; las anteriores a la encuesta de 3 preguntas tenían una sola nota y no se mezclan acá.
    const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
    const porPregunta = { respuestas: 0 };
    for (const k of PREGUNTAS) {
        const c = `e.nota_${k}`;
        const r = await get(`SELECT COUNT(${c}) AS total, SUM(CASE WHEN ${c} >= 9 THEN 1 ELSE 0 END) AS promotores, SUM(CASE WHEN ${c} BETWEEN 7 AND 8 THEN 1 ELSE 0 END) AS neutros,
                             SUM(CASE WHEN ${c} <= 6 THEN 1 ELSE 0 END) AS detractores, AVG(${c}) AS promedio FROM encuestas_respuestas e WHERE ${where} AND e.nota_marca IS NOT NULL`, p);
        porPregunta[k] = forma(r);
        porPregunta.respuestas = r.total || 0;
    }
    const pg = await get(`SELECT AVG(e.nota_promedio) AS promedio FROM encuestas_respuestas e WHERE ${where} AND e.nota_marca IS NOT NULL`, p);
    porPregunta.promedio_general = r1(pg.promedio);
    return {
        por_pregunta: porPregunta,
        desde: ini, hasta: fin, objetivo: cfg.nps_objetivo, ...g,
        cumple: g.nps == null ? null : g.nps >= cfg.nps_objetivo,
        controladas: controladas.n, cobertura_pct: controladas.n ? Math.round(1000 * g.total / controladas.n) / 10 : null,
        pendientes_de_llamar: pendientes.n, descartadas, no_atendieron: noAtendieron,
        meses: meses.map(m => ({ mes: m.mes, ...forma(m) })),
        por_asesor: porAsesor.map(a => ({ legajo: a.legajo, nombre: a.nombre, ...forma(a) })),
        detractores_recientes: detractores
    };
}

module.exports = { crearParaOt, cargar, descartar, pendientesOtraMarca, descartarOtraMarca, motivoSugerido, MOTIVOS_DESCARTE, resumen, categoria, calcularNps, promedio3, PREGUNTAS };
