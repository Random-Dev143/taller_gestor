'use strict';
// ─── INDICADORES DEL TABLERO DE PROCESOS ─────────────────────────────────────────────────────────────────────────
// Salen del historial inalterable (`tablero_movimientos`): cada paso de cada tarjeta con su fecha y hora. El tiempo en una etapa
// es el que pasa entre que la tarjeta entra y que sale (tiempo corrido, en horas). Solo cuentan las etapas YA terminadas dentro
// del período; lo que está pasando ahora se ve en "Dónde se acumula el trabajo".
// Cada usuario elige cuáles ver (tabla `tablero_indicadores_pref`); los desactivados ni se calculan.
const { run, all, get } = require('../../config/database');

const ETAPAS_NOMBRE = {
    turno: 'Turno', n3: 'N-3', n2: 'N-2', n1: 'N-1', hoy: 'Turno hoy', repuestos: 'Repuestos · pre-pull', diagnostico: 'Diagnóstico',
    en_espera: 'En espera', en_proceso: 'En proceso', pausado: 'Pausado', a_controlar: 'A controlar', a_facturar: 'A facturar', listo: 'Listo para la entrega'
};
const ORDEN = ['turno', 'n3', 'n2', 'n1', 'hoy', 'repuestos', 'diagnostico', 'en_espera', 'en_proceso', 'a_controlar', 'a_facturar', 'listo'];
const PAUSAS = ['Aceptación de presupuesto', 'Trabajos de terceros', 'Espera de repuestos', 'Pausa del mecánico'];

const CATALOGO = [
    { id: 'cuellos', titulo: 'Dónde se acumula el trabajo', ayuda: 'Tarjetas abiertas ahora en cada etapa, cuánto llevan y cuál es la más vieja. Es el cuello de botella de hoy.' },
    { id: 'ciclo_total', titulo: 'Del turno a la entrega', ayuda: 'Tiempo total de las tarjetas entregadas en el período, general y por tipo de trabajo.' },
    { id: 'entregas_semana', titulo: 'Ingresos y entregas por semana', ayuda: 'Cuántas tarjetas entraron al tablero y cuántas se entregaron cada semana.' },
    { id: 'tiempo_repuestos', titulo: 'Repuestos · pre-pull', ayuda: 'Cuánto tarda repuestos en confirmar que tiene lo pedido, desde que la tarjeta entra a esa etapa.' },
    { id: 'repuestos_confirmacion', titulo: 'Confirmación de repuestos', ayuda: 'Desde que se carga un repuesto al turno hasta que se tilda "Sí", y cuántos llevan más de 24 h sin confirmar.' },
    { id: 'tiempo_diagnostico', titulo: 'Diagnóstico', ayuda: 'Tiempo que pasa un turno en diagnóstico hasta que se marca como hecho.' },
    { id: 'tiempo_espera', titulo: 'En espera hasta comenzar', ayuda: 'Desde que la OT está lista para trabajar (pre-pull confirmado) hasta que un mecánico comienza.' },
    { id: 'tiempo_proceso', titulo: 'En proceso', ayuda: 'Tiempo que la OT pasa trabajándose (sin contar las pausas).' },
    { id: 'pausas', titulo: 'Pausas por motivo', ayuda: 'Cuántas veces y cuánto se frena el trabajo por aceptación de presupuesto, terceros, repuestos o pausa del mecánico.' },
    { id: 'tiempo_control', titulo: 'A controlar', ayuda: 'Desde que termina el trabajo hasta que el jefe de taller lo controla.' },
    { id: 'tiempo_facturacion', titulo: 'A facturar', ayuda: 'Desde que la OT está controlada hasta que tiene número de factura.' },
    { id: 'tiempo_entrega', titulo: 'Listo para la entrega', ayuda: 'Desde que la unidad está lista (con factura) hasta que se entrega.' },
    { id: 'retrocesos', titulo: 'Retrocesos', ayuda: 'Tarjetas que volvieron a una etapa anterior (por ejemplo, de "a controlar" otra vez a "en proceso"). Indican retrabajo o controles rechazados.' },
    { id: 'acciones_usuarios', titulo: 'Quién mueve el tablero', ayuda: 'Pasos automáticos y pasos hechos a mano, y cuántos hizo cada persona.' }
];
const IDS = CATALOGO.map(c => c.id);

// ── utilidades puras (se prueban sin base) ──
const ms = (utc) => (utc ? Date.parse(String(utc).replace(' ', 'T') + 'Z') : NaN);
const horas = (a, b) => (b - a) / 3600000;
const r1 = (x) => (x == null || Number.isNaN(x) ? null : Math.round(x * 10) / 10);

function estadisticas(valores) {
    const v = valores.filter(x => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
    if (!v.length) return { n: 0, promedio: null, mediana: null, maximo: null };
    const med = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    return { n: v.length, promedio: r1(v.reduce((a, b) => a + b, 0) / v.length), mediana: r1(med), maximo: r1(v[v.length - 1]) };
}

// Convierte los pasos de una tarjeta (ordenados) en tramos: "estuvo en tal etapa de tal a tal hora". El tramo que sigue abierto tiene fin null.
function tramos(movs) {
    const out = [];
    for (let i = 0; i < movs.length; i++) {
        const m = movs[i];
        if (m.etapa_a === 'cerrada') continue;
        const sig = movs[i + 1];
        out.push({ tarjeta_id: m.tarjeta_id, etapa: m.etapa_a, sub: m.subestado || '', ini: ms(m.ts), fin: sig ? ms(sig.ts) : null });
    }
    return out;
}

const rango = (desde, hasta) => ({
    ini: Date.parse(`${desde}T03:00:00Z`),                       // 00:00 de Argentina (UTC-3)
    fin: Date.parse(`${hasta}T03:00:00Z`) + 86400000,
    desdeUtc: `${desde} 03:00:00`,
    hastaUtc: new Date(Date.parse(`${hasta}T03:00:00Z`) + 86400000).toISOString().slice(0, 19).replace('T', ' ')
});
const diaLocal = (t) => new Date(t - 3 * 3600000).toISOString().slice(0, 10);
const lunesDe = (iso) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

// Tiempo por tarjeta en una etapa: suma de los tramos terminados dentro del período.
function tiempoPorEtapa(trs, etapa, { ini, fin }, filtroSub) {
    const porTarjeta = new Map();
    for (const t of trs) {
        if (t.etapa !== etapa || t.fin == null || t.fin < ini || t.fin >= fin) continue;
        if (filtroSub && t.sub !== filtroSub) continue;
        porTarjeta.set(t.tarjeta_id, (porTarjeta.get(t.tarjeta_id) || 0) + horas(t.ini, t.fin));
    }
    return [...porTarjeta.values()];
}

// ── cálculo de cada indicador ──
async function calcular(id, ctx) {
    const { rg, trs, movs, ahora } = ctx;
    const etapa = { tiempo_repuestos: 'repuestos', tiempo_diagnostico: 'diagnostico', tiempo_espera: 'en_espera', tiempo_proceso: 'en_proceso',
        tiempo_control: 'a_controlar', tiempo_facturacion: 'a_facturar', tiempo_entrega: 'listo' }[id];
    if (etapa) return { tipo: 'tiempo', ...estadisticas(tiempoPorEtapa(trs, etapa, rg)) };
    switch (id) {
        case 'pausas': {
            const filas = PAUSAS.map(p => {
                const v = [];
                for (const t of trs) if (t.etapa === 'pausado' && t.sub === p && t.fin != null && t.fin >= rg.ini && t.fin < rg.fin) v.push(horas(t.ini, t.fin));
                const e = estadisticas(v);
                return { motivo: p, veces: v.length, promedio: e.promedio, maximo: e.maximo, total: r1(v.reduce((a, b) => a + b, 0)) };
            });
            const suma = filas.reduce((a, f) => a + f.total, 0);
            return { tipo: 'pausas', filas: filas.map(f => ({ ...f, porcentaje: suma ? Math.round(1000 * f.total / suma) / 10 : null })) };
        }
        case 'cuellos': {
            const abiertas = await all(`SELECT t.id, t.clave, t.etapa, t.subestado, t.etapa_desde, t.ot, tu.codigo AS codigo_turno
                                        FROM tablero_tarjetas t LEFT JOIN turnos tu ON tu.id = t.turno_id WHERE t.cerrada_en IS NULL`);
            const por = new Map();
            for (const a of abiertas) {
                const h = horas(ms(a.etapa_desde), ahora);
                const x = por.get(a.etapa) || { etapa: a.etapa, abiertas: 0, suma: 0, max: -1, ref: '' };
                x.abiertas++; x.suma += h;
                if (h > x.max) { x.max = h; x.ref = a.ot ? `OT ${a.ot}` : (a.codigo_turno || a.clave); }
                por.set(a.etapa, x);
            }
            const claves = [...ORDEN.slice(0, 12), 'pausado'].filter((v, i, ar) => ar.indexOf(v) === i);
            const filas = claves.filter(k => por.has(k)).map(k => { const x = por.get(k); return { etapa: k, nombre: ETAPAS_NOMBRE[k], abiertas: x.abiertas, promedio: r1(x.suma / x.abiertas), mas_vieja: r1(x.max), referencia: x.ref }; });
            // Las etapas de fecha (turno, N-x) esperan por definición: el cuello de botella se busca en las demás.
            const trabajo = filas.filter(f => !['turno', 'n3', 'n2', 'n1', 'hoy'].includes(f.etapa));
            const peor = trabajo.slice().sort((a, b) => (b.promedio * b.abiertas) - (a.promedio * a.abiertas))[0];
            return { tipo: 'cuellos', filas, mayor_acumulacion: peor ? peor.etapa : null, total_abiertas: abiertas.length };
        }
        case 'ciclo_total': {
            const filas = await all(`SELECT t.creada_en, t.cerrada_en, COALESCE(tu.tipo, CASE WHEN o.es_garantia = 1 THEN 'garantia' ELSE 'normal' END) AS tipo
                                     FROM tablero_tarjetas t LEFT JOIN turnos tu ON tu.id = t.turno_id LEFT JOIN ordenes o ON o.ot = t.ot
                                     WHERE t.cerrada_motivo = 'Entregada' AND t.cerrada_en >= ? AND t.cerrada_en < ?`, [rg.desdeUtc, rg.hastaUtc]);
            const h = (f) => horas(ms(f.creada_en), ms(f.cerrada_en));
            const tipos = [...new Set(filas.map(f => f.tipo || 'normal'))].sort();
            return { tipo: 'ciclo', general: estadisticas(filas.map(h)), por_tipo: tipos.map(t => ({ tipo: t, ...estadisticas(filas.filter(f => (f.tipo || 'normal') === t).map(h)) })) };
        }
        case 'entregas_semana': {
            const semanas = new Map();
            const sem = (t) => { const k = lunesDe(diaLocal(t)); if (!semanas.has(k)) semanas.set(k, { semana: k, ingresos: 0, entregas: 0 }); return semanas.get(k); };
            for (const m of movs) {
                const t = ms(m.ts);
                if (t < rg.ini || t >= rg.fin) continue;
                if (m.etapa_de == null) sem(t).ingresos++;
                else if (m.etapa_a === 'cerrada' && m.subestado === 'Entregada') sem(t).entregas++;
            }
            return { tipo: 'serie', filas: [...semanas.values()].sort((a, b) => a.semana.localeCompare(b.semana)) };
        }
        case 'retrocesos': {
            const rank = (e) => ORDEN.indexOf(e);
            const cuenta = new Map();
            let total = 0;
            for (const m of movs) {
                const t = ms(m.ts);
                if (t < rg.ini || t >= rg.fin || m.etapa_de == null) continue;
                const a = rank(m.etapa_de), b = rank(m.etapa_a);
                if (a < 0 || b < 0 || b >= a) continue;
                if (m.etapa_de === 'diagnostico' && m.etapa_a === 'repuestos') continue;   // por diseño: tras el diagnóstico se piden repuestos
                const k = `${m.etapa_de}>${m.etapa_a}`;
                cuenta.set(k, (cuenta.get(k) || 0) + 1); total++;
            }
            return { tipo: 'retrocesos', total, filas: [...cuenta.entries()].map(([k, n]) => { const [de, a] = k.split('>'); return { de: ETAPAS_NOMBRE[de], a: ETAPAS_NOMBRE[a], veces: n }; }).sort((x, y) => y.veces - x.veces) };
        }
        case 'repuestos_confirmacion': {
            const cargados = await all(`SELECT creado_en, confirmado, confirmado_en FROM turno_repuestos WHERE quitado_en IS NULL AND creado_en >= ? AND creado_en < ?`, [rg.desdeUtc, rg.hastaUtc]);
            const conf = cargados.filter(c => c.confirmado && c.confirmado_en);
            const viejos = await get(`SELECT COUNT(*) AS n FROM turno_repuestos WHERE quitado_en IS NULL AND confirmado = 0 AND creado_en < datetime('now', '-24 hours')`);
            return { tipo: 'repuestos', cargados: cargados.length, confirmados: conf.length, sin_confirmar_mas_24h: viejos.n,
                ...estadisticas(conf.map(c => horas(ms(c.creado_en), ms(c.confirmado_en)))) };
        }
        case 'acciones_usuarios': {
            let auto = 0, manual = 0; const por = new Map();
            for (const m of movs) {
                const t = ms(m.ts);
                if (t < rg.ini || t >= rg.fin) continue;
                if (m.origen === 'manual') { manual++; por.set(m.usuario, (por.get(m.usuario) || 0) + 1); } else auto++;
            }
            return { tipo: 'acciones', automaticos: auto, manuales: manual, por_usuario: [...por.entries()].map(([usuario, n]) => ({ usuario, pasos: n })).sort((a, b) => b.pasos - a.pasos).slice(0, 10) };
        }
        default: return null;
    }
}

const claveUsuario = (u) => String((u && (u.id || u.email)) || 'sistema');

async function preferencias(usuario) {
    const filas = await all(`SELECT indicador, activo FROM tablero_indicadores_pref WHERE usuario = ?`, [claveUsuario(usuario)]);
    const m = new Map(filas.map(f => [f.indicador, !!f.activo]));
    return CATALOGO.map(c => ({ ...c, activo: m.has(c.id) ? m.get(c.id) : true }));
}

async function guardarPreferencias(usuario, activos = {}) {
    const u = claveUsuario(usuario);
    for (const [id, v] of Object.entries(activos || {})) {
        if (!IDS.includes(id)) continue;
        await run(`INSERT INTO tablero_indicadores_pref (usuario, indicador, activo, actualizado_en) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                   ON CONFLICT(usuario, indicador) DO UPDATE SET activo = excluded.activo, actualizado_en = CURRENT_TIMESTAMP`, [u, id, v ? 1 : 0]);
    }
    return preferencias(usuario);
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
async function indicadores(usuario, { desde, hasta } = {}) {
    const hoy = diaLocal(Date.now());
    const fin = FECHA.test(String(hasta || '')) ? hasta : hoy;
    const ini = FECHA.test(String(desde || '')) ? desde : diaLocal(Date.parse(`${fin}T12:00:00Z`) - 29 * 86400000 + 3 * 3600000);
    if (ini > fin) { const e = new Error('La fecha "desde" no puede ser posterior a "hasta".'); e.status = 400; throw e; }
    const rg = rango(ini, fin);
    const catalogo = await preferencias(usuario);
    const activos = catalogo.filter(c => c.activo);
    const out = {};
    if (activos.length) {
        // Se traen los pasos de las tarjetas que se movieron en el período; los tramos necesitan también los pasos siguientes.
        const movs = await all(`SELECT id, tarjeta_id, ts, etapa_de, etapa_a, subestado, origen, usuario FROM tablero_movimientos
                                WHERE tarjeta_id IN (SELECT tarjeta_id FROM tablero_movimientos WHERE ts >= ? AND ts < ?) ORDER BY tarjeta_id, id`, [rg.desdeUtc, rg.hastaUtc]);
        const porTarjeta = new Map();
        for (const m of movs) { if (!porTarjeta.has(m.tarjeta_id)) porTarjeta.set(m.tarjeta_id, []); porTarjeta.get(m.tarjeta_id).push(m); }
        const trs = [];
        for (const lista of porTarjeta.values()) trs.push(...tramos(lista));
        const ctx = { rg, trs, movs, ahora: Date.now() };
        for (const c of activos) out[c.id] = await calcular(c.id, ctx);
    }
    return { desde: ini, hasta: fin, catalogo, indicadores: out };
}

module.exports = { CATALOGO, indicadores, preferencias, guardarPreferencias, estadisticas, tramos, tiempoPorEtapa, rango };
