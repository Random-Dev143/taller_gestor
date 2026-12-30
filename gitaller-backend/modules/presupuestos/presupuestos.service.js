'use strict';
// ─── PRESUPUESTOS SIN TURNO ─────────────────────────────────────────
// El cliente pide un presupuesto antes de tener turno u OT. Se arma con renglones (cantidad, detalle,
// precio unitario), clasificados en repuesto / mano de obra / cargo directo. Todo sin IVA.
// Si el cliente aprueba, se genera el turno desde acá (el presupuesto queda vinculado).

const { run, all, get, withTransaction } = require('../../config/database');
const turnosService = require('../turnos/turnos.service');

const ESTADOS = ['solicitado', 'enviado', 'aprobado', 'aprobado_parcial', 'rechazado', 'anulado'];
const TIPOS_ITEM = ['repuesto', 'mano_obra', 'cargo_directo'];
const VALIDEZ_DIAS = 7;

const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => (v === undefined || v === null) ? '' : String(v).trim();
const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || '';
const redondear = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const { aNumeroOCero: num } = require('../../utils/numero');   // entiende «1.690.041,6» y «10000.20»
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const sumarDias = (fecha, dias) => { const d = new Date(`${fecha}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };
const codigoDe = (p) => `${String(p.numero).padStart(8, '0')}-${p.version}`;

async function leerItems(items) {
    if (!Array.isArray(items) || items.length === 0) throw fail(400, 'Cargá al menos un renglón (repuesto, mano de obra o cargo directo).');
    const out = [];
    for (const [i, it] of items.entries()) {
        let detalle = txt(it.detalle);
        const tipo = txt(it.tipo) || 'repuesto';
        if (!TIPOS_ITEM.includes(tipo)) throw fail(400, `Tipo inválido en el renglón ${i + 1}.`);
        const cantidad = num(it.cantidad);
        let precio = it.precio_unitario === undefined || it.precio_unitario === null || it.precio_unitario === '' ? null : num(it.precio_unitario);
        let catalogoId = null;
        if (it.catalogo_id) {
            if (tipo !== 'repuesto') throw fail(400, `Solo un repuesto puede venir del catálogo (renglón ${i + 1}).`);
            const p = await get(`SELECT id, np, descripcion, precio_venta_actual, estado FROM catalogo_repuestos WHERE id = ?`, [Number(it.catalogo_id)]);
            if (!p) throw fail(400, `La pieza del renglón ${i + 1} no existe en el catálogo.`);
            if (p.estado !== 'Activo') throw fail(409, `La pieza ${p.np} está inactiva.`);
            catalogoId = p.id;
            if (!detalle) detalle = `${p.np} ${p.descripcion}`.slice(0, 200);
            if (precio === null) precio = p.precio_venta_actual;
        }
        if (!detalle) throw fail(400, `Falta el detalle del renglón ${i + 1}.`);
        if (!Number.isFinite(cantidad) || cantidad <= 0) throw fail(400, `La cantidad del renglón ${i + 1} tiene que ser mayor a 0.`);
        if (precio === null || !Number.isFinite(precio) || precio < 0) throw fail(400, `El precio del renglón ${i + 1} no es válido.`);
        out.push({ orden: i, tipo, cantidad, detalle, precio_unitario: redondear(precio), importe: redondear(cantidad * precio), catalogo_id: catalogoId });
    }
    return out;
}

function totales(items) {
    const t = { monto_mano_obra: 0, monto_repuestos: 0, monto_cargos_directos: 0 };
    for (const it of items) {
        const k = it.tipo === 'mano_obra' ? 'monto_mano_obra' : it.tipo === 'repuesto' ? 'monto_repuestos' : 'monto_cargos_directos';
        t[k] = redondear(t[k] + it.importe);
    }
    t.monto_total = redondear(t.monto_mano_obra + t.monto_repuestos + t.monto_cargos_directos);
    return t;
}

function leerCabecera(b) {
    const cliente = txt(b.cliente).toUpperCase();
    if (!cliente) throw fail(400, 'Falta el cliente.');
    const fecha = txt(b.fecha) || hoyAR();
    if (!esFecha(fecha)) throw fail(400, 'La fecha del presupuesto no es válida.');
    const valido = txt(b.valido_hasta) || sumarDias(fecha, VALIDEZ_DIAS);
    if (!esFecha(valido)) throw fail(400, 'La fecha de validez no es válida.');
    const cond = txt(b.cond_venta) || 'contado';
    if (!['contado', 'cta_cte'].includes(cond)) throw fail(400, 'Condición de venta inválida (contado o cuenta corriente).');
    return {
        fecha, valido_hasta: valido, cliente, cond_venta: cond,
        cuit: txt(b.cuit), domicilio: txt(b.domicilio), contacto_nombre: txt(b.contacto_nombre), telefono: txt(b.telefono), correo: txt(b.correo),
        unidad: txt(b.unidad), chasis: txt(b.chasis), patente: txt(b.patente).replace(/[^a-zA-Z0-9-]/g, '').toUpperCase(),
        descripcion: txt(b.descripcion), ing_brutos: txt(b.ing_brutos), nota: txt(b.nota), medio: txt(b.medio),
        ot: txt(b.ot)
    };
}

const normPatente = (p) => txt(p).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

// Si el cliente (y la unidad) no existen en la base, se crean con lo ingresado; si existen, solo se completan los datos vacíos.
// La OT asociada tiene que existir y ser de la misma unidad que el presupuesto (si ambos tienen patente).
async function validarOt(ot, patente) {
    if (!ot) return null;
    const o = await get(`SELECT ot, patente FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw fail(404, `La OT ${ot} no existe.`);
    const pp = normPatente(patente);
    if (pp && normPatente(o.patente) !== pp) throw fail(409, `La OT ${ot} es de la unidad ${o.patente}, no de ${pp}. Revisá el número de OT o la patente.`);
    return o.ot;
}

async function asegurarClienteYUnidad(c) {
    let cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [c.cliente]);
    let creado = false;
    if (!cli) {
        const r = await run(`INSERT INTO clientes (nombre, telefono, correo, cuit, domicilio, ing_brutos, cond_venta) VALUES (?, ?, ?, ?, ?, ?, ?)`, [c.cliente, c.telefono, c.correo, c.cuit, c.domicilio, c.ing_brutos, c.cond_venta]);
        cli = { id: r.lastID }; creado = true;
    } else {
        await run(`UPDATE clientes SET telefono = CASE WHEN COALESCE(telefono, '') = '' THEN ? ELSE telefono END,
                                       correo = CASE WHEN COALESCE(correo, '') = '' THEN ? ELSE correo END,
                                       cuit = CASE WHEN COALESCE(cuit, '') = '' THEN ? ELSE cuit END,
                                       domicilio = CASE WHEN COALESCE(domicilio, '') = '' THEN ? ELSE domicilio END,
                                       ing_brutos = CASE WHEN COALESCE(ing_brutos, '') = '' THEN ? ELSE ing_brutos END,
                                       cond_venta = CASE WHEN COALESCE(cond_venta, '') = '' THEN ? ELSE cond_venta END WHERE id = ?`,
            [c.telefono, c.correo, c.cuit, c.domicilio, c.ing_brutos, c.cond_venta, cli.id]);
    }
    const pat = normPatente(c.patente);
    let unidadCreada = false;
    if (pat && c.unidad) {
        const u = await get(`SELECT id FROM unidades WHERE patente = ?`, [pat]);
        if (!u) {
            await run(`INSERT INTO unidades (patente, cliente_id, unidad, telefono, correo, contacto_nombre, chasis) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [pat, cli.id, c.unidad, c.telefono, c.correo, c.contacto_nombre, c.chasis]);
            unidadCreada = true;
        } else {
            await run(`UPDATE unidades SET chasis = CASE WHEN COALESCE(chasis, '') = '' THEN ? ELSE chasis END,
                                           contacto_nombre = CASE WHEN COALESCE(contacto_nombre, '') = '' THEN ? ELSE contacto_nombre END,
                                           telefono = CASE WHEN COALESCE(telefono, '') = '' THEN ? ELSE telefono END,
                                           correo = CASE WHEN COALESCE(correo, '') = '' THEN ? ELSE correo END WHERE id = ?`, [c.chasis, c.contacto_nombre, c.telefono, c.correo, u.id]);
        }
    }
    return { cliente_creado: creado, unidad_creada: unidadCreada };
}

const norm = (v) => txt(v).toUpperCase().replace(/\s+/g, ' ');

// Buscador del formulario: por nombre o CUIT del cliente, o por patente de alguna de sus unidades.
async function buscarClientes(q) {
    const b = txt(q);
    if (b.length < 2) return [];
    const like = `%${b.toUpperCase()}%`, likePat = `%${normPatente(b) || '\u0000'}%`;
    const clientes = await all(`SELECT DISTINCT c.id, c.nombre, c.cuit, c.telefono, c.correo, c.domicilio, c.ing_brutos, c.cond_venta FROM clientes c
                                LEFT JOIN unidades u ON u.cliente_id = c.id
                                WHERE c.nombre LIKE ? OR c.cuit LIKE ? OR u.patente LIKE ? ORDER BY c.nombre LIMIT 8`, [like, like, likePat]);
    for (const c of clientes) {
        const unidades = await all(`SELECT patente, unidad, chasis, contacto_nombre, telefono, correo FROM unidades WHERE cliente_id = ? ORDER BY id DESC LIMIT 50`, [c.id]);
        // Los datos de contacto están cargados por unidad (la base vieja no tiene tabla de personas): se completa con lo que
        // tenga el mismo contacto en otras unidades del cliente y, si no, con lo más reciente del cliente.
        const completar = (u) => {
            const mismo = unidades.filter(o => o !== u && u.contacto_nombre && norm(o.contacto_nombre) === norm(u.contacto_nombre));
            const primero = (campo) => txt(u[campo]) || txt(mismo.map(o => o[campo]).find(v => txt(v))) || txt(c[campo]);
            return { ...u, telefono: primero('telefono'), correo: primero('correo') };
        };
        const completas = unidades.map(completar);
        const conContacto = completas.find(u => txt(u.contacto_nombre)) || completas[0] || {};
        c.contacto_nombre = txt(conContacto.contacto_nombre);
        c.telefono = txt(c.telefono) || txt(conContacto.telefono) || txt(completas.map(u => u.telefono).find(Boolean));
        c.correo = txt(c.correo) || txt(conContacto.correo) || txt(completas.map(u => u.correo).find(Boolean));
        c.unidades = completas.slice(0, 20);
    }
    return clientes;
}

const evento = (id, tipo, detalle, usuario) =>
    run(`INSERT INTO presupuesto_eventos (presupuesto_id, tipo, detalle, usuario) VALUES (?, ?, ?, ?)`, [id, tipo, detalle || '', usuario || '']);

async function guardarItems(id, items) {
    await run(`DELETE FROM presupuesto_items WHERE presupuesto_id = ?`, [id]);
    for (const it of items) {
        await run(`INSERT INTO presupuesto_items (presupuesto_id, orden, tipo, cantidad, detalle, precio_unitario, importe, catalogo_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, it.orden, it.tipo, it.cantidad, it.detalle, it.precio_unitario, it.importe, it.catalogo_id || null]);
    }
}

async function crear(body, usuario, { numero = null, version = 1 } = {}) {
    const c = leerCabecera(body);
    const items = await leerItems(body.items);
    const t = totales(items);
    const asesor = txt(body.asesor_legajo) || (usuario && usuario.legajo) || null;
    c.ot = await validarOt(c.ot, c.patente);
    return withTransaction(async () => {
        const alta = await asegurarClienteYUnidad(c);
        const n = numero ?? ((await get(`SELECT COALESCE(MAX(numero), 0) AS n FROM presupuestos`)).n + 1);
        const r = await run(
            `INSERT INTO presupuestos (numero, version, estado, fecha, valido_hasta, cliente, cuit, domicilio, contacto_nombre, telefono, correo, unidad, chasis, patente,
                descripcion, cond_venta, ing_brutos, nota, medio, monto_mano_obra, monto_repuestos, monto_cargos_directos, monto_total, asesor_legajo, creado_por, ot)
             VALUES (?, ?, 'solicitado', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [n, version, c.fecha, c.valido_hasta, c.cliente, c.cuit, c.domicilio, c.contacto_nombre, c.telefono, c.correo, c.unidad, c.chasis, c.patente,
             c.descripcion, c.cond_venta, c.ing_brutos, c.nota, c.medio, t.monto_mano_obra, t.monto_repuestos, t.monto_cargos_directos, t.monto_total, asesor, nombreUsuario(usuario), c.ot || null]);
        await guardarItems(r.lastID, items);
        await evento(r.lastID, 'creado', version > 1 ? `Nueva versión (${n}-${version}).` : 'Presupuesto cargado.', nombreUsuario(usuario));
        return { status: 'Presupuesto creado', id: r.lastID, codigo: codigoDe({ numero: n, version }), monto_total: t.monto_total, ...alta };
    });
}

async function obtener(id) {
    const p = await get(`SELECT p.*, t.codigo AS turno_codigo, t.fecha_hora AS turno_fecha, t.ot AS turno_ot
                           FROM presupuestos p LEFT JOIN turnos t ON t.id = p.turno_id WHERE p.id = ?`, [id]);
    if (!p) throw fail(404, 'Presupuesto no encontrado.');
    p.codigo = codigoDe(p);
    p.items = await all(`SELECT i.id, i.orden, i.tipo, i.cantidad, i.detalle, i.precio_unitario, i.importe, i.catalogo_id, i.cargo_id, c.np, c.stock_actual FROM presupuesto_items i LEFT JOIN catalogo_repuestos c ON c.id = i.catalogo_id WHERE i.presupuesto_id = ? ORDER BY i.orden, i.id`, [id]);
    p.eventos = await all(`SELECT id, tipo, detalle, usuario, ts FROM presupuesto_eventos WHERE presupuesto_id = ? ORDER BY ts, id`, [id]);
    p.versiones = await all(`SELECT id, version, estado, monto_total FROM presupuestos WHERE numero = ? ORDER BY version`, [p.numero]);
    p.vencido = ['solicitado', 'enviado'].includes(p.estado) && !!p.valido_hasta && p.valido_hasta < hoyAR();
    return p;
}

async function listar({ estado, q, desde, hasta, ultimas = true } = {}) {
    const w = [], a = [];
    if (estado && ESTADOS.includes(estado)) { w.push('p.estado = ?'); a.push(estado); }
    if (desde && esFecha(desde)) { w.push('p.fecha >= ?'); a.push(desde); }
    if (hasta && esFecha(hasta)) { w.push('p.fecha <= ?'); a.push(hasta); }
    const busq = txt(q);
    if (busq) {
        const like = `%${busq}%`;
        w.push(`(p.cliente LIKE ? OR p.patente LIKE ? OR p.descripcion LIKE ? OR p.cuit LIKE ? OR printf('%08d', p.numero) LIKE ?)`);
        a.push(like, like, like, like, like);
    }
    // Por defecto solo la última versión de cada presupuesto.
    if (ultimas) w.push('p.version = (SELECT MAX(version) FROM presupuestos x WHERE x.numero = p.numero)');
    const filas = await all(`SELECT p.id, p.numero, p.version, p.estado, p.fecha, p.valido_hasta, p.cliente, p.patente, p.unidad, p.descripcion, p.monto_mano_obra,
                                    p.monto_repuestos, p.monto_cargos_directos, p.monto_total, p.monto_aprobado, p.turno_id, t.codigo AS turno_codigo
                             FROM presupuestos p LEFT JOIN turnos t ON t.id = p.turno_id
                             ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.fecha DESC, p.numero DESC, p.version DESC LIMIT 500`, a);
    const hoy = hoyAR();
    return filas.map(p => ({ ...p, codigo: codigoDe(p), vencido: ['solicitado', 'enviado'].includes(p.estado) && !!p.valido_hasta && p.valido_hasta < hoy }));
}

async function resumen() {
    const filas = await all(`SELECT estado, COUNT(*) AS n, COALESCE(SUM(monto_total), 0) AS monto FROM presupuestos p
                              WHERE version = (SELECT MAX(version) FROM presupuestos x WHERE x.numero = p.numero) GROUP BY estado`);
    const r = {}; for (const e of ESTADOS) r[e] = { n: 0, monto: 0 };
    for (const f of filas) r[f.estado] = { n: f.n, monto: redondear(f.monto) };
    return r;
}

async function actualizar(id, body, usuario) {
    const p = await obtener(id);
    if (['aprobado', 'aprobado_parcial', 'rechazado', 'anulado'].includes(p.estado)) {
        throw fail(409, 'Este presupuesto ya está cerrado. Si cambia algo, creá una nueva versión.');
    }
    const c = leerCabecera({ ...p, ...body });
    const items = await leerItems(body.items ?? p.items);
    const t = totales(items);
    c.ot = await validarOt(c.ot, c.patente);
    await withTransaction(async () => {
        await asegurarClienteYUnidad(c);
        await run(`UPDATE presupuestos SET fecha=?, valido_hasta=?, cliente=?, cuit=?, domicilio=?, contacto_nombre=?, telefono=?, correo=?, unidad=?, chasis=?, patente=?,
                descripcion=?, cond_venta=?, ing_brutos=?, nota=?, medio=?, monto_mano_obra=?, monto_repuestos=?, monto_cargos_directos=?, monto_total=?, ot=?, actualizado_en=CURRENT_TIMESTAMP WHERE id=?`,
            [c.fecha, c.valido_hasta, c.cliente, c.cuit, c.domicilio, c.contacto_nombre, c.telefono, c.correo, c.unidad, c.chasis, c.patente,
             c.descripcion, c.cond_venta, c.ing_brutos, c.nota, c.medio, t.monto_mano_obra, t.monto_repuestos, t.monto_cargos_directos, t.monto_total, c.ot || null, id]);
        await guardarItems(id, items);
        await evento(id, 'editado', `Presupuesto modificado (total ${t.monto_total} sin IVA).`, nombreUsuario(usuario));
    });
    return { status: 'Presupuesto actualizado', id, monto_total: t.monto_total };
}

// Copia el presupuesto como versión siguiente (ampliación o cambio). La versión anterior queda como estaba.
async function nuevaVersion(id, usuario) {
    const p = await obtener(id);
    const ultima = (await get(`SELECT MAX(version) AS v FROM presupuestos WHERE numero = ?`, [p.numero])).v;
    if (p.version !== ultima) throw fail(409, 'Solo se puede crear una versión a partir de la última.');
    const r = await crear({ ...p, fecha: hoyAR(), valido_hasta: '', items: p.items }, usuario, { numero: p.numero, version: ultima + 1 });
    return r;
}

async function cambiarEstado(id, body, usuario) {
    const p = await obtener(id);
    const estado = txt(body.estado);
    if (!ESTADOS.includes(estado) || estado === 'solicitado') throw fail(400, 'Estado inválido.');
    if (p.estado === 'anulado') throw fail(409, 'El presupuesto está anulado.');
    if (estado === p.estado) return { status: 'Sin cambios', id, estado };
    let montoAprobado = null;
    if (estado === 'aprobado') montoAprobado = p.monto_total;
    if (estado === 'aprobado_parcial') {
        montoAprobado = num(body.monto_aprobado);
        if (!Number.isFinite(montoAprobado) || montoAprobado <= 0 || montoAprobado > p.monto_total) throw fail(400, 'Indicá cuánto aprobó el cliente (sin IVA, mayor a 0 y hasta el total).');
    }
    const motivo = txt(body.motivo);
    if (['rechazado', 'anulado'].includes(estado) && !motivo) throw fail(400, 'Indicá el motivo.');
    await run(`UPDATE presupuestos SET estado = ?, monto_aprobado = ?, motivo_cierre = ?,
                 enviado_en = CASE WHEN ? = 'enviado' THEN CURRENT_TIMESTAMP ELSE enviado_en END,
                 respondido_en = CASE WHEN ? IN ('aprobado','aprobado_parcial','rechazado') THEN CURRENT_TIMESTAMP ELSE respondido_en END,
                 actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`, [estado, montoAprobado, motivo, estado, estado, id]);
    await evento(id, 'estado', `${p.estado} → ${estado}${motivo ? `: ${motivo}` : ''}${estado === 'aprobado_parcial' ? ` (${montoAprobado} sin IVA)` : ''}`, nombreUsuario(usuario));
    await sincronizarDocumento(id);
    return { status: 'Estado actualizado', id, estado };
}

// El PDF guardado en el legajo refleja cómo respondió el cliente (pendiente / aprobado / aprobado parcial / rechazado) y por cuánto.
async function sincronizarDocumento(id) {
    const p = await get(`SELECT estado, monto_total, monto_aprobado, documento_id FROM presupuestos WHERE id = ?`, [id]);
    if (!p || !p.documento_id) return;
    const est = { aprobado: 'aprobado', aprobado_parcial: 'aprobado_parcial', rechazado: 'rechazado' }[p.estado] || 'pendiente';
    const monto = p.estado === 'aprobado' ? p.monto_total : p.estado === 'aprobado_parcial' ? p.monto_aprobado : p.monto_total;
    await run(`UPDATE ot_documentos SET estado_presupuesto = ?, monto = ?, estado_actualizado_en = CURRENT_TIMESTAMP WHERE id = ? AND borrado_en IS NULL`, [est, monto, p.documento_id]);
}

// Asocia el presupuesto a una OT y, si viene el PDF, lo guarda en el legajo de la OT (y por lo tanto de la unidad) sin pasos manuales.
// Si la OT ya tenía un presupuesto cargado, el nuevo entra como revisión (versión siguiente) con el número del presupuesto como motivo.
async function guardarEnLegajo(id, body, archivo, usuario) {
    const docs = require('../turnos/documentos.service');
    const p = await obtener(id);
    if (p.estado === 'anulado') throw fail(409, 'El presupuesto está anulado.');
    const ot = await validarOt(txt(body.ot) || p.ot, p.patente);
    if (!ot) throw fail(400, 'Indicá el número de la OT.');
    let documentoId = null;
    if (archivo) {
        const previos = (await get(`SELECT COUNT(*) AS n FROM ot_documentos WHERE ot = ? AND tipo = 'presupuesto' AND borrado_en IS NULL`, [ot])).n;
        const r = await docs.subir(ot, archivo, {
            tipo: 'presupuesto', monto: p.monto_total, es_revision: previos > 0,
            revision_motivo: `Presupuesto ${p.codigo}`
        }, usuario);
        documentoId = r.id;
    }
    await run(`UPDATE presupuestos SET ot = ?, documento_id = COALESCE(?, documento_id), actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`, [ot, documentoId, id]);
    await sincronizarDocumento(id);
    await evento(id, 'ot', documentoId ? `Asociado a la OT ${ot}; PDF guardado en el legajo.` : `Asociado a la OT ${ot}.`, nombreUsuario(usuario));
    return { status: documentoId ? 'PDF guardado en el legajo' : 'Presupuesto asociado a la OT', id, ot, documento_id: documentoId };
}

// Genera el turno con los datos del presupuesto aprobado y los deja vinculados.
async function generarTurno(id, body, usuario) {
    const p = await obtener(id);
    if (p.turno_id) throw fail(409, 'Este presupuesto ya tiene un turno.');
    if (!['aprobado', 'aprobado_parcial'].includes(p.estado)) throw fail(409, 'Primero registrá que el cliente aprobó el presupuesto.');
    if (!p.patente || !p.unidad) throw fail(400, 'Para generar el turno el presupuesto necesita patente y unidad.');
    const r = await turnosService.crear({
        fecha_hora: body.fecha_hora, tipo: 'normal', cliente: p.cliente, patente: p.patente, unidad: p.unidad, chasis: p.chasis,
        contacto_nombre: p.contacto_nombre, telefono: p.telefono, correo: p.correo,
        motivo: `${p.descripcion || 'Según presupuesto'} (presupuesto ${p.codigo})`.slice(0, 500),
        horas_estimadas: body.horas_estimadas, asesor_legajo: p.asesor_legajo
    }, usuario);
    await run(`UPDATE presupuestos SET turno_id = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`, [r.id, id]);
    // Los repuestos del presupuesto quedan en la lista del turno, para que repuestos los prepare antes de que llegue la unidad.
    for (const it of p.items.filter((x) => x.tipo === 'repuesto')) {
        await run(`INSERT INTO turno_repuestos (turno_id, descripcion, cantidad, creado_por) VALUES (?, ?, ?, ?)`, [r.id, it.detalle.slice(0, 200), it.cantidad, nombreUsuario(usuario)]);
    }
    await evento(id, 'turno', `Turno generado (id ${r.id}).`, nombreUsuario(usuario));
    return { status: 'Turno generado', id, turno_id: r.id };
}

// Cuando el turno ya tiene OT: los repuestos del presupuesto pasan a la OT como pedidos (los del catálogo con su código; los escritos
// a mano "en criollo", para que repuestos les ponga el código). Cada renglón se pasa una sola vez. El precio lo fija el catálogo al entregar.
async function pasarARepuestosOT(id, body, usuario) {
    const rep = require('../repuestos/repuestos.service');
    const p = await obtener(id);
    if (!['aprobado', 'aprobado_parcial'].includes(p.estado)) throw fail(409, 'Primero registrá que el cliente aprobó el presupuesto.');
    const ot = txt(body.ot) || p.ot || p.turno_ot;
    if (!ot) throw fail(409, 'El presupuesto todavía no tiene OT: abrí la OT del turno o indicá el número.');
    const pendientes = p.items.filter((x) => x.tipo === 'repuesto' && !x.cargo_id);
    if (!pendientes.length) throw fail(409, 'No quedan repuestos por pasar a la OT.');
    const pasados = [];
    for (const it of pendientes) {
        const c = await rep.solicitar(ot, it.catalogo_id
            ? { tipo_cargo: 'Catalogo', catalogo_id: it.catalogo_id, cantidad: it.cantidad, nota: `Presupuesto ${p.codigo}` }
            : { tipo_cargo: 'Catalogo', sin_codigo: true, descripcion_cargo: it.detalle, cantidad: it.cantidad, nota: `Presupuesto ${p.codigo}` }, usuario);
        await run(`UPDATE presupuesto_items SET cargo_id = ? WHERE id = ?`, [c.id, it.id]);
        pasados.push({ item_id: it.id, cargo_id: c.id });
    }
    await evento(id, 'ot', `${pasados.length} repuesto(s) pasado(s) a la OT ${ot}.`, nombreUsuario(usuario));
    return { status: 'Repuestos pasados a la OT', ot, pasados };
}

module.exports = { guardarEnLegajo, pasarARepuestosOT, buscarClientes, crear, obtener, listar, resumen, actualizar, nuevaVersion, cambiarEstado, generarTurno, ESTADOS, TIPOS_ITEM };
