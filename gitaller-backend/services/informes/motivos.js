'use strict';
// ─── MOTIVOS DE INGRESO Y TAREAS REALIZADAS ─────────────────────────────────────
// Responde "¿por qué vienen las unidades?" y "¿qué trabajos hacemos?" con lo que ya se carga:
//   · tipos de servicio de la OT (varios por OT, tabla ot_tipos_servicio), garantía, retrabajo, otra marca, turno o sin turno
//   · tareas (actividades): clase, operación SRT y grupo, y las tareas escritas a mano más repetidas
//   · modelo de unidad, kilometraje, clientes y unidades que más vuelven
// Cuidado con los recursos (la PC del taller no es un servidor):
//   · el período se limita a 10 años (3.660 días) y una sola lectura por OT trae las columnas necesarias; el resto se agrega en memoria;
//   · las tareas se agrupan en SQL con índices (ordenes.fecha_apertura → actividades.ot) y listas con tope (LIMIT);
//   · el resultado se guarda 2 minutos en memoria (misma consulta = sin tocar la base).
const { allLectura: all } = require('../../db/connection');
const tipos = require('../tipos-servicio');
const crmFechas = require('../../modules/crm/fechas');

const MAX_DIAS = 3660;   // 10 años
const TTL_MS = 2 * 60 * 1000;
const TTL_LARGO_MS = 15 * 60 * 1000;   // los períodos de más de un año cambian poco y cuestan más: se reutilizan 15 minutos
const DIAS_LARGO = 366;
const LOTE = 4000;                       // cada tantas OT el recorrido le cede el turno al servidor (no se queda trabado en un período largo)
const cache = new Map();

const TOP = 12;
const BUCKETS_KM = [[0, 10000, 'Hasta 10.000'], [10000, 50000, '10.000 a 50.000'], [50000, 100000, '50.000 a 100.000'],
    [100000, 200000, '100.000 a 200.000'], [200000, 400000, '200.000 a 400.000'], [400000, Infinity, 'Más de 400.000']];

const contar = (mapa, clave, n = 1) => mapa.set(clave, (mapa.get(clave) || 0) + n);
const topDe = (mapa, n = TOP) => [...mapa.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const pct = (n, total) => total ? Math.round(1000 * n / total) / 10 : 0;
const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Motivo principal de la OT (una sola etiqueta por OT, para el gráfico de "por qué vienen"). Orden = prioridad.
function motivoPrincipal(o, cats) {
    if (o.es_retrabajo) return 'Retrabajo';
    if (o.es_garantia) return 'Garantía';
    for (const c of ['pre_entrega', 'servicio', 'reparacion', 'chapa', 'otros']) if (cats.has(c)) return tipos.CATEGORIAS[c];
    return 'Sin clasificar';
}

async function calcular(inicio, fin, marca = '', { fresco = false } = {}) {
    const rango = `${inicio}|${fin}`;
    const dias = Math.round((new Date(fin + 'T00:00:00Z') - new Date(inicio + 'T00:00:00Z')) / 86400000);
    if (!(dias > 0) || dias > MAX_DIAS) throw Object.assign(new Error('El período debe ser de 1 a 3.660 días (10 años).'), { status: 400 });
    const largo = dias > DIAS_LARGO;
    const hit = cache.get(rango);
    if (!fresco && hit && Date.now() - hit.t < (largo ? TTL_LARGO_MS : TTL_MS)) return hit.datos;

    // 1) Una fila por OT del período (con modelo y si vino con turno).
    const ots = await all(
        `SELECT o.ot, o.patente, o.kilometraje, o.es_garantia, o.es_retrabajo, o.es_no_iveco, o.tiempo_empleado_horas AS hs,
                o.fecha_apertura, o.fecha_cierre, u.unidad AS modelo, u.cliente_id,
                EXISTS (SELECT 1 FROM turnos t WHERE t.ot = o.ot) AS con_turno
         FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente
         WHERE o.fecha_apertura >= ? AND o.fecha_apertura < ? AND COALESCE(o.anulada,0) = 0 AND o.ot != '0000'`, [inicio, fin]);
    // 2) Tipos de esas OT (varios por OT).
    const filasTipos = await all(
        `SELECT t.ot, t.tipo FROM ot_tipos_servicio t JOIN ordenes o ON o.ot = t.ot
         WHERE o.fecha_apertura >= ? AND o.fecha_apertura < ? AND COALESCE(o.anulada,0) = 0 AND o.ot != '0000'`, [inicio, fin]);
    const tiposDe = new Map();
    for (const r of filasTipos) { if (!tiposDe.has(r.ot)) tiposDe.set(r.ot, []); tiposDe.get(r.ot).push(r.tipo); }

    const porTipo = new Map(), porCat = new Map(), porMotivo = new Map(), combos = new Map(), porModelo = new Map(),
        porKm = new Map(BUCKETS_KM.map(b => [b[2], 0])), porPatente = new Map(), porCliente = new Map(), hsTipo = new Map(), cicloTipo = new Map();
    const origen = { turno: 0, sin_turno: 0, garantia: 0, retrabajo: 0, otra_marca: 0 };
    let sinTipo = 0, servicioMasReparacion = 0;

    let n = 0;
    for (const o of ots) {
        if (++n % LOTE === 0) await new Promise(r => setImmediate(r));   // deja pasar a las demás peticiones
        const lista = tiposDe.get(o.ot) || [];
        const cats = new Set(lista.map(tipos.categoriaDe));
        if (!lista.length) sinTipo++;
        for (const t of lista) {
            contar(porTipo, t);
            if (o.hs > 0) { const a = hsTipo.get(t) || { s: 0, n: 0 }; a.s += o.hs; a.n++; hsTipo.set(t, a); }
            if (o.fecha_cierre && o.fecha_apertura) {
                const d = (new Date(o.fecha_cierre) - new Date(o.fecha_apertura)) / 86400000;
                if (d >= 0) { const a = cicloTipo.get(t) || { s: 0, n: 0 }; a.s += d; a.n++; cicloTipo.set(t, a); }
            }
        }
        for (const c of cats) contar(porCat, c);
        if (cats.has('servicio') && cats.has('reparacion')) servicioMasReparacion++;
        if (lista.length > 1) contar(combos, [...lista].sort().join(' + '));
        contar(porMotivo, motivoPrincipal(o, cats));
        o.con_turno ? origen.turno++ : origen.sin_turno++;
        if (o.es_garantia) origen.garantia++;
        if (o.es_retrabajo) origen.retrabajo++;
        if (o.es_no_iveco) origen.otra_marca++;
        if (o.modelo) contar(porModelo, String(o.modelo).trim().toUpperCase());
        const km = crmFechas.soloKm(o.kilometraje);
        if (km) { const b = BUCKETS_KM.find(x => km >= x[0] && km < x[1]); if (b) contar(porKm, b[2]); }
        contar(porPatente, o.patente);
        if (o.cliente_id) contar(porCliente, o.cliente_id);
    }
    const total = ots.length;

    // 3) Tareas del período, agrupadas en SQL (una consulta por dimensión, todas con LIMIT).
    const rangoOt = `FROM actividades a JOIN ordenes o ON o.ot = a.ot
        WHERE o.fecha_apertura >= ? AND o.fecha_apertura < ? AND COALESCE(o.anulada,0) = 0 AND o.ot != '0000'`;
    const [porClase, porGrupo, topOperaciones, topTexto, totTareas] = await Promise.all([
        all(`SELECT COALESCE(a.clase_servicio, 'ligero') AS clase, COUNT(*) AS tareas, ROUND(COALESCE(SUM(a.tiempo_real),0),1) AS horas ${rangoOt} GROUP BY 1`, [inicio, fin]),
        all(`SELECT COALESCE(NULLIF(TRIM(s.grupo),''), 'Sin grupo') AS grupo, COUNT(*) AS tareas, COUNT(DISTINCT a.ot) AS ot, ROUND(COALESCE(SUM(a.tiempo_real),0),1) AS horas
             FROM actividades a JOIN ordenes o ON o.ot = a.ot JOIN srt_operaciones s ON s.id = a.srt_id
             WHERE o.fecha_apertura >= ? AND o.fecha_apertura < ? AND COALESCE(o.anulada,0) = 0 AND o.ot != '0000'
             GROUP BY 1 ORDER BY tareas DESC LIMIT ${TOP}`, [inicio, fin]),
        all(`SELECT s.codigo, s.descripcion, COUNT(*) AS tareas, COUNT(DISTINCT a.ot) AS ot, ROUND(COALESCE(SUM(a.tiempo_real),0),1) AS horas
             FROM actividades a JOIN ordenes o ON o.ot = a.ot JOIN srt_operaciones s ON s.id = a.srt_id
             WHERE o.fecha_apertura >= ? AND o.fecha_apertura < ? AND COALESCE(o.anulada,0) = 0 AND o.ot != '0000'
             GROUP BY s.id ORDER BY tareas DESC LIMIT ${TOP}`, [inicio, fin]),
        all(`SELECT LOWER(TRIM(a.descripcion)) AS texto, COUNT(*) AS tareas, COUNT(DISTINCT a.ot) AS ot ${rangoOt} AND a.srt_id IS NULL AND TRIM(a.descripcion) != ''
             GROUP BY 1 ORDER BY tareas DESC LIMIT ${TOP}`, [inicio, fin]),
        all(`SELECT COUNT(*) AS n, SUM(CASE WHEN a.srt_id IS NULL THEN 1 ELSE 0 END) AS sin_srt ${rangoOt}`, [inicio, fin])
    ]);

    // 4) Tendencia de 6 meses por categoría (una consulta acotada).
    const desde6 = crmFechas.sumarMeses(inicio, -5).slice(0, 7) + '-01';
    const tend = await all(
        `SELECT substr(o.fecha_apertura,1,7) AS mes, t.tipo FROM ordenes o JOIN ot_tipos_servicio t ON t.ot = o.ot
         WHERE o.fecha_apertura >= ? AND o.fecha_apertura < ? AND COALESCE(o.anulada,0) = 0 AND o.ot != '0000'`, [desde6, fin]);
    const meses = new Map();
    for (const r of tend) {
        const m = meses.get(r.mes) || {}; const c = tipos.categoriaDe(r.tipo); m[c] = (m[c] || 0) + 1; meses.set(r.mes, m);
    }

    const etiqueta = Object.fromEntries(tipos.lista(marca).map(t => [t.clave, t.etiqueta]));
    const promedio = (mapa, k) => { const a = mapa.get(k); return a && a.n ? Math.round(10 * a.s / a.n) / 10 : null; };
    const datos = {
        periodo: { inicio, fin }, total_ot: total,
        calidad_dato: { sin_tipo: sinTipo, pct_sin_tipo: pct(sinTipo, total) },
        motivos: topDe(porMotivo, 20).map(([motivo, n]) => ({ motivo, ot: n, pct: pct(n, total) })),
        por_tipo: topDe(porTipo, 20).map(([clave, n]) => ({ clave, etiqueta: etiqueta[clave] || clave, categoria: tipos.categoriaDe(clave), ot: n, pct: pct(n, total),
            horas_promedio: promedio(hsTipo, clave), ciclo_dias: promedio(cicloTipo, clave) })),
        por_categoria: topDe(porCat, 10).map(([c, n]) => ({ categoria: c, etiqueta: tipos.CATEGORIAS[c] || c, ot: n, pct: pct(n, total) })),
        combinaciones: topDe(combos, 8).map(([k, n]) => ({ tipos: k.split(' + ').map(c => etiqueta[c] || c), ot: n })),
        servicio_mas_reparacion: servicioMasReparacion,
        origen: { ...origen, pct_con_turno: pct(origen.turno, total) },
        tareas: { total: totTareas[0].n || 0, sin_srt: totTareas[0].sin_srt || 0, por_clase: porClase, por_grupo: porGrupo, top_operaciones: topOperaciones,
            top_texto_libre: topTexto },
        modelos: topDe(porModelo).map(([modelo, n]) => ({ modelo, ot: n, pct: pct(n, total) })),
        kilometraje: [...porKm.entries()].map(([rango, n]) => ({ rango, ot: n })),
        clientes_frecuentes: topDe(porCliente, 8).map(([id, n]) => ({ cliente_id: id, ot: n })),
        unidades_que_vuelven: topDe(porPatente, 8).filter(([, n]) => n > 1).map(([patente, n]) => ({ patente, ot: n })),
        tendencia: [...meses.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([mes, c]) => ({ mes, ...c }))
    };
    // Nombres de clientes solo de los pocos que se muestran (una consulta con IN acotado).
    if (datos.clientes_frecuentes.length) {
        const ids = datos.clientes_frecuentes.map(c => c.cliente_id);
        const nom = new Map((await all(`SELECT id, nombre FROM clientes WHERE id IN (${ids.map(() => '?').join(',')})`, ids)).map(r => [r.id, r.nombre]));
        datos.clientes_frecuentes = datos.clientes_frecuentes.map(c => ({ cliente: nom.get(c.cliente_id) || '', ot: c.ot }));
    }
    if (cache.size >= 20) cache.delete(cache.keys().next().value);
    cache.set(rango, { t: Date.now(), datos });
    return datos;
}

const vaciarCache = () => cache.clear();
module.exports = { calcular, vaciarCache };
