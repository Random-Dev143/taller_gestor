'use strict';
// ─── ESPERAS DE OT CON FECHA ESTIMADA ───────────────────────────────────────────
// Una OT en "Espera de Repuestos", "Trabajos de Terceros" o "Espera de confirmación del cliente"
// no ocupa a los mecánicos (quedan libres para otras tareas): no cuenta en la capacidad
// ni en los tiempos asignados mientras la espera esté vigente.
// Al llegar la fecha estimada la espera queda "vencida": se avisa en la OT y en la pantalla
// del mecánico, pero SIGUE sin contar hasta que alguien acepta que la situación cambió.
// Tabla: ot_esperas (migración 026). La espera de cliente se apoya en el estado 'En Espera'.

const { run, all, get, withTransaction } = require('../db/connection');
const { cambiarEstado } = require('./ordenes-estado.service');

const ESTADO_DE_TIPO = { repuestos: 'Espera de Repuestos', terceros: 'Trabajos de Terceros', cliente: 'En Espera' };
const TIPO_DE_ESTADO = { 'Espera de Repuestos': 'repuestos', 'Trabajos de Terceros': 'terceros' };
const ETIQUETA = { repuestos: 'Espera de repuestos', terceros: 'Trabajo de terceros', cliente: 'Espera de confirmación del cliente' };
const AVISO = { repuestos: 'Llegó el repuesto', terceros: 'Volvió el trabajo de terceros', cliente: 'Se cumplió el plazo de confirmación del cliente' };

const fail = (status, message) => Object.assign(new Error(message), { status });
const fechaValida = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
const hoyLocal = async () => (await get(`SELECT date('now','localtime') AS d`)).d;

// Fragmento SQL (alias `o` de ordenes): OT que NO ocupa mecánicos porque espera algo de afuera.
const EN_ESPERA_EXTERNA = `(o.estado_actual IN ('Espera de Repuestos','Trabajos de Terceros')
    OR EXISTS (SELECT 1 FROM ot_esperas _e WHERE _e.ot = o.ot AND _e.hasta IS NULL))`;

const SELECT_ESPERA = `SELECT e.id, e.ot, e.tipo, e.fecha_estimada, e.nota, e.desde, e.creado_por,
        (e.fecha_estimada IS NOT NULL AND e.fecha_estimada <= date('now','localtime')) AS vencida,
        CASE WHEN e.fecha_estimada IS NULL THEN NULL
             ELSE CAST(julianday(e.fecha_estimada) - julianday(date('now','localtime')) AS INTEGER) END AS dias_restantes`;

function decorar(e) {
    if (!e) return null;
    return { ...e, vencida: !!e.vencida, etiqueta: ETIQUETA[e.tipo], aviso: e.vencida ? AVISO[e.tipo] : null };
}

async function cerrarVigente(ot, motivo, quien, exceptoTipo) {
    await run(
        `UPDATE ot_esperas SET hasta = CURRENT_TIMESTAMP, cierre_motivo = ?, cerrado_por = ? WHERE ot = ? AND hasta IS NULL ${exceptoTipo ? 'AND tipo != ?' : ''}`,
        exceptoTipo ? [motivo, quien || '', ot, exceptoTipo] : [motivo, quien || '', ot]
    );
}


async function vigente(ot) {
    return decorar(await get(`${SELECT_ESPERA} FROM ot_esperas e WHERE e.ot = ? AND e.hasta IS NULL`, [ot]));
}

async function historial(ot) {
    return all(`SELECT id, ot, tipo, fecha_estimada, nota, desde, creado_por, hasta, cierre_motivo, cerrado_por FROM ot_esperas WHERE ot = ? ORDER BY id DESC`, [ot]);
}

async function validarOT(ot) {
    const o = await get(`SELECT ot, estado_actual, COALESCE(anulada,0) AS anulada FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw fail(404, 'OT no encontrada');
    if (o.anulada) throw fail(409, 'La OT está anulada.');
    if (o.estado_actual === 'Finalizada') throw fail(409, 'La OT ya está finalizada.');
    return o;
}

// Pone la OT en espera (o corrige la espera vigente). La fecha es opcional pero recomendable.
async function iniciar(ot, datos = {}, quien = '', { yaEnTransaccion = false } = {}) {
    const { tipo, fecha_estimada, nota } = datos;
    if (!ESTADO_DE_TIPO[tipo]) throw fail(400, 'Tipo de espera inválido (repuestos, terceros o cliente).');
    const fecha = fecha_estimada ? String(fecha_estimada).slice(0, 10) : null;
    if (fecha && !fechaValida(fecha)) throw fail(400, 'La fecha estimada no es válida (AAAA-MM-DD).');
    const o = await validarOT(ot);
    const trabajo = async () => {
        const estado = ESTADO_DE_TIPO[tipo];
        if (o.estado_actual !== estado) await cambiarEstado(ot, estado);   // cierra una espera de otro tipo
        await cerrarVigente(ot, 'cambio_estado', quien, tipo);
        const v = await get(`SELECT id FROM ot_esperas WHERE ot = ? AND hasta IS NULL`, [ot]);
        if (v) await run(`UPDATE ot_esperas SET fecha_estimada = ?, nota = ? WHERE id = ?`, [fecha, String(nota || '').trim(), v.id]);
        else await run(`INSERT INTO ot_esperas (ot, tipo, fecha_estimada, nota, creado_por) VALUES (?, ?, ?, ?, ?)`, [ot, tipo, fecha, String(nota || '').trim(), quien]);
    };
    if (yaEnTransaccion) await trabajo(); else await withTransaction(trabajo);
    return vigente(ot);
}

// La OT ya estaba en un estado de espera (p. ej. el mecánico pausó con motivo) y solo falta la fecha.
async function registrarFechaSiEsperaExterna(ot, fecha_estimada, nota, quien, opciones) {
    const o = await get(`SELECT estado_actual FROM ordenes WHERE ot = ?`, [ot]);
    const tipo = o && TIPO_DE_ESTADO[o.estado_actual];
    if (tipo) return iniciar(ot, { tipo, fecha_estimada, nota }, quien, opciones);
    return null;
}

// Cambia la fecha (o la nota) de la espera vigente; sirve para "reprogramar" cuando el aviso venció.
async function reprogramar(ot, { fecha_estimada, nota } = {}, quien = '') {
    const v = await get(`SELECT id, tipo, nota FROM ot_esperas WHERE ot = ? AND hasta IS NULL`, [ot]);
    if (!v) throw fail(404, 'La OT no tiene una espera vigente.');
    const fecha = fecha_estimada ? String(fecha_estimada).slice(0, 10) : null;
    if (!fechaValida(fecha || '')) throw fail(400, 'Indicá la nueva fecha estimada (AAAA-MM-DD).');
    await run(`UPDATE ot_esperas SET fecha_estimada = ?, nota = ? WHERE id = ?`, [fecha, nota === undefined ? v.nota : String(nota || '').trim(), v.id]);
    return vigente(ot);
}

// "La situación cambió": cierra la espera y la OT vuelve a contar en la capacidad.
async function aceptar(ot, quien = '') {
    const v = await get(`SELECT id, tipo FROM ot_esperas WHERE ot = ? AND hasta IS NULL`, [ot]);
    if (!v) throw fail(404, 'La OT no tiene una espera vigente.');
    await withTransaction(async () => {
        await run(`UPDATE ot_esperas SET hasta = CURRENT_TIMESTAMP, cierre_motivo = 'aceptada', cerrado_por = ? WHERE id = ?`, [quien, v.id]);
        // Los estados de repuestos/terceros no tienen sentido sin la espera: la OT queda "En Espera" de trabajo.
        const o = await get(`SELECT estado_actual FROM ordenes WHERE ot = ?`, [ot]);
        if (o && TIPO_DE_ESTADO[o.estado_actual]) await cambiarEstado(ot, 'En Espera');
    });
    return { status: 'Espera cerrada' };
}

// Esperas vigentes de todo el taller (para el tablero, Inicio y el cronograma).
async function listarVigentes({ soloVencidas = false, legajo = null } = {}) {
    const params = [];
    let extra = '';
    if (soloVencidas) extra += ` AND e.fecha_estimada IS NOT NULL AND e.fecha_estimada <= date('now','localtime')`;
    if (legajo) { extra += ` AND EXISTS (SELECT 1 FROM actividades a JOIN actividad_mecanicos am ON am.actividad_id = a.id WHERE a.ot = e.ot AND am.legajo_mecanico = ?)`; params.push(legajo); }
    const filas = await all(
        `${SELECT_ESPERA}, o.patente, u.unidad
         FROM ot_esperas e JOIN ordenes o ON o.ot = e.ot JOIN unidades u ON u.patente = o.patente
         WHERE e.hasta IS NULL AND COALESCE(o.anulada,0) = 0 AND o.estado_actual != 'Finalizada' ${extra}
         ORDER BY (e.fecha_estimada IS NULL), e.fecha_estimada, e.ot`, params);
    return filas.map(decorar);
}

module.exports = { iniciar, registrarFechaSiEsperaExterna, reprogramar, aceptar, vigente, historial, listarVigentes, EN_ESPERA_EXTERNA, ESTADO_DE_TIPO, ETIQUETA };
