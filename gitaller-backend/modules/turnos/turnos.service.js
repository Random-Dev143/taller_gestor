'use strict';
// ─── SERVICE DE TURNOS ──────────────────────────────────────────────
// Agenda del asesor: programar turnos, registrar la confirmación del cliente
// (por llamado por ahora), ver la capacidad del día y convertir el turno en OT.
// El turno que se convierte en OT queda vinculado (turnos.ot) y alimenta el
// legajo digital de esa OT.

const { run, all, get } = require('../../config/database');
const ordenesService = require('../ordenes/ordenes.service');
const actividadesService = require('../actividades/actividades.service');
const capacidadService = require('./capacidad.service');
const { tiemposMecanicos, conHorasReales } = require('../ordenes/horas-aportes');

const TIPOS = ['normal', 'garantia', 'retrabajo'];
const ESTADOS_MANUALES = ['sin_confirmar', 'confirmado', 'reprogramar', 'cancelado', 'no_asistio'];
const RESULTADOS_LLAMADO = { confirmo: 'confirmado', reprogramar: 'reprogramar', cancelo: 'cancelado', no_atiende: null, otro: null };

// Un turno otorgado con 1 día o menos de antelación no necesita recordatorio ni
// confirmación: nace confirmado. El resto queda "sin confirmar" hasta que el cliente confirme.
const DIAS_SIN_CONFIRMACION = 1;
// Alertas (punto rojo), contadas en días HÁBILES (24 h hábiles = 1 día hábil): los confirmados sin OT aparecen desde 1 día hábil antes del turno,
// y los sin confirmar desde 2 (48 h hábiles): es la ventana en la que hay que llamar al cliente (ver crm/seguimientos.service).
const HABILES_ALERTA_CONFIRMADOS = 1;
const HABILES_ALERTA_A_CONFIRMAR = 2;
const { contextoHabil, sumarHabiles } = require('../crm/dias-habiles');

// Fechas límite de las alertas: turnos con día <= límite (incluye los atrasados que nadie resolvió).
async function limitesDeAlerta() {
    const ctx = await contextoHabil();
    const hoy = (await get(`SELECT date('now', 'localtime') AS d`)).d;
    return { hoy, confirmados: sumarHabiles(hoy, HABILES_ALERTA_CONFIRMADOS, ctx), a_confirmar: sumarHabiles(hoy, HABILES_ALERTA_A_CONFIRMAR, ctx) };
}

const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => (v === undefined || v === null) ? '' : String(v).trim();
const normalizarPatente = (p) => txt(p).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
const soloDigitos = (v) => String(v ?? '').replace(/[^\d]/g, '');
const fechaValida = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v));
const pad = (n) => String(n).padStart(2, '0');

// Cualquier fecha de entrada (ISO con Z o "YYYY-MM-DD HH:MM:SS" UTC) -> "YYYY-MM-DD HH:MM:SS" UTC.
function aUtcSql(valor) {
    const t = txt(valor).replace(' ', 'T');
    if (!t) return null;
    const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(t) ? t : `${t}Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 19).replace('T', ' ');
}

async function evento(turnoId, tipo, detalle, usuario) {
    await run(`INSERT INTO turno_eventos (turno_id, tipo, detalle, usuario) VALUES (?, ?, ?, ?)`,
        [turnoId, tipo, txt(detalle), txt(usuario)]);
}

const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || '';

// Días (calendario local) entre hoy y la fecha del turno.
async function diasDeAntelacion(fechaHoraUtc) {
    const r = await get(`SELECT CAST(julianday(date(?, 'localtime')) - julianday(date('now', 'localtime')) AS INTEGER) AS dias`, [fechaHoraUtc]);
    return r.dias;
}

// El mecánico previsto para el turno tiene que ser un mecánico o el jefe de taller (los dos tienen capacidad de trabajo).
async function validarMecanico(legajo) {
    if (!legajo) return null;
    const l = await get(`SELECT legajo, rol FROM legajos WHERE legajo = ?`, [legajo]);
    if (!l || !['mecanico', 'jefe'].includes(l.rol)) throw fail(400, 'El mecánico elegido no existe o no es mecánico ni jefe de taller.');
    return l.legajo;
}

function leerDatos(body, parcial = false) {
    const d = {};
    const set = (k, v) => { if (!parcial || body[k] !== undefined) d[k] = v; };

    if (!parcial || body.fecha_hora !== undefined) {
        const f = aUtcSql(body.fecha_hora);
        if (!f) throw fail(400, 'La fecha y hora del turno no es válida.');
        d.fecha_hora = f;
    }
    if (!parcial || body.tipo !== undefined) {
        const tipo = txt(body.tipo) || 'normal';
        if (!TIPOS.includes(tipo)) throw fail(400, 'Tipo de turno inválido (normal, garantia o retrabajo).');
        d.tipo = tipo;
    }
    set('cliente', txt(body.cliente).toUpperCase());
    set('patente', normalizarPatente(body.patente));
    set('unidad', txt(body.unidad));
    set('chasis', txt(body.chasis));
    set('contacto_nombre', txt(body.contacto_nombre));
    set('telefono', txt(body.telefono));
    set('correo', txt(body.correo));
    set('motivo', txt(body.motivo));
    if (!parcial || body.requiere_diagnostico !== undefined) d.requiere_diagnostico = body.requiere_diagnostico === true || body.requiere_diagnostico === 1 || body.requiere_diagnostico === '1' ? 1 : 0;
    if (!parcial || body.mecanico_legajo !== undefined) d.mecanico_legajo = txt(body.mecanico_legajo) || null;
    if (!parcial || body.horas_estimadas !== undefined) {
        const h = Number(body.horas_estimadas);
        d.horas_estimadas = Number.isFinite(h) && h > 0 ? h : 0;
    }
    if (!parcial || body.km_estimado !== undefined) {
        const km = soloDigitos(body.km_estimado);
        d.km_estimado = km ? parseInt(km, 10) : null;
    }
    if (!parcial) {
        for (const campo of ['cliente', 'patente', 'unidad']) {
            if (!d[campo]) throw fail(400, `Falta completar: ${campo}.`);
        }
    } else {
        for (const campo of ['cliente', 'patente', 'unidad']) {
            if (campo in d && !d[campo]) throw fail(400, `Falta completar: ${campo}.`);
        }
    }
    return d;
}

// Un turno para una unidad que todavía no está en la base da de alta el cliente y la unidad en el acto,
// así los datos se cargan una sola vez (la OT después los encuentra). Si la unidad ya existe NO se pisa:
// solo se completan los datos de contacto que le falten.
async function asegurarClienteYUnidad(d) {
    let cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [d.cliente]);
    if (!cli) {
        const r = await run(`INSERT INTO clientes (nombre, telefono, correo) VALUES (?, ?, ?)`, [d.cliente, d.telefono || '', d.correo || '']);
        cli = { id: r.lastID };
    } else {
        await run(`UPDATE clientes SET telefono = CASE WHEN COALESCE(telefono, '') = '' THEN ? ELSE telefono END,
                                       correo = CASE WHEN COALESCE(correo, '') = '' THEN ? ELSE correo END WHERE id = ?`,
            [d.telefono || '', d.correo || '', cli.id]);
    }
    const u = await get(`SELECT id FROM unidades WHERE patente = ?`, [d.patente]);
    if (!u) {
        await run(`INSERT INTO unidades (patente, cliente_id, unidad, telefono, correo, contacto_nombre, chasis) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [d.patente, cli.id, d.unidad, d.telefono || '', d.correo || '', d.contacto_nombre || '', d.chasis || '']);
    } else {
        await run(`UPDATE unidades SET
                telefono = CASE WHEN COALESCE(telefono, '') = '' THEN ? ELSE telefono END,
                correo = CASE WHEN COALESCE(correo, '') = '' THEN ? ELSE correo END,
                contacto_nombre = CASE WHEN COALESCE(contacto_nombre, '') = '' THEN ? ELSE contacto_nombre END,
                chasis = CASE WHEN COALESCE(chasis, '') = '' THEN ? ELSE chasis END
            WHERE id = ?`, [d.telefono || '', d.correo || '', d.contacto_nombre || '', d.chasis || '', u.id]);
    }
}

async function crear(body, usuario) {
    const d = leerDatos(body);
    d.mecanico_legajo = await validarMecanico(d.mecanico_legajo);
    const dias = await diasDeAntelacion(d.fecha_hora);
    const nace_confirmado = dias <= DIAS_SIN_CONFIRMACION;
    const asesor = txt(body.asesor_legajo) || (usuario && usuario.legajo) || null;
    await asegurarClienteYUnidad(d);

    // Código del turno: T-{año}-{número correlativo del año}. El año es el de hoy en Argentina.
    const anio = new Date(Date.now() - 3 * 3600 * 1000).getUTCFullYear();
    const numero = ((await get(`SELECT COALESCE(MAX(numero), 0) AS n FROM turnos WHERE anio = ?`, [anio])).n) + 1;
    const codigo = `T-${anio}-${String(numero).padStart(4, '0')}`;
    const r = await run(
        `INSERT INTO turnos (anio, numero, codigo, fecha_hora, tipo, estado, cliente, patente, unidad, chasis, contacto_nombre, telefono, correo,
                             motivo, horas_estimadas, km_estimado, asesor_legajo, confirmado_via, confirmado_en, creado_por, mecanico_legajo, requiere_diagnostico)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${nace_confirmado ? 'CURRENT_TIMESTAMP' : 'NULL'}, ?, ?, ?)`,
        [anio, numero, codigo, d.fecha_hora, d.tipo, nace_confirmado ? 'confirmado' : 'sin_confirmar', d.cliente, d.patente, d.unidad, d.chasis,
         d.contacto_nombre, d.telefono, d.correo, d.motivo, d.horas_estimadas, d.km_estimado, asesor,
         nace_confirmado ? 'otorgado_con_antelacion' : null, nombreUsuario(usuario), d.mecanico_legajo, d.requiere_diagnostico || 0]
    );
    const id = r.lastID;
    await evento(id, 'creado', nace_confirmado ? 'Turno otorgado con poca antelación: no requiere confirmación.' : 'Turno programado.', nombreUsuario(usuario));
    return { status: 'Turno creado', id, estado: nace_confirmado ? 'confirmado' : 'sin_confirmar' };
}

async function obtener(id) {
    const turno = await get(`SELECT t.*, o.estado_actual AS ot_estado, lm.nombre AS mecanico_nombre FROM turnos t LEFT JOIN ordenes o ON o.ot = t.ot LEFT JOIN legajos lm ON lm.legajo = t.mecanico_legajo WHERE t.id = ?`, [id]);
    if (!turno) throw fail(404, 'Turno no encontrado.');
    turno.repuestos = await all(`SELECT id, descripcion, cantidad, confirmado, confirmado_en, confirmado_por, pedido_enviado_en FROM turno_repuestos WHERE turno_id = ? AND quitado_en IS NULL ORDER BY id`, [id]);
    turno.eventos = await all(`SELECT id, tipo, detalle, usuario, ts FROM turno_eventos WHERE turno_id = ? ORDER BY ts, id`, [id]);
    return turno;
}

async function actualizar(id, body, usuario) {
    const turno = await obtener(id);
    if (turno.ot) throw fail(409, 'El turno ya generó la OT y no se puede modificar.');
    if (turno.estado === 'cancelado') throw fail(409, 'El turno está cancelado.');

    const d = leerDatos(body, true);
    if ('mecanico_legajo' in d) d.mecanico_legajo = await validarMecanico(d.mecanico_legajo);
    const campos = Object.keys(d);
    if (campos.length === 0) return { status: 'Sin cambios', id: turno.id, estado: turno.estado };

    let estado = turno.estado;
    let detalle = 'Datos del turno modificados.';
    if (d.fecha_hora && d.fecha_hora !== turno.fecha_hora) {
        // Reprogramación: se vuelve a evaluar si necesita confirmación con la nueva fecha.
        const dias = await diasDeAntelacion(d.fecha_hora);
        estado = dias <= DIAS_SIN_CONFIRMACION ? 'confirmado' : 'sin_confirmar';
        detalle = `Reprogramado: ${turno.fecha_hora} → ${d.fecha_hora} (UTC).`;
        await run(`UPDATE turnos SET estado = ?, confirmado_via = ?, confirmado_en = ${estado === 'confirmado' ? 'CURRENT_TIMESTAMP' : 'NULL'} WHERE id = ?`,
            [estado, estado === 'confirmado' ? 'otorgado_con_antelacion' : null, id]);
    }
    await run(`UPDATE turnos SET ${campos.map(c => `${c} = ?`).join(', ')}, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`,
        [...campos.map(c => d[c]), id]);
    await evento(id, d.fecha_hora && d.fecha_hora !== turno.fecha_hora ? 'reprogramado' : 'editado', detalle, nombreUsuario(usuario));
    return { status: 'Turno actualizado', id, estado };
}

async function cambiarEstado(id, { estado, motivo, via, detalle } = {}, usuario) {
    const turno = await obtener(id);
    if (turno.ot) throw fail(409, 'El turno ya generó la OT.');
    if (!ESTADOS_MANUALES.includes(estado)) throw fail(400, 'Estado inválido.');
    if (estado === 'cancelado' && !txt(motivo)) throw fail(400, 'Indicá el motivo de la cancelación.');

    if (estado === 'confirmado') {
        await run(`UPDATE turnos SET estado = 'confirmado', confirmado_via = ?, confirmado_en = CURRENT_TIMESTAMP, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`,
            [txt(via) || 'asesor', id]);
    } else if (estado === 'cancelado') {
        await run(`UPDATE turnos SET estado = 'cancelado', cancelado_motivo = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`, [txt(motivo), id]);
    } else {
        await run(`UPDATE turnos SET estado = ?, confirmado_via = NULL, confirmado_en = NULL, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`, [estado, id]);
    }
    await evento(id, estado, detalle || txt(motivo), nombreUsuario(usuario));
    return { status: 'Estado actualizado', id, estado };
}

// Registro manual del llamado de confirmación (queda en el legajo).
async function registrarLlamado(id, { resultado, nota } = {}, usuario) {
    if (!(resultado in RESULTADOS_LLAMADO)) throw fail(400, 'Resultado del llamado inválido.');
    const turno = await obtener(id);
    if (turno.ot) throw fail(409, 'El turno ya generó la OT.');

    await evento(id, 'llamado', `${resultado}${txt(nota) ? ` — ${txt(nota)}` : ''}`, nombreUsuario(usuario));
    const nuevoEstado = RESULTADOS_LLAMADO[resultado];
    if (nuevoEstado) {
        return cambiarEstado(id, {
            estado: nuevoEstado, via: 'llamado',
            motivo: nuevoEstado === 'cancelado' ? (txt(nota) || 'Canceló el cliente por llamado.') : '',
            detalle: `Por llamado${txt(nota) ? `: ${txt(nota)}` : ''}`
        }, usuario);
    }
    return { status: 'Llamado registrado', id, estado: turno.estado };
}

async function listar({ desde, hasta, estado } = {}) {
    const hoy = (await get(`SELECT date('now', 'localtime') AS d`)).d;
    const d1 = fechaValida(desde) ? desde : hoy;
    const d2 = fechaValida(hasta) ? hasta : (await get(`SELECT date(?, '+6 day') AS d`, [d1])).d;
    const params = [d1, d2];
    let filtro = '';
    if (estado) { filtro = ' AND t.estado = ?'; params.push(estado); }
    return all(
        `SELECT t.*, o.estado_actual AS ot_estado, lm.nombre AS mecanico_nombre, date(t.fecha_hora, 'localtime') AS dia
         FROM turnos t LEFT JOIN ordenes o ON o.ot = t.ot LEFT JOIN legajos lm ON lm.legajo = t.mecanico_legajo
         WHERE date(t.fecha_hora, 'localtime') BETWEEN ? AND ?${filtro}
         ORDER BY t.fecha_hora, t.id`, params);
}

// Buscador de turnos: en TODAS las fechas, por cliente, patente, contacto, teléfono, motivo, N.º de OT o código del turno.
// Cada palabra tiene que aparecer en alguna de esas columnas (el orden no importa). Los más recientes primero.
async function buscar({ q, limit } = {}) {
    const palabras = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    if (!palabras.length || palabras.join('').length < 2) return [];
    const tope = Math.min(50, Math.max(1, parseInt(limit) || 30));
    const cols = ['t.cliente', 't.patente', 't.unidad', 't.contacto_nombre', 't.telefono', 't.motivo', 't.ot', 't.codigo'];
    const params = [];
    const cond = palabras.map(w => {
        const like = `%${w.replace(/[\\%_]/g, c => '\\' + c)}%`;
        for (let i = 0; i < cols.length; i++) params.push(like);
        return `(${cols.map(c => `LOWER(COALESCE(${c}, '')) LIKE ? ESCAPE '\\'`).join(' OR ')})`;
    }).join(' AND ');
    return all(
        `SELECT t.id, t.codigo, t.fecha_hora, t.estado, t.cliente, t.patente, t.unidad, t.telefono, t.motivo, t.ot, date(t.fecha_hora, 'localtime') AS dia
         FROM turnos t WHERE ${cond} ORDER BY t.fecha_hora DESC, t.id DESC LIMIT ?`, [...params, tope]);
}

// Lo que muestra el punto rojo: turnos confirmados a los que todavía no se les generó la OT (hoy, el próximo día hábil y los atrasados)
// y turnos sin confirmar que ya están en ventana de llamada (2 días hábiles antes o menos, sin contar los que ya pasaron).
async function resumen() {
    const l = await limitesDeAlerta();
    const c = await get(
        `SELECT COUNT(*) AS n FROM turnos WHERE estado = 'confirmado' AND ot IS NULL AND date(fecha_hora, 'localtime') <= ?`, [l.confirmados]);
    const a = await get(
        `SELECT COUNT(*) AS n FROM turnos WHERE estado = 'sin_confirmar' AND ot IS NULL AND date(fecha_hora, 'localtime') BETWEEN ? AND ?`, [l.hoy, l.a_confirmar]);
    return { confirmados_sin_ot: c.n, a_confirmar: a.n };
}

// Próximo número de OT sugerido: último numérico + 1 (se ignora la OT interna '0000'). Es solo una sugerencia editable.
async function siguienteOt() {
    const r = await get(`SELECT MAX(CAST(ot AS INTEGER)) AS m FROM ordenes WHERE ot != '0000' AND ot NOT GLOB '*[^0-9]*'`);
    return { siguiente: r && r.m ? String(r.m + 1) : '' };
}

// Último kilometraje registrado de la unidad (para advertir, sin bloquear, si el nuevo es menor).
async function ultimoKm(patente) {
    const filas = await all(
        `SELECT ot, kilometraje FROM ordenes WHERE patente = ? AND ot != '0000' AND kilometraje != '' ORDER BY fecha_apertura DESC LIMIT 10`,
        [normalizarPatente(patente)]);
    for (const f of filas) {
        const km = soloDigitos(f.kilometraje);
        if (km) return { km: parseInt(km, 10), ot: f.ot };
    }
    return { km: null, ot: null };
}

async function generarOt(id, body, usuario) {
    const turno = await obtener(id);
    if (turno.ot) throw fail(409, `El turno ya generó la OT ${turno.ot}.`);
    if (turno.estado === 'cancelado') throw fail(409, 'El turno está cancelado.');

    const ot = txt(body.ot);
    if (!ot) throw fail(400, 'Ingresá el número de OT.');
    const km = soloDigitos(body.kilometraje);
    if (!km) throw fail(400, 'Ingresá el kilometraje exacto de la unidad.');
    if (await get(`SELECT 1 AS x FROM ordenes WHERE ot = ?`, [ot])) throw fail(409, `Ya existe la OT ${ot}.`);

    const asesor = txt(body.asesor_legajo) || turno.asesor_legajo || (usuario && usuario.legajo);
    if (!asesor) throw fail(400, 'Indicá el legajo del asesor.');

    await ordenesService.crear({
        ot,
        cliente: turno.cliente,
        patente: turno.patente,
        unidad: turno.unidad,
        kilometraje: String(parseInt(km, 10)),
        asesor_legajo: asesor,
        es_garantia: turno.tipo === 'garantia',
        es_retrabajo: turno.tipo === 'retrabajo',
        ot_retrabajo_origen: body.ot_retrabajo_origen,
        es_no_iveco: !!body.es_no_iveco,
        tipo_servicio: body.tipo_servicio,
        tipos_servicio: body.tipos_servicio,
        horas_motor: body.horas_motor,
        tiempo_asignado_horas: turno.horas_estimadas || 0
    });

    // crear() ya hizo su propia transacción; el vínculo con el turno y los datos de contacto van aparte.
    await run(`UPDATE turnos SET ot = ?, estado = 'ot_creada', actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`, [ot, id]);
    // Los presupuestos/PDFs cargados en el turno pasan a la OT (legajo digital).
    await run(`UPDATE ot_documentos SET ot = ? WHERE turno_id = ? AND ot IS NULL`, [ot, id]);
    await evento(id, 'ot_creada', `OT ${ot} · ${parseInt(km, 10)} km`, nombreUsuario(usuario));

    // Los datos de contacto cargados en el turno completan la ficha de la unidad (sin pisar lo que ya tenga).
    await run(
        `UPDATE unidades SET
            telefono = CASE WHEN COALESCE(telefono, '') = '' THEN ? ELSE telefono END,
            correo = CASE WHEN COALESCE(correo, '') = '' THEN ? ELSE correo END,
            contacto_nombre = CASE WHEN COALESCE(contacto_nombre, '') = '' THEN ? ELSE contacto_nombre END,
            chasis = CASE WHEN COALESCE(chasis, '') = '' THEN ? ELSE chasis END
         WHERE patente = ?`,
        [turno.telefono || '', turno.correo || '', turno.contacto_nombre || '', turno.chasis || '', turno.patente]);

    // Si el turno ya tenía mecánico y horas previstas, se deja la tarea asignada para que la vea en su tablero.
    let tarea = { creada: false };
    if (body.crear_tarea !== false && turno.mecanico_legajo && Number(turno.horas_estimadas) > 0) {
        try {
            await actividadesService.asignarAOrden(ot, {
                descripcion: turno.motivo || 'Trabajos del turno',
                tiempo_estimado: Number(turno.horas_estimadas),
                legajos_mecanicos: [turno.mecanico_legajo],
                jefe_legajo: null,
                es_rutina: false
            });
            await evento(id, 'tarea_asignada', `${turno.horas_estimadas} h para ${turno.mecanico_legajo}`, nombreUsuario(usuario));
            tarea = { creada: true, legajo: turno.mecanico_legajo, horas: Number(turno.horas_estimadas) };
        } catch (e) {
            console.error('⚠️ turnos: no se pudo asignar la tarea del turno', e.message);
            tarea = { creada: false, aviso: 'La OT se creó, pero no se pudo asignar la tarea al mecánico: asignala desde la OT.' };
        }
    }

    return { status: 'OT creada desde el turno', ot, turno_id: id, tarea };
}

// ─── Capacidad ───────────────────────────────────────────────────────
// Ver capacidad.service.js: personas × horas productivas, menos el trabajo ya en el taller y los turnos.
const capacidad = (q) => capacidadService.simular(q);
const disponibilidad = (q) => capacidadService.disponibilidad(q);

// ─── Legajo digital de una OT ────────────────────────────────────────
async function legajo(ot) {
    const orden = await get(
        `SELECT o.ot, o.patente, o.kilometraje, o.fecha_apertura, o.fecha_cierre, o.estado_actual, o.es_garantia,
                o.es_retrabajo, o.ot_retrabajo_origen, o.asesor_legajo, u.unidad, c.nombre AS cliente
         FROM ordenes o JOIN unidades u ON o.patente = u.patente JOIN clientes c ON u.cliente_id = c.id WHERE o.ot = ?`, [ot]);
    if (!orden) throw fail(404, 'OT no encontrada.');

    const turno = await get(`SELECT * FROM turnos WHERE ot = ?`, [ot]);
    const eventos = turno ? await all(`SELECT * FROM turno_eventos WHERE turno_id = ? ORDER BY ts, id`, [turno.id]) : [];
    const documentos = await all(`SELECT * FROM ot_documentos WHERE ot = ? ORDER BY subido_en, id`, [ot]);
    const explicacion = await get(`SELECT causa FROM explicaciones WHERE ot = ?`, [ot]);
    const aportesCrudos = await all(
        `SELECT ap.actividades, ap.horas, ap.fecha_aporte, ap.legajo, l.nombre FROM aportes ap JOIN legajos l ON ap.legajo = l.legajo WHERE ap.ot = ? ORDER BY ap.fecha_aporte`, [ot]);
    // Las horas del aporte salen del tiempo real que el mecánico trabajó en la OT (el aporte se guarda con 0 h).
    const aportes = conHorasReales(aportesCrudos, await tiemposMecanicos(ot));

    return { orden, turno, eventos, documentos, explicacion: explicacion ? explicacion.causa : '', aportes };
}

module.exports = {
    buscar,
    limitesDeAlerta,
    crear, obtener, actualizar, cambiarEstado, registrarLlamado, listar, resumen,
    siguienteOt, ultimoKm, generarOt, capacidad, disponibilidad, legajo
};
