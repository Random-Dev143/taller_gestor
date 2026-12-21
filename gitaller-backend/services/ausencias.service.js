'use strict';
// ─── AUSENCIAS PROGRAMADAS (vacaciones, licencias, francos) ─────────────────────────────────────────────────────
// Un período se guarda como una excepción por cada día de trabajo (tabla `excepciones_mecanicos`), la misma que ya usan
// la capacidad de los turnos y la exigencia del rendimiento: así el mecánico deja de sumar horas disponibles y no se le
// exigen horas esos días, sin tocar nada más. Cada excepción lleva el día completo descontado (10 h = 100 % de la exigencia).
const { run, all, get, withTransaction } = require('../config/database');

const MOTIVOS = ['Vacaciones', 'Licencia', 'Enfermedad', 'Franco', 'Permiso'];
const MAX_DIAS = 120;
const HORAS_DIA_COMPLETO = 10;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sumar = (f, n) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return iso(d); };
const falla = (status, message) => Object.assign(new Error(message), { status });

async function diasDeTrabajo(desde, hasta) {
    const cfg = (await get(`SELECT trabaja_sabados FROM configuracion WHERE id = 1`).catch(() => null)) || {};
    const feriados = new Set((await all(`SELECT fecha FROM feriados`)).map((f) => f.fecha));
    const out = [];
    for (let f = desde; f <= hasta; f = sumar(f, 1)) {
        const dow = new Date(`${f}T12:00:00`).getDay();
        if (dow === 0 || (dow === 6 && !cfg.trabaja_sabados) || feriados.has(f)) continue;
        out.push(f);
    }
    return out;
}

async function personal(legajo) {
    const p = await get(`SELECT legajo, nombre, rol FROM legajos WHERE legajo = ?`, [legajo]);
    if (!p) throw falla(404, 'El legajo no existe.');
    if (!['mecanico', 'jefe'].includes(p.rol)) throw falla(400, 'Las ausencias se cargan para mecánicos y jefes de taller.');
    return p;
}

// Carga un período. Los días que ya tienen una excepción se respetan (no se duplican ni se pisan).
async function cargar(legajo, { desde, hasta, motivo } = {}) {
    const p = await personal(legajo);
    if (!FECHA.test(String(desde || '')) || !FECHA.test(String(hasta || ''))) throw falla(400, 'Indicá desde y hasta (AAAA-MM-DD).');
    if (hasta < desde) throw falla(400, 'La fecha "desde" no puede ser posterior a "hasta".');
    const dias = await diasDeTrabajo(desde, hasta);
    if (dias.length > MAX_DIAS) throw falla(400, `Como máximo ${MAX_DIAS} días de trabajo por carga.`);
    if (!dias.length) throw falla(400, 'Ese período no tiene días de trabajo (solo domingos, feriados o sábados sin atención).');
    const m = MOTIVOS.includes(motivo) ? motivo : null;
    if (!m) throw falla(400, `Elegí un motivo: ${MOTIVOS.join(', ')}.`);
    const ya = new Set((await all(`SELECT DATE(fecha) AS f FROM excepciones_mecanicos WHERE legajo = ? AND DATE(fecha) BETWEEN ? AND ?`, [legajo, desde, hasta])).map((x) => x.f));
    const nuevos = dias.filter((d) => !ya.has(d));
    await withTransaction(async () => {
        for (const d of nuevos) await run(`INSERT INTO excepciones_mecanicos (legajo, fecha, motivo, horas_descontadas) VALUES (?, ?, ?, ?)`, [legajo, d, m, HORAS_DIA_COMPLETO]);
    });
    return { status: 'Ausencia cargada', legajo, nombre: p.nombre, motivo: m, desde, hasta, dias_cargados: nuevos.length, dias_que_ya_tenian_excepcion: dias.length - nuevos.length };
}

// Períodos ausentes (vigentes y futuros por defecto). Días de trabajo seguidos del mismo motivo se agrupan, pasando por fines de semana y feriados.
async function listar({ legajo = null, desde = null } = {}) {
    const hoy = (await get(`SELECT date('now','localtime') AS d`)).d;
    const filas = await all(`SELECT e.id, e.legajo, l.nombre, l.rol, DATE(e.fecha) AS fecha, e.motivo FROM excepciones_mecanicos e JOIN legajos l ON l.legajo = e.legajo
                             WHERE DATE(e.fecha) >= ? AND e.motivo IN (${MOTIVOS.map(() => '?').join(',')}) ${legajo ? 'AND e.legajo = ?' : ''}
                             ORDER BY e.legajo, e.motivo, e.fecha`, [FECHA.test(String(desde || '')) ? desde : hoy, ...MOTIVOS, ...(legajo ? [legajo] : [])]);
    const periodos = [];
    for (const f of filas) {
        const ult = periodos[periodos.length - 1];
        if (ult && ult.legajo === f.legajo && ult.motivo === f.motivo && f.fecha <= sumar(ult.hasta, 4)) { ult.hasta = f.fecha; ult.dias++; }
        else periodos.push({ legajo: f.legajo, nombre: f.nombre, rol: f.rol, motivo: f.motivo, desde: f.fecha, hasta: f.fecha, dias: 1 });
    }
    return periodos.map((p) => ({ ...p, vigente: p.desde <= hoy && p.hasta >= hoy })).sort((a, b) => a.desde.localeCompare(b.desde) || a.nombre.localeCompare(b.nombre));
}

// Quita las excepciones de ausencia programada de ese legajo dentro del período (no toca las justificaciones de otro tipo, como "Falta injustificada").
async function cancelar(legajo, { desde, hasta } = {}) {
    await personal(legajo);
    if (!FECHA.test(String(desde || '')) || !FECHA.test(String(hasta || '')) || hasta < desde) throw falla(400, 'Indicá el período a cancelar (desde y hasta).');
    const r = await run(`DELETE FROM excepciones_mecanicos WHERE legajo = ? AND DATE(fecha) BETWEEN ? AND ? AND motivo IN (${MOTIVOS.map(() => '?').join(',')})`, [legajo, desde, hasta, ...MOTIVOS]);
    return { status: 'Ausencia cancelada', dias_quitados: r && r.changes != null ? r.changes : undefined };
}

module.exports = { cargar, listar, cancelar, MOTIVOS };
