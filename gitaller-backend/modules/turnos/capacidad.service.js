'use strict';
// ─── CAPACIDAD DEL TALLER: QUIÉN TIENE LUGAR, QUÉ DÍA ───────────────────────────
// Simula el taller día por día para responder "¿cuántas horas libres hay y de quién?":
//
//   · Capacidad: cada mecánico y el jefe de taller aportan N horas productivas por día
//     (configuración `horas_productivas_dia`, 8 por defecto), recortadas a la jornada del día,
//     en 0 los domingos, feriados y sábados sin atención, y restando sus ausencias.
//   · Trabajo ya en el taller: las tareas pendientes de las OT abiertas (horas estimadas menos
//     las ya trabajadas) se reparten entre los mecánicos asignados, en orden de antigüedad,
//     y consumen su capacidad día a día. Eso da la fecha tentativa de finalización de cada OT.
//   · Turnos: las horas estimadas de los turnos sin OT consumen capacidad a partir de su fecha,
//     de quien tengan asignado o, si no tienen a nadie, de quien tenga lugar.
//   · Lo que no cabe en un día pasa al siguiente (nadie trabaja más horas que su capacidad).
//
// Simplificaciones que conviene conocer (el resultado es una guía de planificación):
//   · Una tarea hecha por un equipo reparte sus horas pendientes en partes iguales.
//   · La capacidad de hoy se prorratea según lo que queda de la jornada.
//   · Los turnos de garantía y retrabajo consumen capacidad igual que los demás; se informan
//     aparte porque pueden darse como sobreturno.

const { all, get } = require('../../config/database');
const { EN_ESPERA_EXTERNA } = require('../../services/ot-esperas.service');

const fail = (status, message) => Object.assign(new Error(message), { status });
const fechaValida = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
const pad = (n) => String(n).padStart(2, '0');
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const EPS = 1e-9;
const MAX_DIAS = 62;
const HORIZONTE_EXTRA = 120;   // días que se simulan como máximo hacia adelante para buscar fechas de fin

const aIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sumarDias = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return aIso(d); };
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);

async function simular({ desde, hasta, excluirTurno = null } = {}) {
    const hoy = (await get(`SELECT date('now','localtime') AS d`)).d;
    const ahora = (await get(`SELECT strftime('%H','now','localtime') * 1.0 + strftime('%M','now','localtime') / 60.0 AS h`)).h;
    const d1 = fechaValida(desde) ? desde : hoy;
    const d2 = fechaValida(hasta) ? hasta : sumarDias(d1, 6);
    if (d2 < d1) throw fail(400, 'La fecha "desde" no puede ser posterior a "hasta".');
    if (diasEntre(d1, d2) > MAX_DIAS) throw fail(400, `El rango máximo es de ${MAX_DIAS} días.`);

    const cfg = (await get(`SELECT * FROM configuracion WHERE id = 1`)) || {};
    const horasProductivas = Number(cfg.horas_productivas_dia) > 0 ? Number(cfg.horas_productivas_dia) : 8;
    const personas = await all(`SELECT legajo, nombre, rol FROM legajos WHERE rol IN ('mecanico','jefe') ORDER BY CASE rol WHEN 'mecanico' THEN 0 ELSE 1 END, nombre`);
    const feriados = new Set((await all(`SELECT fecha FROM feriados`)).map(f => f.fecha));
    const ausencias = await all(`SELECT legajo, fecha, motivo, horas_descontadas FROM excepciones_mecanicos WHERE fecha BETWEEN ? AND ?`, [hoy < d1 ? hoy : d1, d2 > hoy ? d2 : hoy]);

    const jornadaDelDia = (iso) => {
        if (feriados.has(iso)) return { horas: 0, inicio: 0, fin: 0 };
        const dow = new Date(`${iso}T12:00:00`).getDay();
        if (dow === 0) return { horas: 0, inicio: 0, fin: 0 };
        if (dow === 6) {
            if (!cfg.trabaja_sabados) return { horas: 0, inicio: 0, fin: 0 };
            const i = cfg.sabado_hora_apertura ?? 8, f = cfg.sabado_hora_cierre ?? 13;
            return { horas: Math.max(0, f - i), inicio: i, fin: f };
        }
        const i = cfg.hora_apertura ?? 8, f = cfg.hora_cierre ?? 18;
        const almuerzo = cfg.trabaja_corrido ? 0 : Math.max(0, (cfg.hora_almuerzo_fin ?? 14) - (cfg.hora_almuerzo_inicio ?? 13));
        return { horas: Math.max(0, f - i - almuerzo), inicio: i, fin: f };
    };
    const capacidadPersona = (iso, legajo) => {
        const j = jornadaDelDia(iso);
        let cap = Math.min(horasProductivas, j.horas);
        const aus = ausencias.filter(a => a.legajo === legajo && a.fecha === iso).reduce((s, a) => s + (Number(a.horas_descontadas) || 0), 0);
        cap = Math.max(0, cap - Math.min(aus, cap));
        if (iso === hoy && j.horas > 0) {          // hoy: solo cuenta lo que queda de la jornada
            const restante = Math.min(1, Math.max(0, (j.fin - ahora) / Math.max(1, j.fin - j.inicio)));
            cap = cap * restante;
        }
        return cap;
    };

    const esPersona = new Set(personas.map(p => p.legajo));
    const items = [];   // trabajo a repartir: { tipo, ref, legajo|null, rest, liberar, orden, prioritario }

    // ── Trabajo ya en el taller ──
    const ots = await all(
        `SELECT o.ot, o.fecha_apertura, COALESCE(o.tiempo_asignado_horas,0) AS asignadas, COALESCE(o.tiempo_empleado_horas,0) AS empleadas,
                (SELECT legajo_mecanico FROM asignaciones WHERE ot = o.ot ORDER BY id DESC LIMIT 1) AS ult_mecanico,
                (SELECT COUNT(*) FROM actividades WHERE ot = o.ot) AS n_actividades
         FROM ordenes o WHERE o.ot != '0000' AND COALESCE(o.anulada,0) = 0 AND o.estado_actual != 'Finalizada'
           AND NOT ${EN_ESPERA_EXTERNA}
         ORDER BY o.fecha_apertura ASC, o.ot`);
    const pendientes = await all(
        `SELECT a.id, a.ot, a.tiempo_estimado, COALESCE(a.tiempo_real,0) AS tiempo_real, a.legajo_mecanico
         FROM actividades a JOIN ordenes o ON o.ot = a.ot
         WHERE o.ot != '0000' AND COALESCE(o.anulada,0) = 0 AND o.estado_actual != 'Finalizada'
           AND NOT ${EN_ESPERA_EXTERNA}
           AND a.estado NOT IN ('Finalizada','Cerrada por Jefe')`);
    const equipos = await all(`SELECT actividad_id, legajo_mecanico FROM actividad_mecanicos`);
    const miembros = new Map();
    for (const e of equipos) { if (!miembros.has(e.actividad_id)) miembros.set(e.actividad_id, []); miembros.get(e.actividad_id).push(e.legajo_mecanico); }

    const ordenOt = new Map(ots.map((o, i) => [o.ot, i]));
    for (const a of pendientes) {
        const rest = Math.max(0, (Number(a.tiempo_estimado) || 0) - a.tiempo_real);
        if (rest <= EPS) continue;
        let equipo = (miembros.get(a.id) || (a.legajo_mecanico ? [a.legajo_mecanico] : [])).filter(l => esPersona.has(l));
        if (equipo.length === 0) equipo = [null];            // sin mecánico conocido: lo hace quien tenga lugar
        for (const l of equipo) items.push({ tipo: 'ot', ref: a.ot, legajo: l, rest: rest / equipo.length, liberar: hoy, orden: ordenOt.get(a.ot) ?? 0 });
    }
    // OT todavía sin tareas cargadas: se usan las horas asignadas a la OT (p. ej. las del turno).
    for (const o of ots) {
        if (o.n_actividades > 0) continue;
        const rest = Math.max(0, o.asignadas - o.empleadas);
        if (rest > EPS) items.push({ tipo: 'ot', ref: o.ot, legajo: esPersona.has(o.ult_mecanico) ? o.ult_mecanico : null, rest, liberar: hoy, orden: ordenOt.get(o.ot) ?? 0 });
    }

    // ── Turnos (sin OT, vigentes, de hoy en adelante) ──
    const turnos = await all(
        `SELECT id, date(fecha_hora,'localtime') AS dia, fecha_hora, tipo, estado, horas_estimadas, mecanico_legajo
         FROM turnos WHERE estado IN ('sin_confirmar','confirmado') AND ot IS NULL
           AND date(fecha_hora,'localtime') >= ? ${excluirTurno ? 'AND id != ?' : ''}
         ORDER BY fecha_hora, id`, excluirTurno ? [hoy, excluirTurno] : [hoy]);
    const base = ots.length + 1;
    turnos.forEach((t, i) => {
        const h = Number(t.horas_estimadas) || 0;
        if (h <= EPS) return;
        items.push({ tipo: 'turno', ref: t.id, legajo: esPersona.has(t.mecanico_legajo) ? t.mecanico_legajo : null, rest: h, liberar: t.dia, orden: base + i, prioritario: t.tipo !== 'normal' });
    });
    const eta = new Map();   // ot -> último día con trabajo

    // OT que esperan algo de afuera: no consumen capacidad, pero se informa cuánto trabajo vuelve y cuándo
    // (sirve para no llenar de turnos el día en que se espera el repuesto).
    const esperando = await all(
        `SELECT o.ot, o.patente, e.tipo AS tipo_espera, o.estado_actual, e.fecha_estimada,
                COALESCE((SELECT SUM(MAX(0, a.tiempo_estimado - COALESCE(a.tiempo_real,0))) FROM actividades a WHERE a.ot = o.ot AND a.estado NOT IN ('Finalizada','Cerrada por Jefe')), 0) AS horas_pendientes
         FROM ordenes o LEFT JOIN ot_esperas e ON e.ot = o.ot AND e.hasta IS NULL
         WHERE o.ot != '0000' AND COALESCE(o.anulada,0) = 0 AND o.estado_actual != 'Finalizada' AND ${EN_ESPERA_EXTERNA}
         ORDER BY (e.fecha_estimada IS NULL), e.fecha_estimada, o.ot`);
    const esperas = esperando.map(x => ({
        ot: x.ot, patente: x.patente,
        tipo: x.tipo_espera || (x.estado_actual === 'Espera de Repuestos' ? 'repuestos' : x.estado_actual === 'Trabajos de Terceros' ? 'terceros' : 'cliente'),
        fecha_estimada: x.fecha_estimada || null, vencida: !!x.fecha_estimada && x.fecha_estimada <= hoy, horas_pendientes: r1(x.horas_pendientes)
    }));

    // ── Simulación día por día ──
    const dias = [];
    const finSim = d2 > hoy ? d2 : hoy;
    const limite = sumarDias(hoy, HORIZONTE_EXTRA + MAX_DIAS);
    let cursor = hoy;
    const turnosPorDia = new Map();
    for (const t of turnos) turnosPorDia.set(t.dia, (turnosPorDia.get(t.dia) || 0) + 1);

    while (cursor <= limite) {
        const rec = { iso: cursor, cap: {}, ot: {}, turnos: {}, otPP: {}, ots: new Map(), prioritarias: 0 };
        const libre = {};
        for (const p of personas) { rec.cap[p.legajo] = capacidadPersona(cursor, p.legajo); libre[p.legajo] = rec.cap[p.legajo]; rec.ot[p.legajo] = 0; rec.turnos[p.legajo] = 0; rec.otPP[p.legajo] = new Map(); }

        const consumir = (it, legajo) => {
            const uso = Math.min(libre[legajo], it.rest);
            if (uso <= EPS) return 0;
            libre[legajo] -= uso; it.rest -= uso;
            if (it.tipo === 'ot') {
                rec.ot[legajo] += uso; rec.ots.set(it.ref, (rec.ots.get(it.ref) || 0) + uso);
                rec.otPP[legajo].set(it.ref, (rec.otPP[legajo].get(it.ref) || 0) + uso); eta.set(it.ref, cursor);
            } else { rec.turnos[legajo] += uso; if (it.prioritario) rec.prioritarias += uso; }
            return uso;
        };
        const disponibles = items.filter(i => i.rest > EPS && i.liberar <= cursor).sort((a, b) => a.orden - b.orden);
        // 1) lo asignado a una persona consume su propia capacidad
        for (const it of disponibles) if (it.legajo) consumir(it, it.legajo);
        // 2) lo que no tiene dueño lo hace quien más lugar tenga
        for (const it of disponibles) {
            if (it.legajo) continue;
            while (it.rest > EPS) {
                const mejor = personas.map(p => p.legajo).sort((x, y) => libre[y] - libre[x])[0];
                if (!mejor || libre[mejor] <= EPS) break;
                consumir(it, mejor);
            }
        }
        dias.push(rec);
        cursor = sumarDias(cursor, 1);
        // Se sigue más allá del rango pedido solo mientras quede trabajo de OT sin ubicar (para dar su fecha de fin).
        if (cursor > finSim && !items.some(i => i.tipo === 'ot' && i.rest > EPS)) break;
    }

    // ── Salida ──
    const porIso = new Map(dias.map(d => [d.iso, d]));
    const turnosEnRango = await all(
        `SELECT date(fecha_hora,'localtime') AS dia, tipo, horas_estimadas FROM turnos
         WHERE date(fecha_hora,'localtime') BETWEEN ? AND ? AND estado IN ('sin_confirmar','confirmado','ot_creada')`, [d1, d2]);
    const salida = [];
    for (let iso = d1; iso <= d2; iso = sumarDias(iso, 1)) {
        const rec = porIso.get(iso);
        const j = jornadaDelDia(iso);
        const pasado = iso < hoy;
        const turnosDelDia = turnosEnRango.filter(t => t.dia === iso);
        const porPersona = personas.map(p => {
            const cap = pasado ? Math.min(horasProductivas, j.horas) : (rec ? rec.cap[p.legajo] : 0);
            const ot = rec && !pasado ? rec.ot[p.legajo] : 0;
            const tu = rec && !pasado ? rec.turnos[p.legajo] : 0;
            const trabajo = rec && !pasado
                ? [...rec.otPP[p.legajo].entries()].sort((a, b) => b[1] - a[1]).map(([o, h]) => ({ ot: o, horas: r1(h) })).filter(x => x.horas > 0) : [];
            // Ausencia cargada para ese día (vacaciones, licencia, enfermedad…): se muestra en la semana.
            const aus = j.horas > 0 ? ausencias.find(a => a.legajo === p.legajo && a.fecha === iso && Number(a.horas_descontadas) > 0) : null;
            return { legajo: p.legajo, nombre: p.nombre, rol: p.rol, ausencia: aus ? (aus.motivo || 'Ausente') : null, capacidad: r1(cap), ot: r1(ot), turnos: r1(tu), libres: r1(cap - ot - tu), ocupado_con: trabajo.slice(0, 3), trabajo };
        });
        const sum = (k) => porPersona.reduce((s, x) => s + x[k], 0);
        const horasTurnos = pasado ? turnosDelDia.reduce((s, t) => s + (Number(t.horas_estimadas) || 0), 0) : sum('turnos');
        const otsDia = rec && !pasado ? [...rec.ots.entries()].map(([ot, horas]) => ({ ot, horas: r1(horas) })).filter(x => x.horas > 0).sort((a, b) => b.horas - a.horas) : [];
        salida.push({
            fecha: iso, abierto: j.horas > 0, pasado,
            horas_disponibles: r1(sum('capacidad')),          // capacidad del día (personas × horas productivas)
            horas_ot: r1(sum('ot')),                          // ocupadas por trabajo que ya está en el taller
            horas_turnos: r1(horasTurnos),                    // ocupadas por turnos
            horas_comprometidas: r1(sum('ot') + horasTurnos), // total ocupado
            horas_prioritarias: r1(rec && !pasado ? rec.prioritarias : turnosDelDia.filter(t => t.tipo !== 'normal').reduce((s, t) => s + (Number(t.horas_estimadas) || 0), 0)),
            horas_libres: r1(sum('capacidad') - sum('ot') - horasTurnos),
            turnos: turnosDelDia.length || turnosPorDia.get(iso) || 0,
            por_persona: porPersona,
            ausentes: porPersona.filter(x => x.ausencia).map(x => ({ legajo: x.legajo, nombre: x.nombre, motivo: x.ausencia })),
            ots: otsDia,
            vuelven: esperas.filter(e => e.fecha_estimada === iso && e.horas_pendientes > 0).map(e => ({ ot: e.ot, tipo: e.tipo, horas: e.horas_pendientes }))
        });
    }
    const pendientesPorOt = new Map();
    for (const it of items) if (it.tipo === 'ot') pendientesPorOt.set(it.ref, (pendientesPorOt.get(it.ref) || 0) + it.rest);
    const ots_eta = [...eta.entries()].map(([ot, fecha]) => ({ ot, fecha_estimada: fecha, horas_sin_ubicar: r1(pendientesPorOt.get(ot) || 0) }));

    return { mecanicos: personas.length, horas_productivas: horasProductivas, personas, dias: salida, ots_eta, esperas };
}

// ¿Quién tiene lugar ese día y cuándo es el primer día con hueco para N horas?
async function disponibilidad({ fecha, horas, mecanico, excluirTurno } = {}) {
    const hoy = (await get(`SELECT date('now','localtime') AS d`)).d;
    const f = fechaValida(fecha) ? fecha : hoy;
    const necesarias = Math.max(0, Number(horas) || 0);
    const sim = await simular({ desde: f, hasta: sumarDias(f, 30), excluirTurno: Number(excluirTurno) || null });
    const dia = sim.dias[0];
    // Un trabajo largo no entra en un día: alcanza con que haya lugar para empezar (hasta una jornada).
    const requeridas = Math.min(necesarias || 0.5, sim.horas_productivas);
    const hueco = (d, legajo) => d.por_persona.some(p => (!legajo || p.legajo === legajo) && p.libres + EPS >= requeridas);
    const primero = (legajo) => {
        const d = sim.dias.find(x => x.abierto && hueco(x, legajo));
        if (!d) return null;
        const p = d.por_persona.find(x => (!legajo || x.legajo === legajo) && x.libres + EPS >= requeridas);
        return { fecha: d.fecha, legajo: p.legajo, nombre: p.nombre, libres: p.libres };
    };
    return {
        fecha: f, abierto: dia.abierto, horas: necesarias, horas_productivas: sim.horas_productivas,
        horas_libres: dia.horas_libres, horas_disponibles: dia.horas_disponibles,
        personas: dia.por_persona,
        ots_del_dia: dia.ots,
        primer_dia_con_lugar: primero(null),
        primer_dia_del_mecanico: mecanico ? primero(mecanico) : null
    };
}

module.exports = { simular, disponibilidad };
