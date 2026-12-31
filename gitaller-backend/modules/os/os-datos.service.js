'use strict';
// Fase 2 · OT extendida y Orden de Cierre.
//  · ver/guardar: datos extendidos de la OT, operaciones (SRT · UT · cargo), datos de la unidad y de garantía.
//  · Toda modificación queda en la bitácora (antes/después, quién, causa). Una OT controlada pide causa; una sellada, habilitación.
//  · documento: arma los datos de la OT de ingreso, el dorso, la Orden de Cierre y el Anexo de garantía, y registra la impresión (copia n.° + sello).
//  · faltantes: lo que una OT con reclamo (garantía, PDI) debe tener cargado para poder cerrarse.
const crypto = require('crypto');
const { run, all, get, withTransaction } = require('../../config/database');
const bitacora = require('../auditoria/bitacora.service');
const sellos = require('./sellos.service');
const reclamable = require('../../services/reclamable');
const plazosSrv = require('./garantia-plazos.service');

const err = (status, msg, extra = {}) => Object.assign(new Error(msg), { status, ...extra });
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const quien = (u) => ({ usuario: u.nombre_completo || u.email, usuario_id: u.id, legajo: u.legajo || '' });
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const TIPOS_DOC = ['ingreso', 'dorso', 'cierre', 'garantia'];

// El código SRT tiene 9 caracteres. Los del manual son números («2954 01 102» ↔ «295401102», se guardan como 4-2-3);
// los hay también con letras («MMPD00093»), que se guardan en mayúsculas y sin espacios.
const claveSrt = (v) => String(v || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const formatoSrt = (v) => {
    const d = claveSrt(v);
    if (!d) return '';
    if (d.length !== 9) throw err(400, `El código SRT tiene que tener 9 caracteres, números o letras (cargaste «${txt(v, 20)}» con ${d.length}).`);
    return /^\d{9}$/.test(d) ? `${d.slice(0, 4)} ${d.slice(4, 6)} ${d.slice(6)}` : d;
};
const fechaOpc = (v, campo) => {
    const t = txt(v, 30);
    if (!t) return null;
    if (!/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?/.test(t) || isNaN(Date.parse(t.replace(' ', 'T')))) throw err(400, `La fecha «${campo}» no es válida.`);
    return t;
};
const entero = (v, campo) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw err(400, `«${campo}» tiene que ser un número mayor o igual a 0.`);
    return Math.round(n);
};
const sino = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
// SQLite guarda CURRENT_TIMESTAMP en UTC: se muestra en hora de Argentina (UTC-3).
const aLocal = (ts) => {
    if (!ts) return null;
    const d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(String(ts)) ? ts : String(ts).replace(' ', 'T') + 'Z');
    if (isNaN(d)) return null;
    return new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
};

async function exigirOt(ot) {
    const o = await get(`SELECT * FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw err(404, 'OT no encontrada.');
    return o;
}

// ─── Lectura ────────────────────────────────────────────────────────────────
async function revisionDe(ot) {
    const { n } = await get(`SELECT COUNT(*) AS n FROM bitacora WHERE entidad = 'orden' AND entidad_id = ? AND accion <> 'OS_IMPRIMIR' AND accion NOT LIKE 'FIRMA!_%' ESCAPE '!'`, [ot]);
    const sello = await sellos.estadoSello(ot);
    return { numero: Math.max(1, n), sellada: !!sello, sello };
}

async function operacionesDe(ot, { conBajas = false } = {}) {
    return all(`SELECT * FROM os_operaciones WHERE ot = ? ${conBajas ? '' : 'AND baja = 0'} ORDER BY orden, id`, [ot]);
}

// Tareas de la OT (las que se le asignan a los mecánicos) con operación SRT que todavía no figuran en las operaciones de la ficha.
// Se ofrecen para traerlas con un clic y, mientras tanto, cuentan como operaciones al revisar lo que falta.
async function tareasConSrt(ot, ops) {
    const vinculadas = new Set((ops || []).filter(x => !x.baja && x.actividad_id).map(x => x.actividad_id));
    const cargadas = new Set((ops || []).filter(x => !x.baja && x.srt).map(x => claveSrt(x.srt)));
    const filas = await all(`SELECT a.id AS actividad_id, a.descripcion, s.codigo AS srt, s.descripcion AS srt_descripcion, s.ut
                             FROM actividades a JOIN srt_operaciones s ON s.id = a.srt_id
                             WHERE a.ot = ? AND COALESCE(a.es_rutina, 0) = 0 ORDER BY a.id`, [ot]);
    return filas.filter(a => !vinculadas.has(a.actividad_id) && !cargadas.has(claveSrt(a.srt)))
        .map(a => ({ actividad_id: a.actividad_id, srt: (() => { try { return formatoSrt(a.srt); } catch (_) { return String(a.srt || ''); } })(), descripcion: a.srt_descripcion || a.descripcion || '', ut: Number(a.ut) || 0 }));
}

async function ver(ot) {
    const o = await exigirOt(ot);
    const datos = (await get(`SELECT * FROM os_datos WHERE ot = ?`, [ot])) || {};
    const est = (await reclamable.estados([ot])).get(ot) || {};
    const unidad = await get(`SELECT u.patente, u.unidad, u.chasis, u.fecha_entrega, u.inicio_garantia, c.nombre AS cliente FROM unidades u LEFT JOIN clientes c ON c.id = u.cliente_id WHERE u.patente = ?`, [o.patente]);
    const ud = (await get(`SELECT * FROM unidades_datos WHERE patente = ?`, [o.patente])) || {};
    const ops = await operacionesDe(ot, { conBajas: true });
    const tareasSrt = await tareasConSrt(ot, ops);
    const garantia = (await get(`SELECT * FROM garantia_datos WHERE ot = ?`, [ot])) || {};
    const piezas = await all(`SELECT c.id AS ot_cargo_id, c.np_referencia, c.descripcion_cargo, c.cantidad_entregada AS cantidad, c.es_garantia,
                                     COALESCE(g.es_causante, 0) AS es_causante, COALESCE(g.retirada_etiqueta, '') AS retirada_etiqueta,
                                     COALESCE(g.retirada_ubicacion, '') AS retirada_ubicacion, g.retirada_fecha
                              FROM ot_cargos c LEFT JOIN garantia_piezas g ON g.ot_cargo_id = c.id
                              WHERE c.ot = ? AND c.estado IN ('parcial','entregado') ORDER BY c.id`, [ot]);
    const sello = await sellos.estadoSello(ot);
    const impresiones = await all(`SELECT tipo, revision, copia_numero, usuario, creado_en FROM documentos_impresos WHERE ot = ? ORDER BY id DESC LIMIT 30`, [ot]);
    const r = {
        ot, lleva_reclamo: !!est.lleva_reclamo, controlada: !!o.controlada, estado: o.estado_actual, sellada: !!sello,
        orden: { kilometraje: o.kilometraje, horas_motor: o.horas_motor, es_retrabajo: !!o.es_retrabajo, es_garantia: !!o.es_garantia, tipo_servicio: o.tipo_servicio },
        datos: { retorno: o.es_retrabajo ? 1 : 0, contrato_mantenimiento: 0, preorden: '', hora_prometida: null, hora_reprogramada: null, falla_cliente: '', fecha_falla: null,
            pmp_verificado: null, pmp_referencia: '', costo_estimado_modo: 'a_presupuestar', costo_estimado_monto: null, presupuesto_nro: '', km_salida: null, prueba_ruta: 0, ...datos },
        unidad: { ...(unidad || {}), van: ud.van || '', concesionario_vendedor: ud.concesionario_vendedor || '', motor: ud.motor || '', anio_tipo: ud.anio_tipo || '', fin_garantia: ud.fin_garantia || null },
        operaciones: ops, tareas_srt: tareasSrt, garantia, piezas, impresiones, revision: await revisionDe(ot)
    };
    r.faltantes = await faltantes(ot, r);
    r.plazos = r.lleva_reclamo ? await plazosSrv.calcularUna(ot) : null;
    return r;
}

// Lo que una OT con reclamo a la marca (garantía, PDI) tiene que tener cargado para cerrarse.
async function faltantes(ot, vista = null) {
    const v = vista || await ver(ot);
    if (!v.lleva_reclamo) return [];
    const f = [];
    if (!txt(v.datos.falla_cliente)) f.push('La falla expresada por el cliente.');
    if (!v.datos.fecha_falla) f.push('La fecha de la falla.');
    if (!(Number(v.orden.kilometraje) > 0) && !(Number(v.orden.horas_motor) > 0)) f.push('Los kilómetros o las horas motor de la unidad.');
    if (!(v.unidad.chasis || '').trim()) f.push('El chasis (VIN) de la unidad.');
    const activas = [...v.operaciones.filter(o => !o.baja), ...(v.tareas_srt || [])];
    if (!activas.length) f.push('Al menos una operación con su código SRT y sus UT.');
    else if (activas.some(o => !o.srt || !(Number(o.ut) > 0))) f.push('Todas las operaciones con código SRT (9 caracteres) y UT.');
    return f;
}

// El cierre (control del jefe) de una OT con reclamo exige lo anterior. Lo usa ordenes.controlar.
async function exigirCompletaParaCerrar(ot) {
    if ((await bitacora.config('garantia_exigir_datos', '1')) !== '1') return;
    const f = await faltantes(ot);
    if (f.length) throw err(409, `La OT ${ot} es una garantía y no se puede cerrar sin la ficha completa. Falta: ${f.join(' ')}`, { faltantes: f });
}

// ─── Escritura ──────────────────────────────────────────────────────────────
// Misma regla que el resto de la API: sellada → habilitación; controlada → causa (428 y el frontend la pide).
async function autorizarCambio(ot, orden, causa) {
    const sello = await sellos.estadoSello(ot);
    if (sello) {
        const h = await sellos.vigente(ot);
        if (!h) throw err(423, `La OT ${ot} está sellada. Para modificarla pedí una habilitación (dos aprobaciones, con causa).`, { sellada: true, ot });
        await sellos.consumir(h.id);
        return h.causa;
    }
    if (orden.controlada && (await bitacora.config('causa_obligatoria_cerradas', '1')) === '1') {
        if (txt(causa).length < 5) throw err(428, `La OT ${ot} ya fue controlada: indicá la causa de la modificación.`, { requiere_causa: true, ot });
        return txt(causa);
    }
    return txt(causa);
}

async function guardar(ot, body, u, { causa = '', ip = '' } = {}) {
    const o = await exigirOt(ot);
    body = body || {};
    const d = body.datos || null, ops = Array.isArray(body.operaciones) ? body.operaciones : null;
    const un = body.unidad || null, ga = body.garantia || null, pz = Array.isArray(body.piezas) ? body.piezas : null;
    if (!d && !ops && !un && !ga && !pz) throw err(400, 'No hay nada para guardar.');

    // Validaciones antes de pedir causa o gastar una habilitación.
    const nuevo = {};
    if (d) {
        if (d.costo_estimado_modo !== undefined && !['a_presupuestar', 'monto'].includes(d.costo_estimado_modo)) throw err(400, 'El costo estimado es «a presupuestar» o un monto.');
        if (d.costo_estimado_modo === 'monto' && !(Number(d.costo_estimado_monto) >= 0)) throw err(400, 'Indicá el monto del costo estimado.');
        for (const k of ['retorno', 'contrato_mantenimiento', 'prueba_ruta']) if (d[k] !== undefined) nuevo[k] = sino(d[k]);
        for (const k of ['preorden', 'pmp_referencia', 'presupuesto_nro']) if (d[k] !== undefined) nuevo[k] = txt(d[k], 80);
        if (d.falla_cliente !== undefined) nuevo.falla_cliente = txt(d.falla_cliente, 1500);
        for (const k of ['hora_prometida', 'hora_reprogramada']) if (d[k] !== undefined) nuevo[k] = fechaOpc(d[k], k);
        if (d.fecha_falla !== undefined) nuevo.fecha_falla = fechaOpc(d.fecha_falla, 'fecha de la falla');
        if (d.pmp_verificado !== undefined) nuevo.pmp_verificado = d.pmp_verificado === null || d.pmp_verificado === '' ? null : sino(d.pmp_verificado);
        if (d.costo_estimado_modo !== undefined) nuevo.costo_estimado_modo = d.costo_estimado_modo;
        if (d.costo_estimado_monto !== undefined) nuevo.costo_estimado_monto = d.costo_estimado_monto === null || d.costo_estimado_monto === '' ? null : r2(d.costo_estimado_monto);
        if (d.km_salida !== undefined) nuevo.km_salida = entero(d.km_salida, 'Km de salida');
        if (d.ot_origen_retorno !== undefined) nuevo.ot_origen_retorno = txt(d.ot_origen_retorno, 30) || null;
    }
    const kilometraje = d && d.kilometraje !== undefined ? entero(d.kilometraje, 'Kilometraje') : undefined;
    const horasMotor = d && d.horas_motor !== undefined ? entero(d.horas_motor, 'Horas motor') : undefined;
    const opsOk = ops ? ops.map((x) => {
        const ut = Number(x.ut);
        if (x.ut !== undefined && x.ut !== '' && (!Number.isFinite(ut) || ut < 0)) throw err(400, 'Las UT de cada operación tienen que ser un número mayor o igual a 0.');
        if (x.cargo !== undefined && !['C', 'G', 'I'].includes(x.cargo)) throw err(400, 'El cargo de la operación es C (cliente), G (garantía) o I (interno).');
        if (x.baja && txt(x.baja_motivo).length < 3) throw err(400, 'Para dar de baja una operación indicá el motivo.');
        return { ...x, srt: x.srt !== undefined ? formatoSrt(x.srt) : undefined, ut: x.ut === undefined || x.ut === '' ? undefined : ut };
    }) : null;
    const unOk = un ? {
        van: un.van !== undefined ? txt(un.van, 40) : undefined, concesionario_vendedor: un.concesionario_vendedor !== undefined ? txt(un.concesionario_vendedor, 80) : undefined,
        motor: un.motor !== undefined ? txt(un.motor, 40) : undefined, anio_tipo: un.anio_tipo !== undefined ? txt(un.anio_tipo, 40) : undefined,
        fin_garantia: un.fin_garantia !== undefined ? fechaOpc(un.fin_garantia, 'fin de garantía') : undefined,
        chasis: un.chasis !== undefined ? txt(un.chasis, 30).toUpperCase() : undefined,
        fecha_entrega: un.fecha_entrega !== undefined ? fechaOpc(un.fecha_entrega, 'fecha de entrega') : undefined
    } : null;
    const gaOk = ga ? {} : null;
    if (ga) {
        for (const k of ['cuenta', 'codigo_averia', 'codigo_inconveniente', 'autorizacion_nro', 'autorizacion_estado']) if (ga[k] !== undefined) gaOk[k] = txt(ga[k], 40);
        for (const k of ['causa', 'correccion']) if (ga[k] !== undefined) gaOk[k] = txt(ga[k], 1500);
        if (ga.autorizacion_monto !== undefined) gaOk.autorizacion_monto = ga.autorizacion_monto === null || ga.autorizacion_monto === '' ? null : r2(ga.autorizacion_monto);
        for (const k of ['fecha_reparacion', 'fecha_pago', 'envio_scrap', 'pieza_enviada', 'pieza_descartada']) if (ga[k] !== undefined) gaOk[k] = fechaOpc(ga[k], k);
    }

    const causaFinal = await autorizarCambio(ot, o, causa);
    const antes = await ver(ot);

    await withTransaction(async () => {
        const quienEs = quien(u).usuario;
        if (Object.keys(nuevo).length) {
            await run(`INSERT OR IGNORE INTO os_datos (ot) VALUES (?)`, [ot]);
            const cols = Object.keys(nuevo);
            await run(`UPDATE os_datos SET ${cols.map(c => `${c} = ?`).join(', ')}, actualizado_en = CURRENT_TIMESTAMP, actualizado_por = ? WHERE ot = ?`, [...cols.map(c => nuevo[c]), quienEs, ot]);
        }
        if (kilometraje !== undefined) await run(`UPDATE ordenes SET kilometraje = ? WHERE ot = ?`, [kilometraje, ot]);
        if (horasMotor !== undefined) {
            await run(`UPDATE ordenes SET horas_motor = ? WHERE ot = ?`, [horasMotor, ot]);
            if (horasMotor) await run(`INSERT INTO unidades_datos (patente, horas_motor_ultima, actualizado_en) VALUES (?, ?, CURRENT_TIMESTAMP)
                                       ON CONFLICT(patente) DO UPDATE SET horas_motor_ultima = excluded.horas_motor_ultima, actualizado_en = CURRENT_TIMESTAMP`, [o.patente, horasMotor]);
        }
        if (opsOk) {
            let orden = (await get(`SELECT COALESCE(MAX(orden), 0) AS m FROM os_operaciones WHERE ot = ?`, [ot])).m;
            for (const x of opsOk) {
                if (x.id) {
                    const ex = await get(`SELECT * FROM os_operaciones WHERE id = ? AND ot = ?`, [x.id, ot]);
                    if (!ex) throw err(404, `La operación ${x.id} no es de esta OT.`);
                    if (x.baja) { await run(`UPDATE os_operaciones SET baja = 1, baja_motivo = ?, baja_por = ?, baja_en = CURRENT_TIMESTAMP WHERE id = ?`, [txt(x.baja_motivo, 200), quienEs, x.id]); continue; }
                    await run(`UPDATE os_operaciones SET requerimiento = ?, diagnostico = ?, srt = ?, descripcion = ?, ut = ?, cargo = ?, actividad_id = ? WHERE id = ?`, [
                        x.requerimiento !== undefined ? txt(x.requerimiento, 400) : ex.requerimiento, x.diagnostico !== undefined ? txt(x.diagnostico, 400) : ex.diagnostico,
                        x.srt !== undefined ? x.srt : ex.srt, x.descripcion !== undefined ? txt(x.descripcion, 300) : ex.descripcion, x.ut !== undefined ? x.ut : ex.ut,
                        x.cargo || ex.cargo, x.actividad_id !== undefined ? (x.actividad_id || null) : ex.actividad_id, x.id]);
                } else {
                    if (x.baja) continue;
                    if (!txt(x.requerimiento) && !txt(x.diagnostico) && !txt(x.srt) && !txt(x.descripcion)) continue;   // fila vacía
                    orden += 1;
                    await run(`INSERT INTO os_operaciones (ot, orden, requerimiento, diagnostico, srt, descripcion, ut, cargo, actividad_id, creado_por) VALUES (?,?,?,?,?,?,?,?,?,?)`, [
                        ot, orden, txt(x.requerimiento, 400), txt(x.diagnostico, 400), x.srt || '', txt(x.descripcion, 300), x.ut || 0, x.cargo || (o.es_garantia ? 'G' : 'C'), x.actividad_id || null, quienEs]);
                }
            }
        }
        if (unOk) {
            const c = Object.entries(unOk).filter(([k, v]) => v !== undefined && k !== 'fecha_entrega' && k !== 'chasis');
            if (c.length) {
                await run(`INSERT OR IGNORE INTO unidades_datos (patente) VALUES (?)`, [o.patente]);
                await run(`UPDATE unidades_datos SET ${c.map(([k]) => `${k} = ?`).join(', ')}, actualizado_en = CURRENT_TIMESTAMP WHERE patente = ?`, [...c.map(([, v]) => v), o.patente]);
            }
            if (unOk.chasis !== undefined) await run(`UPDATE unidades SET chasis = ? WHERE patente = ?`, [unOk.chasis, o.patente]);
            if (unOk.fecha_entrega !== undefined) await run(`UPDATE unidades SET fecha_entrega = ? WHERE patente = ?`, [unOk.fecha_entrega, o.patente]);
        }
        if (gaOk && Object.keys(gaOk).length) {
            await run(`INSERT OR IGNORE INTO garantia_datos (ot) VALUES (?)`, [ot]);
            const cols = Object.keys(gaOk);
            await run(`UPDATE garantia_datos SET ${cols.map(c => `${c} = ?`).join(', ')}, actualizado_en = CURRENT_TIMESTAMP, actualizado_por = ? WHERE ot = ?`, [...cols.map(c => gaOk[c]), quienEs, ot]);
        }
        if (pz) {
            for (const p of pz) {
                const c = await get(`SELECT id FROM ot_cargos WHERE id = ? AND ot = ?`, [p.ot_cargo_id, ot]);
                if (!c) throw err(404, 'Una de las piezas no es de esta OT.');
                await run(`INSERT INTO garantia_piezas (ot_cargo_id, ot, es_causante, retirada_etiqueta, retirada_ubicacion, retirada_fecha) VALUES (?,?,?,?,?,?)
                           ON CONFLICT(ot_cargo_id) DO UPDATE SET es_causante = excluded.es_causante, retirada_etiqueta = excluded.retirada_etiqueta, retirada_ubicacion = excluded.retirada_ubicacion, retirada_fecha = excluded.retirada_fecha`,
                    [p.ot_cargo_id, ot, sino(p.es_causante), txt(p.retirada_etiqueta, 80), txt(p.retirada_ubicacion, 80), fechaOpc(p.retirada_fecha, 'fecha de retiro')]);
            }
        }
    });

    const despues = await ver(ot);
    const resumen = (v) => ({ datos: v.datos, orden: v.orden, unidad: v.unidad, garantia: v.garantia, piezas: v.piezas, operaciones: v.operaciones.map(({ id, srt, descripcion, ut, cargo, baja }) => ({ id, srt, descripcion, ut, cargo, baja })) });
    await bitacora.registrar({ entidad: 'orden', entidad_id: ot, accion: 'OS_EDITAR', antes: resumen(antes), despues: resumen(despues), causa: causaFinal || (o.controlada ? '' : 'Carga de datos de la OT'), ...quien(u), ip, ruta: `/api/cumplimiento/os/${ot}` });
    return despues;
}

// ─── Documentos ─────────────────────────────────────────────────────────────
async function tiemposPorTecnico(actividadId) {
    const filas = await all(`SELECT t.legajo_mecanico AS legajo, COALESCE(l.nombre, t.legajo_mecanico) AS nombre, t.inicio, t.fin FROM tiempos_actividad t
                             LEFT JOIN legajos l ON l.legajo = t.legajo_mecanico WHERE t.actividad_id = ? ORDER BY t.inicio, t.id`, [actividadId]);
    const por = new Map();
    for (const f of filas) {
        const x = por.get(f.legajo) || { legajo: f.legajo, nombre: f.nombre, inicio: f.inicio, fin: null, real_min: 0 };
        if (f.fin) {
            x.fin = f.fin;
            x.real_min += Math.max(0, (new Date(f.fin.replace(' ', 'T') + 'Z') - new Date(f.inicio.replace(' ', 'T') + 'Z')) / 60000);
        }
        por.set(f.legajo, x);
    }
    return [...por.values()].map(x => ({ ...x, inicio: aLocal(x.inicio), fin: aLocal(x.fin), real_min: Math.round(x.real_min) }));
}

async function filasDeTiempos(ot, minutosPorUt) {
    const ops = await operacionesDe(ot);
    const acts = await all(`SELECT a.id, a.descripcion, a.tiempo_estimado, s.codigo AS srt FROM actividades a LEFT JOIN srt_operaciones s ON s.id = a.srt_id
                            WHERE a.ot = ? AND COALESCE(a.es_rutina, 0) = 0 ORDER BY a.id`, [ot]);
    const vinculadas = new Set(ops.filter(x => x.actividad_id).map(x => x.actividad_id));
    // Una operación cargada a mano en la ficha y la tarea del mecánico con ese mismo SRT son la misma operación: se unen (sino se contaba dos veces).
    const clave = (c) => { try { return claveSrt(c); } catch (_) { return String(c || ''); } };
    const unidas = new Map();
    for (const x of ops.filter(o => !o.actividad_id && o.srt)) {
        const a = acts.find(t => !vinculadas.has(t.id) && !unidas.has(t.id) && t.srt && clave(t.srt) === clave(x.srt));
        if (a) { unidas.set(a.id, x.id); }
    }
    const actDe = new Map([...unidas].map(([act, op]) => [op, act]));
    for (const act of unidas.keys()) vinculadas.add(act);
    const base = [
        ...ops.map(x => ({ srt: x.srt, descripcion: x.descripcion || x.diagnostico || x.requerimiento, ut: x.ut, actividad_id: x.actividad_id || actDe.get(x.id) || null })),
        ...acts.filter(a => !vinculadas.has(a.id)).map(a => ({ srt: a.srt || '', descripcion: a.descripcion, ut: r2((a.tiempo_estimado || 0) * 60 / minutosPorUt), actividad_id: a.id }))
    ];
    const filas = [];
    let n = 0;
    for (const b of base) {
        n += 1;
        const refMin = Math.round(b.ut * minutosPorUt);
        const tec = b.actividad_id ? await tiemposPorTecnico(b.actividad_id) : [];
        const real = tec.reduce((s, t) => s + t.real_min, 0);
        if (!tec.length) { filas.push({ n, srt: b.srt, descripcion: b.descripcion, ut: b.ut, ref_min: refMin, tecnico: '', inicio: null, fin: null, real_min: null, dif_min: null }); continue; }
        tec.forEach((t, i) => filas.push({ n, srt: b.srt, descripcion: b.descripcion, ut: i === 0 ? b.ut : null, ref_min: i === 0 ? refMin : null,
            tecnico: t.legajo, tecnico_nombre: t.nombre, inicio: t.inicio, fin: t.fin, real_min: t.real_min, dif_min: i === 0 ? real - refMin : null }));
    }
    const tot = { ut: r2(base.reduce((s, b) => s + (Number(b.ut) || 0), 0)), ref_min: base.reduce((s, b) => s + Math.round(b.ut * minutosPorUt), 0), real_min: filas.reduce((s, f) => s + (f.real_min || 0), 0) };
    tot.dif_min = filas.some(f => f.real_min != null) ? tot.real_min - tot.ref_min : null;
    return { filas, total: tot };
}

// Línea de tiempo del trabajo para la OT impresa: lo que le interesa al cliente y al taller (apertura, asignación, cuándo y en qué trabajó
// cada mecánico, fin de los trabajos, cierre y control). Las correcciones y cambios de datos quedan en la auditoría, no acá.
async function lineaDeTiempo(ot, o, asesor, jefe, filasBitacora) {
    const ev = [];
    const nombreAsesor = asesor ? asesor.nombre : '';
    if (o.fecha_apertura) ev.push({ ts: o.fecha_apertura, evento: 'Apertura de la OT', quien: nombreAsesor, detalle: '' });

    const acts = await all(`SELECT a.id, a.descripcion, a.es_rutina FROM actividades a WHERE a.ot = ? ORDER BY a.id`, [ot]);
    const equipo = await all(`SELECT am.actividad_id, COALESCE(l.nombre, am.legajo_mecanico) AS nombre FROM actividad_mecanicos am LEFT JOIN legajos l ON l.legajo = am.legajo_mecanico
                              WHERE am.actividad_id IN (SELECT id FROM actividades WHERE ot = ?) ORDER BY am.rowid`, [ot]);
    const mecanicosDe = (id) => equipo.filter(e => e.actividad_id === id).map(e => e.nombre).join(', ');
    // Asignación: la hora sale del registro de altas de tareas; si coincide la cantidad se asigna cada hora a su tarea, si no se informa en general.
    const altas = (filasBitacora || []).filter(f => /^POST \/actividades\/orden\//.test(f.accion || '')).slice().reverse();
    const tareas = acts.filter(a => !a.es_rutina);
    if (altas.length && altas.length === tareas.length) {
        altas.forEach((f, i) => ev.push({ ts: f.creado_en, evento: 'Asignación', quien: mecanicosDe(tareas[i].id), detalle: tareas[i].descripcion }));
    } else if (altas.length) {
        ev.push({ ts: altas[0].creado_en, evento: 'Asignación de tareas', quien: [...new Set(equipo.map(e => e.nombre))].join(', '), detalle: tareas.map(t => t.descripcion).join(' · ') });
    }

    const tramos = await all(`SELECT t.inicio, t.fin, a.descripcion, COALESCE(l.nombre, t.legajo_mecanico) AS nombre
                              FROM tiempos_actividad t JOIN actividades a ON a.id = t.actividad_id LEFT JOIN legajos l ON l.legajo = t.legajo_mecanico
                              WHERE a.ot = ? ORDER BY t.inicio, t.id`, [ot]);
    for (const t of tramos) {
        const ini = aLocal(t.inicio), fin = aLocal(t.fin);
        const min = t.fin ? Math.max(0, Math.round((new Date(String(t.fin).replace(' ', 'T') + 'Z') - new Date(String(t.inicio).replace(' ', 'T') + 'Z')) / 60000)) : null;
        ev.push({ ts: t.inicio, evento: 'Trabajo', quien: t.nombre, detalle: `${t.descripcion} · ${ini ? ini.slice(11) : ''} a ${fin ? fin.slice(11) : 'en curso'}${min !== null ? ` (${min} min)` : ''}` });
    }
    const fines = tramos.filter(t => t.fin).map(t => t.fin).sort();
    if (fines.length && !tramos.some(t => !t.fin)) ev.push({ ts: fines[fines.length - 1], evento: 'Fin de los trabajos', quien: '', detalle: '' });

    const control = (filasBitacora || []).find(f => /\/ordenes\/[^/]+\/controlar$/.test(f.accion || ''));
    const ctl = o.controlada ? (o.fecha_cierre || (control && control.creado_en)) : null;
    if (ctl) ev.push({ ts: ctl, evento: 'Control y cierre', quien: jefe ? jefe.nombre : '', detalle: '' });

    return ev.filter(e => aLocal(e.ts)).sort((a, b) => String(a.ts).replace('T', ' ').localeCompare(String(b.ts).replace('T', ' ')))
        .map(e => ({ fecha: aLocal(e.ts), evento: e.evento, quien: e.quien, detalle: e.detalle }));
}

async function documento(ot, tipo, u, { ip = '', registrar = true } = {}) {
    if (!TIPOS_DOC.includes(tipo)) throw err(400, `Tipo de documento inválido. Usá: ${TIPOS_DOC.join(', ')}.`);
    const o = await exigirOt(ot);
    const v = await ver(ot);
    if (tipo === 'garantia' && !v.lleva_reclamo) throw err(409, 'El anexo de garantía se imprime solo en OT de garantía o PDI.');
    const cfg = (await get(`SELECT nombre_taller, slogan, direccion, telefono, cuit, marca_nombre, minutos_por_ut FROM configuracion WHERE id = 1`)) || {};
    const minUt = Number(cfg.minutos_por_ut) > 0 ? Number(cfg.minutos_por_ut) : 6;
    const cli = await get(`SELECT c.nombre, c.cuit, c.domicilio, u.telefono, u.contacto_nombre, u.contacto_apellido FROM unidades u LEFT JOIN clientes c ON c.id = u.cliente_id WHERE u.patente = ?`, [o.patente]) || {};
    const tipos = (await all(`SELECT tipo FROM ot_tipos_servicio WHERE ot = ? ORDER BY orden`, [ot])).map(t => t.tipo);
    const fact = await get(`SELECT factura_nro, entregada_en FROM ot_facturacion WHERE ot = ?`, [ot]) || {};
    const jefe = o.jefe_legajo ? await get(`SELECT legajo, nombre FROM legajos WHERE legajo = ?`, [o.jefe_legajo]) : null;
    const asesor = o.asesor_legajo ? await get(`SELECT legajo, nombre FROM legajos WHERE legajo = ?`, [o.asesor_legajo]) : null;
    const expl = await get(`SELECT causa FROM explicaciones WHERE ot = ?`, [ot]);
    const aportes = await all(`SELECT ap.legajo, COALESCE(l.nombre, ap.legajo) AS nombre, ap.actividades FROM aportes ap LEFT JOIN legajos l ON l.legajo = ap.legajo WHERE ap.ot = ? ORDER BY ap.id`, [ot]);
    const hist = await bitacora.listar({ entidad: 'orden', entidad_id: ot, por_pagina: 200 });
    const historial = await lineaDeTiempo(ot, o, asesor, jefe, hist.filas);
    const piezasUsadas = v.piezas;
    const tiempos = await filasDeTiempos(ot, minUt);
    const prioridad = v.lleva_reclamo || v.datos.retorno ? 'ALTA' : 'NORMAL';

    const datos = {
        ot, tipo, taller: { nombre: cfg.nombre_taller || '', slogan: cfg.slogan || '', direccion: cfg.direccion || '', telefono: cfg.telefono || '', cuit: cfg.cuit || '', marca: cfg.marca_nombre || '' },
        minutos_por_ut: minUt, tipos_servicio: tipos, prioridad, lleva_reclamo: v.lleva_reclamo,
        cliente: { nombre: cli.nombre || '', cuit: cli.cuit || '', domicilio: cli.domicilio || '', telefono: cli.telefono || '', contacto: `${cli.contacto_nombre || ''} ${cli.contacto_apellido || ''}`.trim() },
        unidad: { patente: o.patente, modelo: v.unidad.unidad || '', chasis: v.unidad.chasis || '', motor: v.unidad.motor, van: v.unidad.van, concesionario_vendedor: v.unidad.concesionario_vendedor,
            anio_tipo: v.unidad.anio_tipo, fecha_entrega: v.unidad.fecha_entrega || null, fin_garantia: v.unidad.fin_garantia },
        km_ingreso: o.kilometraje, km_salida: v.datos.km_salida, horas_motor: o.horas_motor,
        datos: v.datos, ingreso: aLocal(o.fecha_apertura), estado: o.estado_actual, entrega: aLocal(fact.entregada_en), factura_nro: fact.factura_nro || '',
        operaciones: v.operaciones.filter(x => !x.baja), tiempos, piezas: piezasUsadas,
        garantia: v.plazos ? { ...v.garantia, fecha_reparacion: v.plazos.fecha_reparacion, fecha_limite_reclamo: v.plazos.limite_reclamo, fecha_pago: v.plazos.fecha_pago, conservar_hasta: v.plazos.conservar_hasta } : v.garantia,
        trabajo: { causa: expl ? expl.causa : '', aportes },
        control: { jefe: jefe ? `${jefe.nombre} (leg. ${jefe.legajo})` : '', controlada: !!o.controlada, fecha_cierre: aLocal(o.fecha_cierre) },
        asesor: asesor ? `${asesor.nombre} (leg. ${asesor.legajo})` : '', historial
    };
    // Sello de integridad: SHA-256 del contenido impreso (si el contenido cambia, el sello cambia).
    const hash = crypto.createHash('sha256').update(JSON.stringify(datos)).digest('hex');
    const { n } = await get(`SELECT COUNT(*) AS n FROM documentos_impresos WHERE ot = ? AND tipo = ?`, [ot, tipo]);
    const copia = n + 1;
    const rev = v.revision;
    // Vista previa (la pantalla donde firma el cliente): no cuenta como copia impresa ni deja registro.
    if (!registrar) return { ...datos, impresion: { tipo, revision: rev.numero, sellada: rev.sellada, copia_numero: copia, hash, codigo_qr: '', vista_previa: true, impreso_en: aLocal(new Date().toISOString()), impreso_por: '', original: copia === 1 } };
    await run(`INSERT INTO documentos_impresos (ot, tipo, revision, copia_numero, hash_doc, usuario) VALUES (?,?,?,?,?,?)`, [ot, tipo, rev.numero, copia, hash, quien(u).usuario]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: ot, accion: 'OS_IMPRIMIR', despues: { tipo, revision: rev.numero, copia, hash }, causa: '', ...quien(u), ip, ruta: `/api/cumplimiento/os/${ot}/documento/${tipo}` });
    return { ...datos, impresion: { tipo, revision: rev.numero, sellada: rev.sellada, copia_numero: copia, hash, codigo_qr: `GIT|${ot}|${tipo}|${copia}|${hash.slice(0, 12)}`, impreso_en: aLocal(new Date().toISOString()), impreso_por: `${quien(u).usuario}${u.legajo ? ` (leg. ${u.legajo})` : ''}`, original: copia === 1 } };
}

// Verificación de una copia impresa: el QR lleva "GIT|OT|tipo|copia|sello" (sello = primeros 12 caracteres del SHA-256).
// Devuelve si esa copia existe tal cual se registró y si la OT cambió después (revisión posterior a la impresa).
async function verificar(codigo) {
    const m = String(codigo || '').trim().match(/^GIT\|([^|]{1,40})\|(ingreso|cierre|garantia)\|(\d{1,6})\|([0-9a-f]{12,64})$/i);
    if (!m) { const e = new Error('El código no es válido. Tiene que ser el texto del QR impreso.'); e.status = 400; throw e; }
    const [, ot, tipo, copia, sello] = m;
    const reg = await get(`SELECT * FROM documentos_impresos WHERE ot = ? AND tipo = ? AND copia_numero = ?`, [ot, tipo.toLowerCase(), Number(copia)]);
    if (!reg || !String(reg.hash_doc).startsWith(sello.toLowerCase())) return { valida: false, ot, tipo: tipo.toLowerCase(), copia: Number(copia), motivo: reg ? 'El sello no coincide con el registrado.' : 'No hay una copia registrada con ese número.' };
    const v = await ver(ot);
    const actual = v.revision ? v.revision.numero : null;
    return {
        valida: true, ot, tipo: reg.tipo, copia: reg.copia_numero, revision: reg.revision, revision_actual: actual,
        vigente: actual === null || reg.revision >= actual, impreso_en: aLocal(reg.creado_en || reg.fecha), impreso_por: reg.usuario
    };
}

module.exports = { ver, guardar, faltantes, exigirCompletaParaCerrar, documento, verificar, formatoSrt };
