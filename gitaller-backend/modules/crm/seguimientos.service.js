'use strict';
// ─── SEGUIMIENTOS: UN SOLO MOTOR DE LLAMADAS ─────────────────────────────────────
// Un seguimiento es "una persona a la que hay que llamar un día" por un motivo:
//   servicio   → a la unidad le toca el próximo servicio (llamada N días antes)
//   pdi        → unidad vendida cuyo primer servicio / PDI vence por tiempo
//   presupuesto→ presupuesto pendiente sin turno ni OT (a las 48 h por defecto)
//   encuesta   → encuesta de satisfacción al día siguiente de controlado el servicio
//   inactivo   → cliente que dejó de venir (ver clientes-inactivos.service)
//   turno      → llamar a confirmar un turno sin confirmar: aparece 48 h hábiles antes y vence 24 h hábiles antes
// La generación es idempotente (clave única) y perezosa: se sincroniza al listar, como mucho una vez por minuto.
const { run, all, get, withTransaction } = require('../../config/database');
const configModulos = require('../../services/config-modulos');
const proximo = require('./proximo-servicio.service');
const cambios = require('../../services/cambios');
const f = require('./fechas');

const TIPOS = ['servicio', 'pdi', 'presupuesto', 'encuesta', 'inactivo', 'turno'];
const HORIZONTE_DIAS = 30;      // se generan las llamadas que caen dentro de este horizonte
const VENCIDO_MAX_DIAS = 365;   // servicios vencidos hace más que esto ya son clientes perdidos (otro módulo)
const MAX_INTENTOS = 3;
const { proximoDiaHabil, contextoHabil, sumarHabiles } = require('./dias-habiles');
let ultimaSync = 0, enCurso = null, ultimaClave = null;
const RED_DE_SEGURIDAD_MS = 15 * 60 * 1000;   // por si algo no pasa por la base (se recalcula igual cada 15 min)
const MIN_ENTRE_CALCULOS_MS = 30 * 1000;      // en horas de mucho movimiento, como máximo un recálculo cada 30 s
let pasadaDiferida = null;
const generadoresExtra = [];    // otros módulos (clientes inactivos) se enganchan acá
const registrarGenerador = (fn) => generadoresExtra.push(fn);

const TURNO_ACTIVO = `t.estado IN ('sin_confirmar','confirmado','reprogramar') AND date(t.fecha_hora) >= ?`;
const OT_ABIERTA = `o.estado_actual != 'Finalizada' AND COALESCE(o.anulada,0) = 0 AND o.ot != '0000'`;

async function conTurnoOOt(patentes, hoy) {
    const activas = new Set();
    for (const r of await all(`SELECT DISTINCT t.patente FROM turnos t WHERE ${TURNO_ACTIVO}`, [hoy])) activas.add(r.patente);
    for (const r of await all(`SELECT DISTINCT o.patente FROM ordenes o WHERE ${OT_ABIERTA}`)) activas.add(r.patente);
    return activas;
}

async function sincronizarServicios(cfg, hoy) {
    const candidatos = await proximo.calcular();
    const claves = new Set(candidatos.map(c => c.clave));
    const horizonte = f.sumarDias(hoy, HORIZONTE_DIAS), piso = f.sumarDias(hoy, -VENCIDO_MAX_DIAS);
    for (const c of candidatos) {
        const llamar = f.sumarDias(c.vence, -cfg.crm_anticipo_dias);
        if (llamar > horizonte || c.vence < piso) continue;
        const datos = JSON.stringify({ vence: c.vence, motivo: c.motivo, ultimo: c.ultimo, base: c.base, km_dia: c.km_dia, hs_dia: c.hs_dia });
        await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, patente, fecha_objetivo, datos) VALUES (?, ?, ?, ?, ?, ?)`,
            [c.tipo, c.clave, c.cliente_id, c.patente, llamar, datos]);
    }
    // Los que ya no corresponden (se hizo el servicio, cambió la base) se cierran solos.
    const abiertos = await all(`SELECT id, clave FROM seguimientos WHERE tipo IN ('servicio','pdi') AND estado IN ('pendiente','agendado')`);
    for (const a of abiertos) {
        if (!claves.has(a.clave)) {
            await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = 'Servicio realizado', cerrado_en = CURRENT_TIMESTAMP, cerrado_por = 'sistema' WHERE id = ?`, [a.id]);
        }
    }
}

async function sincronizarPresupuestos(cfg, hoy) {
    const docs = await all(
        `SELECT d.id, d.subido_en, d.monto, d.ot, d.turno_id, COALESCE(o.patente, t.patente) AS patente
         FROM ot_documentos d LEFT JOIN ordenes o ON o.ot = d.ot LEFT JOIN turnos t ON t.id = d.turno_id
         WHERE d.tipo = 'presupuesto' AND d.estado_presupuesto = 'pendiente' AND d.borrado_en IS NULL`);
    const activas = await conTurnoOOt(null, hoy);
    for (const d of docs) {
        if (!d.patente || activas.has(d.patente)) continue;
        const u = await get(`SELECT cliente_id FROM unidades WHERE patente = ?`, [d.patente]);
        await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, patente, ot, turno_id, documento_id, fecha_objetivo, datos) VALUES ('presupuesto', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [`presupuesto:${d.id}`, u ? u.cliente_id : null, d.patente, d.ot, d.turno_id, d.id, f.utcALocal(d.subido_en, cfg.crm_presupuesto_horas), JSON.stringify({ monto: d.monto })]);
    }
    // Presupuestos numerados (módulo Presupuestos) enviados y sin respuesta: misma llamada a las N horas del envío.
    // Solo la última versión de cada número; si la unidad ya tiene turno u OT abierta no hace falta llamar.
    const nums = await all(
        `SELECT p.id, p.numero, p.version, p.cliente, p.telefono, p.patente, p.turno_id, p.monto_total, p.enviado_en
         FROM presupuestos p
         WHERE p.estado = 'enviado' AND p.enviado_en IS NOT NULL
           AND p.version = (SELECT MAX(x.version) FROM presupuestos x WHERE x.numero = p.numero)`);
    for (const n of nums) {
        if (n.patente && activas.has(n.patente)) continue;
        const u = n.patente ? await get(`SELECT cliente_id FROM unidades WHERE patente = ?`, [n.patente]) : null;
        const datos = JSON.stringify({ monto: n.monto_total, presupuesto_id: n.id, numero: n.numero, version: n.version, cliente: n.cliente, telefono: n.telefono });
        await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, patente, turno_id, fecha_objetivo, datos) VALUES ('presupuesto', ?, ?, ?, ?, ?, ?)`,
            [`presupuesto-n:${n.id}`, u ? u.cliente_id : null, n.patente || null, n.turno_id, f.utcALocal(n.enviado_en, cfg.crm_presupuesto_horas), datos]);
    }
    // Respondido o dado de baja → cerrar.
    await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = 'Presupuesto respondido', cerrado_en = CURRENT_TIMESTAMP, cerrado_por = 'sistema'
               WHERE tipo = 'presupuesto' AND documento_id IS NOT NULL AND estado IN ('pendiente','agendado')
                 AND NOT EXISTS (SELECT 1 FROM ot_documentos d WHERE d.id = seguimientos.documento_id AND d.estado_presupuesto = 'pendiente' AND d.borrado_en IS NULL)`);
}

async function cerrarPresupuestosNumerados() {
    await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = 'Presupuesto respondido', cerrado_en = CURRENT_TIMESTAMP, cerrado_por = 'sistema'
               WHERE tipo = 'presupuesto' AND documento_id IS NULL AND clave LIKE 'presupuesto-n:%' AND estado IN ('pendiente','agendado')
                 AND NOT EXISTS (SELECT 1 FROM presupuestos p WHERE p.id = json_extract(seguimientos.datos, '$.presupuesto_id') AND p.estado = 'enviado'
                                   AND p.version = (SELECT MAX(x.version) FROM presupuestos x WHERE x.numero = p.numero))`);
}

// ─── Confirmación de turnos ───
// Un turno «sin confirmar» entra en la agenda de llamadas 2 días hábiles antes (48 h) y la llamada debería hacerse como tarde 1 día hábil antes (24 h).
// Si el turno se otorgó tarde, la llamada nace el día en que se otorgó. La clave lleva el día del turno: si se reprograma, nace una llamada nueva.
const MAX_HABILES_ANTES = 2, MIN_HABILES_ANTES = 1;
async function sincronizarTurnos(hoy) {
    const ctx = await contextoHabil();
    const hasta = sumarHabiles(hoy, MAX_HABILES_ANTES, ctx);
    const turnos = await all(
        `SELECT t.id, t.fecha_hora, t.codigo, t.tipo, t.motivo, t.cliente, t.patente, t.unidad, t.telefono, t.contacto_nombre, t.creado_en,
                date(t.fecha_hora, 'localtime') AS dia, (SELECT u.cliente_id FROM unidades u WHERE u.patente = t.patente) AS cliente_id
         FROM turnos t WHERE t.estado = 'sin_confirmar' AND t.ot IS NULL AND date(t.fecha_hora, 'localtime') BETWEEN ? AND ?`, [hoy, hasta]);
    for (const t of turnos) {
        const inicio = sumarHabiles(t.dia, -MAX_HABILES_ANTES, ctx), creado = f.utcALocal(t.creado_en) || hoy;
        const datos = JSON.stringify({ cliente: t.cliente, fecha_hora: t.fecha_hora, dia: t.dia, codigo: t.codigo, tipo_turno: t.tipo, motivo: t.motivo, telefono: t.telefono, contacto: t.contacto_nombre,
            llamar_antes_del: sumarHabiles(t.dia, -MIN_HABILES_ANTES, ctx) });
        await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, patente, turno_id, fecha_objetivo, datos) VALUES ('turno', ?, ?, ?, ?, ?, ?)`,
            [`turno:${t.id}:${t.dia}`, t.cliente_id, t.patente, t.id, inicio > creado ? inicio : creado, datos]);
    }
    // Las llamadas que ya no hacen falta (se confirmó o canceló por otro lado, se generó la OT, se reprogramó, pasó el día) se cierran solas.
    const abiertos = await all(
        `SELECT s.id, s.clave, t.estado, t.ot, date(t.fecha_hora, 'localtime') AS dia
         FROM seguimientos s LEFT JOIN turnos t ON t.id = s.turno_id WHERE s.tipo = 'turno' AND s.estado IN ('pendiente','agendado')`);
    const TXT = { confirmado: 'Turno confirmado', cancelado: 'Turno cancelado', reprogramar: 'Pidió reprogramar', ot_creada: 'Llegó: OT generada', no_asistio: 'No asistió' };
    for (const a of abiertos) {
        // Sigue vigente solo si el turno continúa sin confirmar, sin OT, en el mismo día de la clave y todavía no pasó.
        const diaDeLaClave = a.clave.split(':')[2];
        if (a.estado === 'sin_confirmar' && !a.ot && a.dia === diaDeLaClave && a.dia >= hoy) continue;
        const motivo = !a.estado ? 'Turno eliminado' : a.ot ? TXT.ot_creada
            : a.estado === 'sin_confirmar' ? (a.dia === diaDeLaClave ? 'Pasó el día del turno' : 'Turno reprogramado') : (TXT[a.estado] || 'Turno resuelto');
        await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = ?, cerrado_en = CURRENT_TIMESTAMP, cerrado_por = 'sistema' WHERE id = ?`, [motivo, a.id]);
    }
}

// Si la unidad ya tiene turno u OT abierta, la llamada deja de hacer falta; si el turno se cae, vuelve a la lista.
async function reconciliarAgenda(hoy) {
    const activas = await conTurnoOOt(null, hoy);
    const filas = await all(`SELECT id, patente, estado, resultado FROM seguimientos WHERE tipo IN ('servicio','pdi','presupuesto') AND estado IN ('pendiente','agendado') AND patente IS NOT NULL`);
    for (const s of filas) {
        const tiene = activas.has(s.patente);
        if (s.estado === 'pendiente' && tiene) await run(`UPDATE seguimientos SET estado = 'agendado', resultado = 'Turno existente' WHERE id = ?`, [s.id]);
        else if (s.estado === 'agendado' && s.resultado === 'Turno existente' && !tiene) await run(`UPDATE seguimientos SET estado = 'pendiente', resultado = '' WHERE id = ?`, [s.id]);
    }
}

async function sincronizar({ forzar = false } = {}) {
    if (enCurso) return enCurso;
    // Solo se recalcula si cambió algo que influye (OT, tareas, unidades, turnos, configuración: contadores de la migración 042),
    // si cambió el día o si pasaron 15 minutos. Antes se recalculaba toda la flota cada minuto aunque no hubiera cambiado nada.
    const claveActual = await cambios.clave(['servicios', 'turnos'], f.hoy());
    const desde = Date.now() - ultimaSync, cambio = claveActual !== ultimaClave;
    if (!forzar && !(cambio && desde >= MIN_ENTRE_CALCULOS_MS) && desde < RED_DE_SEGURIDAD_MS) {
        // Cambió algo pero hace poco que se calculó: se deja programada una pasada para cuando se cumpla el mínimo.
        if (cambio && !pasadaDiferida) {
            pasadaDiferida = setTimeout(() => { pasadaDiferida = null; sincronizar().catch(() => {}); }, MIN_ENTRE_CALCULOS_MS - desde + 50);
            pasadaDiferida.unref();
        }
        return;
    }
    enCurso = (async () => {
        try {
            const cfg = await configModulos.leer(), hoy = f.hoy();
            await sincronizarServicios(cfg, hoy);
            await sincronizarPresupuestos(cfg, hoy);
            await cerrarPresupuestosNumerados();
            await sincronizarTurnos(hoy);
            for (const g of generadoresExtra) await g(cfg, hoy);
            await reconciliarAgenda(hoy);
            ultimaSync = Date.now();
            ultimaClave = claveActual;
        } finally { enCurso = null; }
    })();
    return enCurso;
}

const decorar = (s) => {
    let datos = {};
    try { datos = s.datos ? JSON.parse(s.datos) : {}; } catch (_) { /* dato viejo ilegible */ }
    return { ...s, datos, vencido: s.estado === 'pendiente' && s.fecha_objetivo < f.hoy() };
};

const SELECT_BASE = `
    SELECT s.*, COALESCE(c.nombre, json_extract(s.datos, '$.cliente')) AS cliente, COALESCE(NULLIF(u.telefono,''), (SELECT u2.telefono FROM unidades u2 WHERE u2.cliente_id = s.cliente_id AND u2.telefono != '' ORDER BY u2.id DESC LIMIT 1), NULLIF(c.telefono,''), NULLIF(json_extract(s.datos, '$.telefono'), ''), '') AS telefono, u.unidad,
           TRIM(COALESCE(u.contacto_nombre,'') || ' ' || COALESCE(u.contacto_apellido,'')) AS contacto
    FROM seguimientos s LEFT JOIN clientes c ON c.id = s.cliente_id LEFT JOIN unidades u ON u.patente = s.patente`;

async function obtener(id) {
    const s = await get(`${SELECT_BASE} WHERE s.id = ?`, [id]);
    if (!s) throw f.falla(404, 'El seguimiento no existe.');
    return decorar(s);
}

async function listar(q = {}) {
    await sincronizar({ forzar: q.forzar === '1' || q.forzar === true });
    const cond = [], p = [];
    if (q.tipo && TIPOS.includes(q.tipo)) { cond.push('s.tipo = ?'); p.push(q.tipo); }
    const estado = q.estado || 'pendiente';
    if (estado !== 'todos') { cond.push('s.estado = ?'); p.push(estado); }
    if (q.desde) { cond.push('s.fecha_objetivo >= ?'); p.push(q.desde); }
    if (q.hasta) { cond.push('s.fecha_objetivo <= ?'); p.push(q.hasta); }
    if (q.asignado) { cond.push('s.asignado_a = ?'); p.push(q.asignado); }
    if (q.patente) { cond.push('s.patente = ?'); p.push(q.patente); }
    if (q.cliente_id) { cond.push('s.cliente_id = ?'); p.push(Number(q.cliente_id)); }
    if (q.q) { const like = `%${String(q.q).trim()}%`; cond.push('(s.patente LIKE ? OR c.nombre LIKE ?)'); p.push(like, like); }
    const filas = await all(`${SELECT_BASE} ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY s.fecha_objetivo, s.id LIMIT 600`, p);
    return filas.map(decorar);
}

// Calendario de llamadas: lo vencido se junta en el primer día mostrado si el rango incluye hoy.
async function calendario({ desde, hasta, tipo, asignado } = {}) {
    const hoy = f.hoy();
    desde = desde || hoy; hasta = hasta || f.sumarDias(desde, 6);
    const items = await listar({ estado: 'pendiente', tipo, asignado, hasta });
    const dias = [];
    for (let d = desde; d <= hasta; d = f.sumarDias(d, 1)) dias.push({ fecha: d, items: [] });
    const porFecha = new Map(dias.map(d => [d.fecha, d]));
    const vencidos = [];
    for (const it of items) {
        if (it.fecha_objetivo < desde) { if (desde <= hoy && hoy <= hasta) vencidos.push(it); continue; }
        const dia = porFecha.get(it.fecha_objetivo);
        if (dia) dia.items.push(it);
    }
    return { desde, hasta, hoy, dias, vencidos };
}

async function resumen(opc = {}) {
    await sincronizar({ forzar: !!opc.forzar });
    const hoy = f.hoy(), semana = f.sumarDias(hoy, 7);
    const r = await get(
        `SELECT SUM(CASE WHEN fecha_objetivo < ? THEN 1 ELSE 0 END) AS vencidos,
                SUM(CASE WHEN fecha_objetivo = ? THEN 1 ELSE 0 END) AS hoy,
                SUM(CASE WHEN fecha_objetivo > ? AND fecha_objetivo <= ? THEN 1 ELSE 0 END) AS semana,
                COUNT(*) AS total
         FROM seguimientos WHERE estado = 'pendiente'`, [hoy, hoy, hoy, semana]);
    const porTipo = await all(`SELECT tipo, SUM(CASE WHEN fecha_objetivo <= ? THEN 1 ELSE 0 END) AS para_hoy, COUNT(*) AS total FROM seguimientos WHERE estado = 'pendiente' GROUP BY tipo`, [hoy]);
    return { vencidos: r.vencidos || 0, hoy: r.hoy || 0, semana: r.semana || 0, total: r.total || 0, por_tipo: porTipo };
}

const RESULTADOS = ['agendo', 'no_atiende', 'volver_a_llamar', 'rechazo', 'no_corresponde'];
// Resultados propios de la llamada de confirmación de un turno: además de cerrar la llamada, actualizan el turno (y queda en su legajo).
const RESULTADOS_TURNO = { confirmo: 'Turno confirmado', reprogramar: 'Pidió reprogramar', cancelo: 'Canceló el turno' };
const TXT_RESULTADO = { agendo: 'Turno agendado', no_atiende: 'No atiende', volver_a_llamar: 'Volver a llamar', rechazo: 'No quiere / lo hace en otro lado', no_corresponde: 'No corresponde' };

async function registrarContacto(id, { resultado, nota, fecha_nueva } = {}, usuario = '') {
    const s = await get(`SELECT * FROM seguimientos WHERE id = ?`, [id]);
    if (!s) throw f.falla(404, 'El seguimiento no existe.');
    if (s.estado === 'cerrado') throw f.falla(409, 'El seguimiento ya está cerrado.');
    const delTurno = Object.prototype.hasOwnProperty.call(RESULTADOS_TURNO, resultado);
    if (!RESULTADOS.includes(resultado) && !(delTurno && s.tipo === 'turno')) throw f.falla(400, 'Resultado de la llamada inválido.');
    const detalle = f.texto(nota, 500);
    let estado = s.estado, fechaObjetivo = s.fecha_objetivo, intentos = s.intentos, cerrar = false, texto = TXT_RESULTADO[resultado];
    if (delTurno) {
        // Se actualiza el turno primero (usa su propia transacción); recién después se cierra la llamada.
        await require('../turnos/turnos.service').registrarLlamado(s.turno_id, { resultado, nota: detalle }, { nombre_completo: usuario });
        estado = 'cerrado'; cerrar = true; texto = RESULTADOS_TURNO[resultado];
    }
    else if (resultado === 'agendo') { estado = 'agendado'; }
    else if (resultado === 'rechazo') { estado = 'rechazado'; cerrar = true; }
    else if (resultado === 'no_corresponde') { estado = 'cerrado'; cerrar = true; }
    else if (resultado === 'volver_a_llamar') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha_nueva || ''))) throw f.falla(400, 'Indicá la fecha en la que hay que volver a llamar.');
        fechaObjetivo = fecha_nueva; estado = 'pendiente';
    } else { // no_atiende
        intentos += 1;
        if (intentos >= MAX_INTENTOS) {
            estado = 'cerrado'; cerrar = true;
            texto = (s.tipo === 'encuesta' || s.tipo === 'turno') ? `No atendió (${intentos} llamadas)` : `Sin respuesta tras ${intentos} intentos`;
        } else {
            // Encuestas: si no atiende, la próxima llamada es el siguiente día hábil (la 3.ª es la última). El resto de los seguimientos, al día siguiente.
            fechaObjetivo = (s.tipo === 'encuesta' || s.tipo === 'turno') ? await proximoDiaHabil(f.hoy()) : f.sumarDias(f.hoy(), 1); estado = 'pendiente';
        }
    }
    await withTransaction(async () => {
        await run(`INSERT INTO seguimiento_contactos (seguimiento_id, usuario, resultado, nota) VALUES (?, ?, ?, ?)`, [id, usuario, resultado, detalle]);
        await run(`UPDATE seguimientos SET estado = ?, resultado = ?, nota = ?, fecha_objetivo = ?, intentos = ?, asignado_a = COALESCE(NULLIF(asignado_a, ''), ?),
                   cerrado_en = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE cerrado_en END, cerrado_por = CASE WHEN ? THEN ? ELSE cerrado_por END WHERE id = ?`,
            [estado, texto, detalle || s.nota, fechaObjetivo, intentos, usuario, cerrar ? 1 : 0, cerrar ? 1 : 0, usuario, id]);
    });
    return { status: 'Llamada registrada', estado, fecha_objetivo: fechaObjetivo };
}

async function tomar(id, usuario) {
    const r = await run(`UPDATE seguimientos SET asignado_a = ? WHERE id = ? AND estado = 'pendiente'`, [usuario, id]);
    if (!r.changes) throw f.falla(404, 'El seguimiento no existe o ya no está pendiente.');
    return { status: 'Seguimiento asignado' };
}

async function historial(id) {
    return all(`SELECT fecha, usuario, resultado, nota FROM seguimiento_contactos WHERE seguimiento_id = ? ORDER BY id DESC`, [id]);
}

module.exports = { sincronizar, obtener, listar, calendario, resumen, registrarContacto, tomar, historial, registrarGenerador, TIPOS, RESULTADOS, RESULTADOS_TURNO };
