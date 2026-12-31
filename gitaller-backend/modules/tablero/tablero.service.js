'use strict';
// Tablero de procesos: del turno a la entrega. Las etapas SALEN DE LOS DATOS (turno, repuestos del turno, OT, tareas,
// esperas, control, factura): nadie arrastra tarjetas, así el tablero no puede contradecir a la OT. Lo que hace una persona
// (cargar repuestos, tildar la confirmación, marcar el diagnóstico, cargar la factura, entregar) es un dato y mueve la tarjeta.
// Cada cambio de etapa queda en tablero_movimientos (fecha y hora, quién, de dónde a dónde, por qué): historial inalterable.
const { run, all, get, withTransaction } = require('../../config/database');
const { getFeriadosSet } = require('../../services/feriados.service');
const correo = require('./correo.service');
const { desglose } = require('../../services/montos-ot');
const reclamable = require('../../services/reclamable');
const configModulos = require('../../services/config-modulos');
const cambios = require('../../services/cambios');
const finanzas = require('../finanzas/finanzas.service');

const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => String(v == null ? '' : v).trim();
const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || 'sistema';

const ETAPAS = [
    { clave: 'turno', titulo: 'Turnos', ayuda: 'Turnos agendados con más de 3 días hábiles de anticipación.' },
    { clave: 'n3', titulo: 'N-3', ayuda: 'Faltan 3 días hábiles para el turno.' },
    { clave: 'n2', titulo: 'N-2', ayuda: 'Faltan 2 días hábiles para el turno.' },
    { clave: 'n1', titulo: 'N-1', ayuda: 'Falta 1 día hábil para el turno.' },
    { clave: 'hoy', titulo: 'Turno hoy', ayuda: 'El turno es hoy (o ya pasó y todavía no se creó la OT).' },
    { clave: 'repuestos', titulo: 'Repuestos · pre-pull', ayuda: 'Hay repuestos cargados que Repuestos todavía no confirmó.' },
    { clave: 'diagnostico', titulo: 'Diagnóstico', ayuda: 'El turno lleva diagnóstico y todavía no se marcó como hecho.' },
    { clave: 'en_espera', titulo: 'En espera', ayuda: 'Existe la OT y está lista para que el mecánico comience.' },
    { clave: 'en_proceso', titulo: 'En proceso', ayuda: 'Un mecánico comenzó a trabajar.' },
    { clave: 'pausado', titulo: 'Pausado', ayuda: 'Pausado por aceptación de presupuesto, trabajos de terceros, espera de repuestos o pausa del mecánico.' },
    { clave: 'a_controlar', titulo: 'A controlar', ayuda: 'Todas las tareas terminadas y sin esperas: falta el control del jefe de taller.' },
    { clave: 'a_facturar', titulo: 'A facturar', ayuda: 'Controlada: falta la factura (sin cuenta corriente no se entrega) o hay pendientes.' },
    { clave: 'listo', titulo: 'Listo para la entrega', ayuda: 'Con factura, o con cuenta corriente, y sin pendientes.' }
];
const CLAVES = ETAPAS.map(e => e.clave);
const SUB_ESPERA = { cliente: 'Aceptación de presupuesto', terceros: 'Trabajos de terceros', repuestos: 'Espera de repuestos' };
const DIAS_VENCIDO = 3;   // un turno pasado sin OT sigue unos días en "Turno hoy" y después sale del tablero

// ─── Fechas (Argentina, UTC-3 sin horario de verano) ─────────────────
const aLocal = (utcSql) => { const d = new Date(String(utcSql).replace(' ', 'T') + 'Z'); return new Date(d.getTime() - 3 * 3600 * 1000); };
const ymd = (d) => d.toISOString().slice(0, 10);
const hoyLocal = () => new Date(Date.now() - 3 * 3600 * 1000);

// Días hábiles que faltan hasta el día del turno (0 = hoy o ya pasó). Domingo y feriados no cuentan; sábado según la configuración.
function diasHabilesHasta(fechaTurnoUtc, { sabados, feriados }) {
    const destino = ymd(aLocal(fechaTurnoUtc));
    const hoy = ymd(hoyLocal());
    if (destino <= hoy) return 0;
    let n = 0;
    const d = new Date(hoy + 'T00:00:00Z');
    for (let i = 0; i < 400; i++) {
        d.setUTCDate(d.getUTCDate() + 1);
        const f = ymd(d);
        const dow = d.getUTCDay();
        if (dow !== 0 && (dow !== 6 || sabados) && !feriados.has(f)) n++;
        if (f >= destino) break;
    }
    return n;
}

function etapaDeFecha(dias) {
    if (dias <= 0) return 'hoy';
    if (dias === 1) return 'n1';
    if (dias === 2) return 'n2';
    if (dias === 3) return 'n3';
    return 'turno';
}

// ─── Reunir los datos y decidir la etapa de cada tarjeta ──────────────
async function reunir() {
    const cfg = (await get(`SELECT trabaja_sabados FROM configuracion WHERE id = 1`).catch(() => null)) || {};
    const ctx = { sabados: cfg.trabaja_sabados !== 0, feriados: await getFeriadosSet() };

    const ots = await all(`
        SELECT o.ot, o.patente, o.estado_actual, o.controlada, o.es_garantia, o.fecha_apertura, COALESCE(u.unidad, '') AS unidad, c.id AS cliente_id, COALESCE(c.nombre, '') AS cliente, c.cuit,
               COALESCE(c.cuenta_corriente, 0) AS cuenta_corriente,
               (SELECT COUNT(*) FROM actividades a WHERE a.ot = o.ot) AS acts,
               (SELECT COUNT(*) FROM actividades a WHERE a.ot = o.ot AND a.estado IN ('Finalizada','Cerrada por Jefe')) AS acts_fin,
               (SELECT COUNT(*) FROM actividades a WHERE a.ot = o.ot AND a.estado = 'En Curso') AS acts_curso,
               (SELECT COUNT(*) FROM actividades a WHERE a.ot = o.ot AND a.estado = 'Pausada') AS acts_pausa,
               (SELECT e.tipo FROM ot_esperas e WHERE e.ot = o.ot AND e.hasta IS NULL) AS espera_tipo,
               (SELECT e.fecha_estimada FROM ot_esperas e WHERE e.ot = o.ot AND e.hasta IS NULL) AS espera_fecha,
               (SELECT COUNT(*) FROM ot_cargos k WHERE k.ot = o.ot AND k.estado IN ('solicitado','parcial')) AS cargos_pend,
               (SELECT l.nombre FROM asignaciones a JOIN legajos l ON l.legajo = a.legajo_mecanico WHERE a.ot = o.ot ORDER BY a.id DESC LIMIT 1) AS mecanico,
               f.factura_nro, f.facturada_en
        FROM ordenes o
        LEFT JOIN unidades u ON u.patente = o.patente
        LEFT JOIN clientes c ON c.id = u.cliente_id
        LEFT JOIN ot_facturacion f ON f.ot = o.ot
        WHERE o.ot != '0000' AND COALESCE(o.anulada, 0) = 0 AND f.entregada_en IS NULL`);
    // PDI / garantía sin trabajos a cargo del cliente: no se factura, se reclama a la marca.
    const rec = await reclamable.estados(ots.filter(o => o.controlada).map(o => o.ot));
    for (const o of ots) { const e = rec.get(o.ot); o.reclamable = !!(e && e.reclamable); o.reclamado = !!(e && e.reclamado); }
    const porOt = new Map(ots.map(o => [o.ot, o]));

    const turnos = await all(`
        SELECT t.id, t.codigo, t.fecha_hora, t.tipo, t.estado, t.cliente, t.patente, t.unidad, t.motivo, t.ot, t.requiere_diagnostico, t.diagnostico_hecho_en,
               (SELECT COUNT(*) FROM turno_repuestos r WHERE r.turno_id = t.id AND r.quitado_en IS NULL) AS rep_total,
               (SELECT COUNT(*) FROM turno_repuestos r WHERE r.turno_id = t.id AND r.quitado_en IS NULL AND r.confirmado = 0) AS rep_pend
        FROM turnos t
        WHERE t.estado NOT IN ('cancelado','no_asistio') AND (t.ot IS NOT NULL OR date(t.fecha_hora, '-3 hours') >= date('now', '-3 hours', '-${DIAS_VENCIDO} days'))`);

    const tarjetas = [];
    const otsConTurno = new Set();
    for (const t of turnos) {
        let o = null;
        if (t.ot) { o = porOt.get(t.ot); if (!o) continue; otsConTurno.add(t.ot); }   // OT anulada o entregada: ya no está en el tablero
        const dias = diasHabilesHasta(t.fecha_hora, ctx);
        const c = {
            clave: `T:${t.id}`, turno_id: t.id, ot: t.ot || null, codigo_turno: t.codigo, fecha_turno: t.fecha_hora, tipo: t.tipo, turno_estado: t.estado,
            cliente: o ? o.cliente : t.cliente, patente: t.patente, unidad: t.unidad, motivo: t.motivo, dias_habiles: dias,
            requiere_dx: !!t.requiere_diagnostico, dx_hecho: !!t.diagnostico_hecho_en, rep_total: t.rep_total, rep_pend: t.rep_pend, ot_datos: o
        };
        decidir(c, dias);
        tarjetas.push(c);
    }
    for (const o of ots) {
        if (otsConTurno.has(o.ot)) continue;
        const c = {
            clave: `O:${o.ot}`, turno_id: null, ot: o.ot, codigo_turno: null, fecha_turno: null, tipo: o.es_garantia ? 'garantia' : 'normal', cliente: o.cliente,
            patente: o.patente, unidad: o.unidad, motivo: '', dias_habiles: null, requiere_dx: false, dx_hecho: false, rep_total: 0, rep_pend: 0, ot_datos: o
        };
        decidir(c, null);
        tarjetas.push(c);
    }
    return tarjetas;
}

// Pone etapa/subestado en la tarjeta. Es una función pura de los datos (se prueba aparte).
function decidir(c, dias) {
    const o = c.ot_datos;
    c.subestado = '';
    c.avisos = [];
    if (!o) {
        // Turno todavía sin OT.
        if (c.rep_pend > 0) c.etapa = 'repuestos';
        else if (c.requiere_dx && !c.dx_hecho && dias <= 0) c.etapa = 'diagnostico';
        else c.etapa = etapaDeFecha(dias);
        if (c.etapa === 'repuestos') c.avisos.push(`Turno ${{ turno: 'agendado', n3: 'N-3', n2: 'N-2', n1: 'N-1', hoy: 'hoy' }[etapaDeFecha(dias)]}`);
        return c;
    }
    const iniciada = o.acts_curso > 0 || o.acts_pausa > 0 || o.acts_fin > 0;
    c.pendientes = (o.espera_tipo ? 1 : 0) + (o.cargos_pend > 0 ? 1 : 0);
    if (o.controlada && o.estado_actual === 'Finalizada') {
        // Con factura, o con cuenta corriente (se factura después), y sin pendientes: se puede entregar.
        // Sin cuenta corriente y sin factura: queda en "A facturar" y no se entrega hasta cargar la factura.
        // PDI / garantía sin trabajos fuera de garantía: en lugar de factura se pide el reclamo a la marca («Reclamado»).
        const sePuede = !!(o.factura_nro || o.cuenta_corriente || o.reclamable);
        c.etapa = sePuede && c.pendientes === 0 ? 'listo' : 'a_facturar';
        if (o.reclamable && !o.factura_nro) c.avisos.push(o.reclamado ? 'Reclamado a la marca: no se factura al cliente' : 'Se entrega y después se reclama a la marca (no se factura al cliente)');
        else {
            if (!o.factura_nro && o.cuenta_corriente && c.etapa === 'listo') c.avisos.push('Cuenta corriente: se factura después');
            if (!o.factura_nro && !o.cuenta_corriente) c.avisos.push('Sin factura no se puede entregar');
        }
        return c;
    }
    if (!iniciada && c.rep_pend > 0) { c.etapa = 'repuestos'; c.avisos.push('Ya existe la OT'); return c; }
    if (!iniciada && c.requiere_dx && !c.dx_hecho) { c.etapa = 'diagnostico'; c.avisos.push('Ya existe la OT'); return c; }
    if (o.espera_tipo) { c.etapa = 'pausado'; c.subestado = SUB_ESPERA[o.espera_tipo] || 'En espera'; return c; }
    if (o.estado_actual === 'Trabajos de Terceros') { c.etapa = 'pausado'; c.subestado = SUB_ESPERA.terceros; return c; }
    if (o.estado_actual === 'Espera de Repuestos') { c.etapa = 'pausado'; c.subestado = SUB_ESPERA.repuestos; return c; }
    if (o.acts_curso > 0) { c.etapa = 'en_proceso'; return c; }
    const todasListas = o.acts > 0 && o.acts_fin === o.acts;
    if (todasListas && o.cargos_pend > 0) { c.etapa = 'pausado'; c.subestado = SUB_ESPERA.repuestos; return c; }
    if (todasListas || (o.acts === 0 && o.estado_actual === 'Finalizada')) { c.etapa = 'a_controlar'; return c; }
    if (o.acts_pausa > 0) { c.etapa = 'pausado'; c.subestado = 'Pausa del mecánico'; return c; }
    if (o.acts_fin > 0) { c.etapa = 'en_proceso'; return c; }
    c.etapa = 'en_espera';
    return c;
}

// ─── Sincronización con el historial ──────────────────────────────────
let cola = Promise.resolve();
function sincronizar(opciones = {}) {
    const paso = cola.then(() => sincronizarYa(opciones));
    cola = paso.catch(() => {});
    return paso;
}

// Última pasada: qué contadores de cambios tenían los datos al empezar y qué tarjetas salieron (ver tablero()).
let ultimo = null;
const TEMAS_TABLERO = ['ot', 'turnos', 'repuestos'];
const RED_DE_SEGURIDAD_MS = 10 * 60 * 1000;

async function sincronizarYa({ usuario = 'sistema', origen = 'auto', causa = '' } = {}) {
    // La clave se toma ANTES de leer: si algo cambia mientras se calcula, la próxima lectura vuelve a calcular.
    const clave = await cambios.clave(TEMAS_TABLERO, ymd(hoyLocal()));
    const tarjetas = await reunir();
    // Solo las tarjetas abiertas (el historial de cerradas crece con los años y no hace falta leerlo entero)…
    const existentes = await all(`SELECT * FROM tablero_tarjetas WHERE cerrada_en IS NULL`);
    const porClave = new Map(existentes.map(t => [t.clave, t]));
    // …y, por clave, las cerradas que vuelven a estar vigentes (se reabren).
    const sinTarjeta = tarjetas.map(c => c.clave).filter(k => !porClave.has(k));
    for (let i = 0; i < sinTarjeta.length; i += 400) {
        const lote = sinTarjeta.slice(i, i + 400);
        for (const t of await all(`SELECT * FROM tablero_tarjetas WHERE clave IN (${lote.map(() => '?').join(',')})`, lote)) porClave.set(t.clave, t);
    }
    const vigentes = new Set();
    const causaTxt = txt(causa).slice(0, 160);

    // Sin transacción propia: la app usa UNA conexión SQLite y un BEGIN en segundo plano se pisaría con el de otra operación.
    // Cada paso es independiente y, si alguno falla, la próxima pasada lo completa.
    {
        const mov = (id, de, a, sub, causaMov) => run(
            `INSERT INTO tablero_movimientos (tarjeta_id, etapa_de, etapa_a, subestado, origen, usuario, causa) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [id, de, a, sub || '', origen, usuario, causaMov || causaTxt]);
        for (const c of tarjetas) {
            vigentes.add(c.clave);
            const ex = porClave.get(c.clave);
            if (!ex) {
                const r = await run(`INSERT INTO tablero_tarjetas (clave, turno_id, ot, etapa, subestado) VALUES (?, ?, ?, ?, ?)`, [c.clave, c.turno_id, c.ot, c.etapa, c.subestado]);
                await mov(r.lastID, null, c.etapa, c.subestado, causaTxt || 'Alta en el tablero');
                continue;
            }
            if (ex.cerrada_en) {
                await run(`UPDATE tablero_tarjetas SET etapa = ?, subestado = ?, ot = ?, cerrada_en = NULL, cerrada_motivo = '', etapa_desde = CURRENT_TIMESTAMP WHERE id = ?`, [c.etapa, c.subestado, c.ot, ex.id]);
                await mov(ex.id, ex.etapa, c.etapa, c.subestado, 'Reabierta');
                continue;
            }
            const cambioEtapa = ex.etapa !== c.etapa || ex.subestado !== c.subestado;
            const cambioOt = (ex.ot || null) !== (c.ot || null);
            if (cambioEtapa) {
                await run(`UPDATE tablero_tarjetas SET etapa = ?, subestado = ?, ot = ?, etapa_desde = CURRENT_TIMESTAMP WHERE id = ?`, [c.etapa, c.subestado, c.ot, ex.id]);
                await mov(ex.id, ex.etapa, c.etapa, c.subestado, cambioOt ? `${causaTxt ? causaTxt + ' · ' : ''}OT ${c.ot}` : '');
            } else if (cambioOt) {
                await run(`UPDATE tablero_tarjetas SET ot = ? WHERE id = ?`, [c.ot, ex.id]);
            }
        }
        for (const ex of existentes) {
            if (ex.cerrada_en || vigentes.has(ex.clave)) continue;
            const motivo = await motivoDeCierre(ex);
            await run(`UPDATE tablero_tarjetas SET cerrada_en = CURRENT_TIMESTAMP, cerrada_motivo = ? WHERE id = ?`, [motivo, ex.id]);
            await mov(ex.id, ex.etapa, 'cerrada', motivo, `${causaTxt ? causaTxt + ' · ' : ''}${motivo}`);
        }
    }
    ultimo = { clave, tarjetas, t: Date.now() };
    return tarjetas;
}

async function motivoDeCierre(ex) {
    if (ex.ot) {
        const o = await get(`SELECT COALESCE(anulada,0) AS anulada FROM ordenes WHERE ot = ?`, [ex.ot]);
        if (!o) return 'OT eliminada';
        if (o.anulada) return 'OT anulada';
        const f = await get(`SELECT entregada_en FROM ot_facturacion WHERE ot = ?`, [ex.ot]);
        if (f && f.entregada_en) return 'Entregada';
    }
    if (ex.turno_id) {
        const t = await get(`SELECT estado FROM turnos WHERE id = ?`, [ex.turno_id]);
        if (t && t.estado === 'cancelado') return 'Turno cancelado';
        if (t && t.estado === 'no_asistio') return 'El cliente no asistió';
        return 'Turno vencido sin OT';
    }
    return 'Fuera del tablero';
}

// Se llama después de cada cambio hecho por una persona. Junta varios cambios seguidos en una sola pasada.
let pendiente = null;
function programarSincronizacion(usuario, causa) {
    if (pendiente) { pendiente.usuario = usuario || pendiente.usuario; pendiente.causa = pendiente.causa || causa; return; }
    pendiente = { usuario, causa };
    setTimeout(() => {
        const p = pendiente; pendiente = null;
        sincronizar({ usuario: p.usuario || 'sistema', origen: p.usuario ? 'manual' : 'auto', causa: p.causa }).catch((e) => console.error('⚠️ tablero:', e.message));
    }, 400).unref();
}

// Middleware: tras cualquier cambio exitoso (POST/PUT/PATCH/DELETE) el tablero se pone al día y deja constancia de quién lo provocó.
function alFinalizarCambio(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'OPTIONS' && req.method !== 'HEAD') {
        res.on('finish', () => {
            if (res.statusCode >= 400) return;
            const ruta = String(req.originalUrl || '').split('?')[0];
            if (/^\/api\/(auth|sala|cumplimiento|configuracion|seguridad)/.test(ruta)) return;
            programarSincronizacion(req.usuario ? nombreUsuario(req.usuario) : '', `${req.method} ${ruta}`);
        });
    }
    next();
}

function iniciarPeriodico() {
    // Los cambios por fecha (N-3, N-2…) no los dispara nadie: se revisan cada 10 minutos.
    const t = setInterval(() => sincronizar({ causa: 'Revisión periódica' }).catch(() => {}), 10 * 60 * 1000);
    t.unref();
}

// ─── Lecturas ─────────────────────────────────────────────────────────
async function tablero() {
    // Los cambios ya ponen el tablero al día solos (alFinalizarCambio y cada 10 min), así que mirar el tablero no recalcula todo:
    // si no cambió ningún dato que influya (contadores de la migración 042), el día es el mismo y la última pasada es reciente, se reutiliza.
    const clave = await cambios.clave(TEMAS_TABLERO, ymd(hoyLocal()));
    const vigente = ultimo && ultimo.clave === clave && Date.now() - ultimo.t < RED_DE_SEGURIDAD_MS;
    const tarjetas = vigente ? ultimo.tarjetas : await sincronizar({ causa: 'Consulta del tablero' });
    const filas = await all(`SELECT id, clave, etapa_desde, creada_en FROM tablero_tarjetas WHERE cerrada_en IS NULL`);
    const meta = new Map(filas.map(f => [f.clave, f]));
    const salida = tarjetas.map((c) => {
        const o = c.ot_datos || {};
        const m = meta.get(c.clave) || {};
        return {
            id: m.id, clave: c.clave, etapa: c.etapa, subestado: c.subestado, etapa_desde: m.etapa_desde, avisos: c.avisos,
            turno_id: c.turno_id, codigo_turno: c.codigo_turno, fecha_turno: c.fecha_turno, tipo: c.tipo, dias_habiles: c.dias_habiles,
            ot: c.ot, cliente: c.cliente, patente: c.patente, unidad: c.unidad, motivo: c.motivo, mecanico: o.mecanico || '',
            requiere_dx: c.requiere_dx, dx_hecho: c.dx_hecho, rep_total: c.rep_total, rep_pend: c.rep_pend,
            factura_nro: o.factura_nro || '', cuenta_corriente: !!o.cuenta_corriente, pendientes: c.pendientes || 0,
            espera_fecha: o.espera_fecha || null, es_garantia: !!o.es_garantia
        };
    });
    const conteo = Object.fromEntries(CLAVES.map(k => [k, 0]));
    for (const t of salida) conteo[t.etapa]++;
    return { etapas: ETAPAS, tarjetas: salida, conteo, generado_en: new Date().toISOString() };
}

async function historial(tarjetaId) {
    const t = await get(`SELECT t.*, tu.codigo AS codigo_turno FROM tablero_tarjetas t LEFT JOIN turnos tu ON tu.id = t.turno_id WHERE t.id = ?`, [tarjetaId]);
    if (!t) throw fail(404, 'La tarjeta no existe.');
    const movimientos = await all(`SELECT id, ts, etapa_de, etapa_a, subestado, origen, usuario, causa FROM tablero_movimientos WHERE tarjeta_id = ? ORDER BY id`, [tarjetaId]);
    return { tarjeta: t, movimientos };
}

// ─── Repuestos del turno ──────────────────────────────────────────────
async function turnoActivo(id) {
    const t = await get(`SELECT id, codigo, cliente, patente, unidad, ot, estado FROM turnos WHERE id = ?`, [id]);
    if (!t) throw fail(404, 'El turno no existe.');
    if (['cancelado', 'no_asistio'].includes(t.estado)) throw fail(409, 'El turno está cancelado.');
    return t;
}

async function cargarRepuestos(turnoId, body = {}, usuario) {
    const t = await turnoActivo(turnoId);
    const crudo = Array.isArray(body.items) ? body.items : [{ descripcion: body.descripcion, cantidad: body.cantidad }];
    const items = crudo.map((i) => ({ descripcion: txt(i && i.descripcion).slice(0, 200), cantidad: Number(String((i && i.cantidad) ?? 1).replace(',', '.')) }));
    if (!items.length || items.length > 50) throw fail(400, 'Cargá entre 1 y 50 repuestos.');
    for (const i of items) {
        if (!i.descripcion) throw fail(400, 'Cada repuesto necesita una descripción.');
        if (!(i.cantidad > 0) || i.cantidad > 9999) throw fail(400, 'La cantidad tiene que ser mayor a 0.');
    }
    const quien = nombreUsuario(usuario);
    const ids = [];
    await withTransaction(async () => {
        for (const i of items) {
            const r = await run(`INSERT INTO turno_repuestos (turno_id, descripcion, cantidad, creado_por) VALUES (?, ?, ?, ?)`, [turnoId, i.descripcion, i.cantidad, quien]);
            ids.push(r.lastID);
        }
        await run(`INSERT INTO turno_eventos (turno_id, tipo, detalle, usuario) VALUES (?, 'repuestos_cargados', ?, ?)`, [turnoId, items.map(i => `${i.cantidad} × ${i.descripcion}`).join('; ').slice(0, 400), quien]);
    });
    let correoRes = { enviado: false, motivo: 'No se pidió el envío.' };
    if (body.enviar !== false) correoRes = await enviarPendientes(t, ids, quien);
    await sincronizar({ usuario: quien, origen: 'manual', causa: `Repuestos cargados al turno ${t.codigo}` });
    return { status: 'Repuestos cargados', ids, correo: correoRes };
}

// Repuestos pedidos para un turno (los que se ven desde la pantalla de Turnos).
async function repuestosDeTurno(turnoId) {
    await turnoActivo(turnoId);
    const items = await all(`SELECT id, descripcion, cantidad, confirmado, confirmado_en, confirmado_por, pedido_enviado_en, creado_por, creado_en FROM turno_repuestos WHERE turno_id = ? AND quitado_en IS NULL ORDER BY id`, [turnoId]);
    return items.map(i => ({ ...i, confirmado: !!i.confirmado }));
}

async function enviarPendientes(t, ids, quien) {
    const filas = await all(`SELECT id, descripcion, cantidad FROM turno_repuestos WHERE turno_id = ? AND quitado_en IS NULL AND pedido_enviado_en IS NULL ${ids ? `AND id IN (${ids.map(() => '?').join(',')})` : ''}`,
        ids ? [t.id, ...ids] : [t.id]);
    if (!filas.length) return { enviado: false, motivo: 'No hay repuestos sin pedir.' };
    const r = await correo.enviarPedido({ referencia: t.ot ? `${t.codigo} · OT ${t.ot}` : t.codigo, cliente: t.cliente, patente: t.patente, unidad: t.unidad, items: filas, usuario: quien });
    if (r.enviado) {
        await run(`UPDATE turno_repuestos SET pedido_enviado_en = CURRENT_TIMESTAMP WHERE id IN (${filas.map(() => '?').join(',')})`, filas.map(f => f.id));
        await run(`INSERT INTO turno_eventos (turno_id, tipo, detalle, usuario) VALUES (?, 'pedido_repuestos', ?, ?)`, [t.id, `Pedido enviado por correo (${filas.length})`, quien]);
    }
    return r;
}

async function reenviarPedido(turnoId, usuario) {
    const t = await turnoActivo(turnoId);
    return enviarPendientes(t, null, nombreUsuario(usuario));
}

async function quitarRepuesto(id, usuario) {
    const r = await get(`SELECT id, turno_id, confirmado, quitado_en, descripcion FROM turno_repuestos WHERE id = ?`, [id]);
    if (!r || r.quitado_en) throw fail(404, 'El repuesto no existe.');
    if (r.confirmado) throw fail(409, 'Repuestos ya lo confirmó: desmarcá la confirmación antes de quitarlo.');
    const quien = nombreUsuario(usuario);
    await run(`UPDATE turno_repuestos SET quitado_en = CURRENT_TIMESTAMP, quitado_por = ? WHERE id = ?`, [quien, id]);
    await run(`INSERT INTO turno_eventos (turno_id, tipo, detalle, usuario) VALUES (?, 'repuesto_quitado', ?, ?)`, [r.turno_id, r.descripcion, quien]);
    await sincronizar({ usuario: quien, origen: 'manual', causa: 'Repuesto quitado del turno' });
    return { status: 'Repuesto quitado' };
}

async function confirmarRepuesto(id, { confirmado } = {}, usuario) {
    const r = await get(`SELECT id, turno_id, quitado_en, descripcion FROM turno_repuestos WHERE id = ?`, [id]);
    if (!r || r.quitado_en) throw fail(404, 'El repuesto no existe.');
    const si = confirmado === true || confirmado === 1 || confirmado === '1';
    const quien = nombreUsuario(usuario);
    await run(`UPDATE turno_repuestos SET confirmado = ?, confirmado_en = ${si ? 'CURRENT_TIMESTAMP' : 'NULL'}, confirmado_por = ? WHERE id = ?`, [si ? 1 : 0, si ? quien : '', id]);
    await run(`INSERT INTO turno_eventos (turno_id, tipo, detalle, usuario) VALUES (?, ?, ?, ?)`, [r.turno_id, si ? 'repuesto_confirmado' : 'repuesto_desmarcado', r.descripcion, quien]);
    await sincronizar({ usuario: quien, origen: 'manual', causa: `Repuesto ${si ? 'confirmado' : 'desmarcado'}: ${r.descripcion}`.slice(0, 120) });
    return { status: si ? 'Confirmado' : 'Desmarcado' };
}

async function confirmarTodos(turnoId, { confirmado } = {}, usuario) {
    await turnoActivo(turnoId);
    const filas = await all(`SELECT id FROM turno_repuestos WHERE turno_id = ? AND quitado_en IS NULL`, [turnoId]);
    for (const f of filas) await confirmarRepuesto(f.id, { confirmado }, usuario);
    return { status: 'Listo', cantidad: filas.length };
}

// Vista simple y rápida: un renglón por turno / OT con sus repuestos desplegables y el check sí / no.
async function vistaRepuestos({ q, estado } = {}) {
    const tarjetas = (await reunir()).filter(c => c.rep_total > 0 || (c.requiere_dx && !c.ot_datos));
    const ids = tarjetas.filter(c => c.turno_id && c.rep_total > 0).map(c => c.turno_id);
    const items = ids.length ? await all(`SELECT id, turno_id, descripcion, cantidad, confirmado, confirmado_en, confirmado_por, pedido_enviado_en FROM turno_repuestos WHERE quitado_en IS NULL AND turno_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids) : [];
    const porTurno = new Map();
    for (const i of items) { if (!porTurno.has(i.turno_id)) porTurno.set(i.turno_id, []); porTurno.get(i.turno_id).push({ ...i, confirmado: !!i.confirmado }); }
    const buscar = txt(q).toLowerCase();
    let filas = tarjetas.filter(c => c.rep_total > 0).map(c => ({
        clave: c.clave, turno_id: c.turno_id, codigo_turno: c.codigo_turno, ot: c.ot, cliente: c.cliente, patente: c.patente, unidad: c.unidad,
        fecha_turno: c.fecha_turno, etapa: c.etapa, pendientes: c.rep_pend, total: c.rep_total, items: porTurno.get(c.turno_id) || []
    }));
    if (txt(estado) === 'pendientes') filas = filas.filter(f => f.pendientes > 0);
    if (buscar) filas = filas.filter(f => [f.codigo_turno, f.ot, f.cliente, f.patente, f.unidad, ...f.items.map(i => i.descripcion)].some(v => String(v || '').toLowerCase().includes(buscar)));
    filas.sort((a, b) => (b.pendientes > 0) - (a.pendientes > 0) || String(a.fecha_turno || '').localeCompare(String(b.fecha_turno || '')));
    return filas;
}

// ─── Diagnóstico ──────────────────────────────────────────────────────
async function marcarDiagnostico(turnoId, { hecho, nota } = {}, usuario) {
    const t = await turnoActivo(turnoId);
    const t2 = await get(`SELECT requiere_diagnostico FROM turnos WHERE id = ?`, [turnoId]);
    if (!t2.requiere_diagnostico) throw fail(409, 'Este turno no lleva diagnóstico.');
    const si = hecho === undefined ? true : (hecho === true || hecho === 1 || hecho === '1');
    const quien = nombreUsuario(usuario);
    await run(`UPDATE turnos SET diagnostico_hecho_en = ${si ? 'CURRENT_TIMESTAMP' : 'NULL'}, diagnostico_hecho_por = ?, diagnostico_nota = ? WHERE id = ?`, [si ? quien : '', si ? txt(nota).slice(0, 400) : '', turnoId]);
    await run(`INSERT INTO turno_eventos (turno_id, tipo, detalle, usuario) VALUES (?, ?, ?, ?)`, [turnoId, si ? 'diagnostico_hecho' : 'diagnostico_reabierto', txt(nota).slice(0, 400), quien]);
    await sincronizar({ usuario: quien, origen: 'manual', causa: `Diagnóstico ${si ? 'hecho' : 'reabierto'} · ${t.codigo}` });
    return { status: si ? 'Diagnóstico registrado' : 'Diagnóstico reabierto' };
}

// ─── Facturación y entrega ────────────────────────────────────────────
// Lista de Facturación: toda OT finalizada que no salió de circulación.
//   · Sin controlar: se muestra (para que no "desaparezca") pero todavía no se factura.
//   · Controlada sin factura: "A facturar". Si el cliente no tiene cuenta corriente es URGENTE (alerta): no se puede entregar sin factura.
//   · Con cuenta corriente: se puede entregar y se factura después; sigue en la lista hasta que tenga factura.
//   · Facturada: queda 7 días (o hasta que se entregue y pasen 7 días) y sale.
// LEFT JOIN: una OT cuya patente no está en Unidades (o sin cliente) igual aparece.
async function vistaFacturas({ q, estado, ot } = {}) {
    const filas = await all(`
        SELECT o.ot, o.estado_actual, COALESCE(o.controlada, 0) AS controlada, c.id AS cliente_id, COALESCE(c.nombre, '(sin cliente)') AS cliente, c.cuit, COALESCE(c.cuenta_corriente, 0) AS cuenta_corriente,
               o.patente, COALESCE(u.unidad, '') AS unidad, COALESCE(o.es_garantia, 0) AS es_garantia,
               (SELECT g.numero FROM ot_garantia_claim x JOIN garantia_claims g ON g.id = x.claim_id WHERE x.ot = o.ot) AS claim_numero,
               (SELECT gr.factura_marca FROM garantias_reclamos gr WHERE gr.ot = o.ot) AS factura_marca,
               EXISTS (SELECT 1 FROM ot_arrastre ar WHERE ar.ot = o.ot) AS arrastre,
               f.factura_nro, f.facturada_en, f.facturada_por, f.fecha_factura, f.entregada_en,
               f.fact_mano_obra, f.fact_repuestos, f.fact_cargos_directos, f.fact_descuento, f.monto_neto
        FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id
        LEFT JOIN ot_facturacion f ON f.ot = o.ot
        WHERE o.ot != '0000' AND COALESCE(o.anulada, 0) = 0 AND o.estado_actual = 'Finalizada'
          ${ot ? 'AND o.ot = ?' : `AND (COALESCE(f.factura_nro, '') = ''
               OR f.entregada_en IS NULL OR date(f.entregada_en, '-3 hours') >= date('now', '-3 hours', '-7 days')
               -- garantía con parte facturada al cliente: no sale de la lista hasta que exista la factura a la marca
               OR (COALESCE(o.es_garantia, 0) = 1 AND COALESCE((SELECT gr.factura_marca FROM garantias_reclamos gr WHERE gr.ot = o.ot), '') = ''
                   AND NOT EXISTS (SELECT 1 FROM garantias_reclamos gr WHERE gr.ot = o.ot AND gr.rechazo_en IS NOT NULL)
                   AND NOT EXISTS (SELECT 1 FROM ot_facturas m WHERE m.ot = o.ot AND m.tipo = 'marca' AND m.anulada_en IS NULL)))`}
        ORDER BY o.fecha_cierre DESC`, ot ? [String(ot)] : []);
    const buscar = txt(q).toLowerCase();
    // Montos sin IVA. Si ya se facturó, vale lo que quedó guardado al facturar; si no, lo que tiene la OT hoy.
    const montos = await desglose(filas.map(f => f.ot));
    const extras = await require('./facturas-extra.service').listar(filas.map(f => f.ot));
    const rec = await reclamable.estados(filas.filter(f => f.controlada).map(f => f.ot));
    let r = filas.map(f => {
        const hoy = montos.get(f.ot) || { mano_obra: 0, repuestos: 0, cargos_directos: 0, descuento: 0, total: 0, garantia: { total: 0 } };
        const guardado = f.monto_neto !== null && f.monto_neto !== undefined;
        const m = guardado
            ? { mano_obra: f.fact_mano_obra ?? hoy.mano_obra, repuestos: f.fact_repuestos ?? hoy.repuestos, cargos_directos: f.fact_cargos_directos ?? hoy.cargos_directos, descuento: f.fact_descuento ?? 0, total: f.monto_neto }
            : hoy;
        const { fact_mano_obra, fact_repuestos, fact_cargos_directos, fact_descuento, monto_neto, ...resto } = f;
        const controlada = !!f.controlada, facturada = !!f.factura_nro, cc = !!f.cuenta_corriente, entregada = !!f.entregada_en;
        // etapa: los mismos nombres y colores del tablero de procesos
        const e = rec.get(f.ot) || { reclamable: false, reclamado: false, lleva_reclamo: false };
        const aReclamar = e.reclamable && !facturada;          // PDI / garantía sin trabajos del cliente: se reclama a la marca, no se factura
        const etapa = !controlada ? 'a_controlar' : (facturada || cc || aReclamar ? 'listo' : 'a_facturar');
        return { ...resto, arrastre: !!f.arrastre, controlada, es_garantia: !!f.es_garantia, monto_garantia: hoy.garantia.total, cuenta_corriente: cc, factura_nro: f.factura_nro || '', facturada, entregada, etapa,
                 reclamable: aReclamar, reclamado: aReclamar && e.reclamado, facturas_extra: extras.get(f.ot) || [],
                 // Garantía / PDI (aunque tenga una parte facturada al cliente): el reclamo y la factura a la marca tienen que existir sí o sí.
                 lleva_reclamo: e.lleva_reclamo, reclamo_hecho: e.lleva_reclamo && e.reclamado,
                 claim_rechazado: e.lleva_reclamo && e.rechazado, rechazo_causa: e.lleva_reclamo && e.rechazado ? e.rechazo_causa : '',
                 // Sin factura a la marca solo vale si rechazaron el claim (y queda la causa).
                 falta_factura_marca: e.lleva_reclamo && !e.rechazado && !(extras.get(f.ot) || []).some(x => x.tipo === 'marca') && !f.factura_marca,
                 alerta: controlada && !facturada && !cc && !entregada && !aReclamar && !f.arrastre,         // hay que facturar ahora: sin factura no se entrega
                 monto_mano_obra: m.mano_obra, monto_repuestos: m.repuestos, monto_cargos_directos: m.cargos_directos, monto_descuento: m.descuento, monto_total: m.total };
    });
    // Lo que se reclama a la marca no queda eternamente como «pendiente de facturar»; ya entregado, sale de esta lista a la semana como el resto.
    const haceUnaSemana = Date.now() - 7 * 86400000;
    if (!ot) r = r.filter(f => !(f.reclamable && f.reclamado && f.entregada && f.entregada_en && new Date(String(f.entregada_en).replace(' ', 'T') + 'Z').getTime() < haceUnaSemana));
    // Las de arrastre (facturadas por fuera, se importan más adelante) no aparecen salvo que se pidan o se abra una OT puntual.
    if (txt(estado) === 'arrastre') r = r.filter(f => f.arrastre);
    else if (!ot) r = r.filter(f => !f.arrastre);
    if (txt(estado) === 'pendientes') r = r.filter(f => !f.facturada && !f.reclamable);
    if (buscar) r = r.filter(f => [f.ot, f.cliente, f.cuit, f.factura_nro, f.patente].some(v => String(v || '').toLowerCase().includes(buscar)));
    // Primero lo urgente, después lo que falta facturar, después lo sin controlar, al final lo facturado.
    const peso = (f) => (f.alerta ? 0 : !f.facturada && f.controlada && !f.reclamable ? 1 : !f.facturada && !f.reclamable ? 2 : 3);
    return r.sort((a, b) => peso(a) - peso(b));
}

// Para el punto rojo del menú Facturación: cuántas OT hay que facturar YA (sin cuenta corriente), cuántas faltan en total y cuántas sin controlar.
async function resumenFacturas() {
    const r = await get(`
        SELECT COALESCE(SUM(CASE WHEN COALESCE(o.controlada,0) = 1 AND COALESCE(f.factura_nro,'') = '' AND COALESCE(c.cuenta_corriente,0) = 0 AND f.entregada_en IS NULL THEN 1 ELSE 0 END), 0) AS urgentes,
               COALESCE(SUM(CASE WHEN COALESCE(o.controlada,0) = 1 AND COALESCE(f.factura_nro,'') = '' THEN 1 ELSE 0 END), 0) AS por_facturar,
               COALESCE(SUM(CASE WHEN COALESCE(o.controlada,0) = 0 THEN 1 ELSE 0 END), 0) AS sin_controlar
        FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id LEFT JOIN ot_facturacion f ON f.ot = o.ot
        WHERE o.ot != '0000' AND COALESCE(o.anulada, 0) = 0 AND o.estado_actual = 'Finalizada'
          AND NOT EXISTS (SELECT 1 FROM ot_arrastre ar WHERE ar.ot = o.ot)`);
    // Las de PDI / garantía sin trabajos del cliente no se facturan: no cuentan como «hay que facturar».
    const cand = await all(`
        SELECT o.ot, (COALESCE(c.cuenta_corriente,0) = 0 AND f.entregada_en IS NULL) AS urgente
        FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id LEFT JOIN ot_facturacion f ON f.ot = o.ot
        WHERE o.ot != '0000' AND COALESCE(o.anulada, 0) = 0 AND o.estado_actual = 'Finalizada' AND COALESCE(o.controlada,0) = 1 AND COALESCE(f.factura_nro,'') = ''
          AND NOT EXISTS (SELECT 1 FROM ot_arrastre ar WHERE ar.ot = o.ot)`);
    const rec = await reclamable.estados(cand.map(x => x.ot));
    for (const x of cand) { if (!(rec.get(x.ot) || {}).reclamable) continue; r.por_facturar -= 1; if (x.urgente) r.urgentes -= 1; }
    return r;
}

// Día en que se emitió la factura (AAAA-MM-DD). Si no se indica, hoy; no puede ser futuro.
async function fechaDeFactura(valor) {
    const hoy = (await get(`SELECT date('now', '-3 hours') AS d`)).d;
    const v = txt(valor);
    if (!v) return hoy;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) throw fail(400, 'La fecha de la factura tiene que ser AAAA-MM-DD.');
    if (v > hoy) throw fail(400, 'La fecha de la factura no puede ser futura.');
    return v;
}

async function cargarFactura(ot, { factura_nro, monto_neto, fecha_factura } = {}, usuario) {
    const o = await get(`SELECT ot, controlada, estado_actual, COALESCE(anulada,0) AS anulada FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw fail(404, 'La OT no existe.');
    if (o.anulada) throw fail(409, 'La OT está anulada: no se factura.');
    if (!o.controlada) throw fail(409, 'La OT todavía no fue controlada: no se puede cargar la factura.');
    const nro = txt(factura_nro);
    if (nro.length < 1 || nro.length > 40) throw fail(400, 'Ingresá el número de factura (hasta 40 caracteres).');
    const repetida = await get(`SELECT ot FROM ot_facturacion WHERE factura_nro = ? AND ot != ?`, [nro, ot]);
    // Monto facturado (sin IVA): por defecto el de la OT; si en la factura salió otro importe, se puede indicar.
    const d = (await desglose([ot])).get(ot) || { mano_obra: 0, repuestos: 0, cargos_directos: 0, descuento: 0, total: 0 };
    let neto = d.total;
    if (monto_neto !== undefined && monto_neto !== null && String(monto_neto).trim() !== '') {
        neto = Number(String(monto_neto).replace(',', '.'));
        if (!Number.isFinite(neto) || neto < 0 || neto > 1e10) throw fail(400, 'El monto facturado tiene que ser un número mayor o igual a 0 (sin IVA).');
        neto = Math.round(neto * 100) / 100;
    }
    const fecha = await fechaDeFactura(fecha_factura);
    const quien = nombreUsuario(usuario);
    await run(`INSERT INTO ot_facturacion (ot, factura_nro, facturada_en, facturada_por, fact_mano_obra, fact_repuestos, fact_cargos_directos, fact_descuento, monto_neto, fecha_factura)
               VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(ot) DO UPDATE SET factura_nro = excluded.factura_nro, facturada_en = CURRENT_TIMESTAMP, facturada_por = excluded.facturada_por,
                   fact_mano_obra = excluded.fact_mano_obra, fact_repuestos = excluded.fact_repuestos, fact_cargos_directos = excluded.fact_cargos_directos,
                   fact_descuento = excluded.fact_descuento, monto_neto = excluded.monto_neto, fecha_factura = excluded.fecha_factura`, [ot, nro, quien, d.mano_obra, d.repuestos, d.cargos_directos, d.descuento, neto, fecha]);
    // La factura también queda en la cuenta corriente del cliente (Finanzas). Si por algo no se puede registrar, la carga de la OT no se frena.
    try { if ((await configModulos.leer()).contabilidad_activa) await finanzas.registrarFacturaOt({ ot, factura_nro: nro, neto }, usuario); } catch (e) { console.error('⚠️ finanzas: no se registró la factura de la OT', ot, e.message); }
    await sincronizar({ usuario: quien, origen: 'manual', causa: `Factura ${nro} cargada a la OT ${ot} (${neto} sin IVA)` });
    // Una misma factura puede cubrir varias OT, así que solo se avisa.
    return { status: 'Factura registrada', aviso: repetida ? `Ese número también está cargado en la OT ${repetida.ot}.` : null };
}

async function quitarFactura(ot, usuario) {
    const f = await get(`SELECT factura_nro, entregada_en FROM ot_facturacion WHERE ot = ?`, [ot]);
    if (!f || !f.factura_nro) throw fail(404, 'La OT no tiene factura cargada.');
    if (f.entregada_en) throw fail(409, 'La OT ya fue entregada.');
    if ((await configModulos.leer()).contabilidad_activa) await finanzas.quitarFacturaOt(ot, usuario);   // 409 si ya tiene cobranzas imputadas
    await run(`UPDATE ot_facturacion SET factura_nro = NULL, facturada_en = NULL, facturada_por = '', fact_mano_obra = NULL, fact_repuestos = NULL, fact_cargos_directos = NULL, fact_descuento = NULL, monto_neto = NULL, fecha_factura = NULL WHERE ot = ?`, [ot]);
    await sincronizar({ usuario: nombreUsuario(usuario), origen: 'manual', causa: `Factura quitada de la OT ${ot}` });
    return { status: 'Factura quitada' };
}

async function cuentaCorriente(clienteId, { cuenta_corriente } = {}, usuario) {
    const c = await get(`SELECT id, nombre FROM clientes WHERE id = ?`, [clienteId]);
    if (!c) throw fail(404, 'El cliente no existe.');
    const si = cuenta_corriente === true || cuenta_corriente === 1 || cuenta_corriente === '1';
    await run(`UPDATE clientes SET cuenta_corriente = ? WHERE id = ?`, [si ? 1 : 0, clienteId]);
    // Cambia qué OT del cliente se pueden entregar sin factura: se reacomoda el tablero.
    await sincronizar({ usuario: nombreUsuario(usuario), origen: 'manual', causa: `Cuenta corriente de ${c.nombre}: ${si ? 'sí' : 'no'}` });
    return { status: 'Guardado', cuenta_corriente: si };
}

async function entregar(tarjetaId, usuario) {
    const t = await get(`SELECT id, ot, cerrada_en, etapa FROM tablero_tarjetas WHERE id = ?`, [tarjetaId]);
    if (!t || t.cerrada_en) throw fail(404, 'La tarjeta no existe o ya salió del tablero.');
    await sincronizar({ usuario: 'sistema', causa: 'Antes de entregar' });
    const act = await get(`SELECT etapa, ot FROM tablero_tarjetas WHERE id = ?`, [tarjetaId]);
    if (act.etapa !== 'listo' || !act.ot) throw fail(409, 'Solo se entrega lo que está en "Listo para la entrega": con factura (o con cuenta corriente) y sin pendientes. Sin cuenta corriente, primero hay que cargar la factura.');
    await require('../os/firmas.service').exigirParaEntregar(act.ot, usuario);
    const quien = nombreUsuario(usuario);
    // Con cuenta corriente puede no haber fila de facturación todavía (se factura después): se crea al entregar.
    await run(`INSERT INTO ot_facturacion (ot, entregada_en, entregada_por) VALUES (?, CURRENT_TIMESTAMP, ?)
               ON CONFLICT(ot) DO UPDATE SET entregada_en = CURRENT_TIMESTAMP, entregada_por = excluded.entregada_por`, [act.ot, quien]);
    await sincronizar({ usuario: quien, origen: 'manual', causa: `Entrega de la OT ${act.ot}` });
    return { status: 'Entregada' };
}

// Entregar desde la OT (modal de facturación): busca la tarjeta abierta de esa OT.
async function entregarOt(ot, usuario) {
    await sincronizar({ usuario: 'sistema', causa: 'Antes de entregar' });
    const t = await get(`SELECT id FROM tablero_tarjetas WHERE ot = ? AND cerrada_en IS NULL ORDER BY id DESC LIMIT 1`, [String(ot)]);
    if (!t) throw fail(409, 'La OT no está en el tablero (ya se entregó o no está lista).');
    return entregar(t.id, usuario);
}

module.exports = {
    repuestosDeTurno, fechaDeFactura,
    ETAPAS, decidir, diasHabilesHasta, etapaDeFecha, reunir, sincronizar, tablero, historial,
    cargarRepuestos, reenviarPedido, quitarRepuesto, confirmarRepuesto, confirmarTodos, vistaRepuestos,
    marcarDiagnostico, vistaFacturas, resumenFacturas, entregarOt, cargarFactura, quitarFactura, cuentaCorriente, entregar,
    alFinalizarCambio, iniciarPeriodico, programarSincronizacion
};
