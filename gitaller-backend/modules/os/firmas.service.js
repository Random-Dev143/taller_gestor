'use strict';
// Firma del cliente en pantalla táctil. Se firma la OT de apertura (ingreso) y la orden de cierre (entrega; en garantía, la orden de cierre).
// Los presupuestos no se firman. Todo queda en el servidor del taller (nunca en la nube): son datos personales (Ley 25.326).
//
// Regla de vigencia: una firma vale mientras el documento no cambie en lo que importa. Un error de tipeo en un texto NO pide firmar de nuevo;
// sí lo piden un valor distinto (montos, UT, cargo, km, piezas), una actividad nueva o un comentario nuevo.
// Para eso se calcula una «huella» con los valores y con la cantidad de comentarios (no con su redacción).
const crypto = require('crypto');
const { run, all, get } = require('../../config/database');
const bitacora = require('../auditoria/bitacora.service');
const os = require('./os-datos.service');

const fail = (status, msg) => Object.assign(new Error(msg), { status });
const txt = (v) => String(v === undefined || v === null ? '' : v).trim();
const TIPOS = ['ingreso', 'cierre'];
const K = { activo: 'firma_cliente_activo', exigir: 'firma_cliente_exigir', pantallas: 'firma_cliente_pantallas' };
const quien = (u) => (u && (u.nombre_completo || u.email)) || '';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const num = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 1000) / 1000);
const hay = (v) => (txt(v) ? 1 : 0);

async function config() {
    let pantallas = [];
    try { pantallas = JSON.parse(await bitacora.config(K.pantallas, '[]')); } catch (_) { pantallas = []; }
    return { activo: (await bitacora.config(K.activo, '0')) === '1', exigir: (await bitacora.config(K.exigir, '0')) === '1', pantallas: Array.isArray(pantallas) ? pantallas : [] };
}
async function guardarConfig(body = {}, u) {
    const b = body || {};
    if (b.activo !== undefined) await bitacora.setConfig(K.activo, b.activo ? '1' : '0');
    if (b.pantallas !== undefined) {
        const lista = [...new Set((Array.isArray(b.pantallas) ? b.pantallas : []).map((x) => txt(x).slice(0, 30)).filter(Boolean))];
        if (lista.length > 10) throw fail(400, 'Hasta 10 pantallas.');
        await bitacora.setConfig(K.pantallas, JSON.stringify(lista));
    }
    if (b.exigir !== undefined) {
        if (b.exigir && !(b.activo === true || (b.activo === undefined && (await config()).activo))) throw fail(400, 'Para exigir la firma, primero activá la firma del cliente.');
        await bitacora.setConfig(K.exigir, b.exigir ? '1' : '0');
    }
    if (b.activo === false) await bitacora.setConfig(K.exigir, '0');
    const c = await config();
    await bitacora.registrar({ entidad: 'configuracion', entidad_id: 'firma_cliente', accion: 'FIRMA_CONFIG', despues: c, causa: '', usuario: quien(u), usuario_id: u && u.id, legajo: (u && u.legajo) || '' });
    return c;
}

// Huella de lo que el cliente está firmando.
function huellaDe(d) {
    const ops = (d.operaciones || []).map((o) => [txt(o.srt).toUpperCase(), num(o.ut), o.cargo || '', hay(o.requerimiento), hay(o.diagnostico)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const base = {
        tipos: (d.tipos_servicio || []).slice().sort(), patente: d.unidad && d.unidad.patente, km_ingreso: num(d.km_ingreso), horas_motor: num(d.horas_motor),
        operaciones: ops, falla: hay(d.datos && d.datos.falla_cliente)
    };
    if (d.tipo === 'ingreso') {
        base.costo = [d.datos && d.datos.costo_estimado_modo, num(d.datos && d.datos.costo_estimado_monto)];
    } else {
        base.km_salida = num(d.km_salida);
        base.piezas = (d.piezas || []).map((p) => [txt(p.np_referencia).toUpperCase(), num(p.cantidad), p.es_garantia ? 1 : 0, num(p.monto_cargo === undefined ? p.cargo : p.monto_cargo)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        base.tiempos = (d.tiempos || []).length;
        base.causa = hay(d.trabajo && d.trabajo.causa);
        base.aportes = ((d.trabajo && d.trabajo.aportes) || []).length;
        base.factura = txt(d.factura_nro);
    }
    return sha(JSON.stringify(base));
}

async function vista(ot, tipo, u) {
    return os.documento(ot, tipo, u, { registrar: false });
}

async function ultimaFirma(ot, tipo) {
    return get(`SELECT id, estado, huella, firmante_nombre, relacion, motivo, creado_en, registrado_por FROM firmas_cliente WHERE ot = ? AND tipo = ? ORDER BY id DESC LIMIT 1`, [ot, tipo]);
}

// Estado de un documento: sin_firma | pendiente (pedida a la pantalla) | firmada | desactualizada (firmó, pero el documento cambió) | omitida
async function estadoDe(ot, tipo, u) {
    const f = await ultimaFirma(ot, tipo);
    const sol = await get(`SELECT id, creado_en FROM firmas_solicitudes WHERE ot = ? AND tipo = ? AND estado = 'pendiente' ORDER BY id DESC LIMIT 1`, [ot, tipo]);
    let estado = 'sin_firma';
    if (f && f.estado === 'firmada') estado = f.huella === huellaDe(await vista(ot, tipo, u)) ? 'firmada' : 'desactualizada';
    else if (f && f.estado === 'omitida') estado = 'omitida';
    if (sol && estado !== 'firmada') estado = 'pendiente';
    return { tipo, estado, firma: f ? { id: f.id, estado: f.estado, nombre: f.firmante_nombre, relacion: f.relacion, motivo: f.motivo, fecha: f.creado_en, por: f.registrado_por } : null, solicitud_id: sol ? sol.id : null };
}

async function estado(ot, u) {
    const o = await get(`SELECT ot FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) throw fail(404, 'OT no encontrada.');
    return { config: await config(), documentos: [await estadoDe(ot, 'ingreso', u), await estadoDe(ot, 'cierre', u)], faltan_para_entregar: await faltantesParaEntregar(ot, u) };
}

async function solicitar(ot, tipo, body, u) {
    const c = await config();
    if (!c.activo) throw fail(409, 'La firma del cliente no está activada. Se activa en Configuración.');
    if (!TIPOS.includes(tipo)) throw fail(400, 'Se firma la OT de apertura (ingreso) o la orden de cierre.');
    const d = await vista(ot, tipo, u);
    const pantalla = txt((body || {}).pantalla).slice(0, 40);
    // Con varias pantallas hay que decir a cuál va; con una sola (o ninguna cargada) el pedido lo toma cualquiera.
    if (c.pantallas.length >= 2 && !pantalla) throw fail(400, 'Elegí en qué pantalla tiene que firmar el cliente.');
    if (pantalla && c.pantallas.length && !c.pantallas.includes(pantalla)) throw fail(400, 'Esa pantalla no está en la lista de Configuración.');
    // Un solo pedido pendiente por documento: si había uno, se reemplaza.
    await run(`UPDATE firmas_solicitudes SET estado = 'cancelada', cerrado_en = CURRENT_TIMESTAMP WHERE ot = ? AND tipo = ? AND estado = 'pendiente'`, [ot, tipo]);
    const r = await run(`INSERT INTO firmas_solicitudes (ot, tipo, pantalla, huella, hash_doc, creado_por) VALUES (?,?,?,?,?,?)`, [ot, tipo, pantalla, huellaDe(d), d.impresion.hash, quien(u)]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: ot, accion: 'FIRMA_PEDIDA', despues: { tipo, pantalla }, causa: '', usuario: quien(u), usuario_id: u.id, legajo: u.legajo || '' });
    return { status: 'Pedido', solicitud_id: r.lastID };
}

async function cancelar(id, u) {
    const s = await get(`SELECT * FROM firmas_solicitudes WHERE id = ?`, [id]);
    if (!s) throw fail(404, 'El pedido no existe.');
    if (s.estado !== 'pendiente') throw fail(409, 'Ese pedido ya no está pendiente.');
    await run(`UPDATE firmas_solicitudes SET estado = 'cancelada', cerrado_en = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: s.ot, accion: 'FIRMA_CANCELADA', despues: { tipo: s.tipo }, causa: '', usuario: quien(u), usuario_id: u.id, legajo: u.legajo || '' });
    return { status: 'Cancelado' };
}

// Lo que ve la pantalla del cliente: el pedido pendiente más viejo (opcionalmente de esa pantalla).
async function pendiente(pantalla) {
    const p = txt(pantalla);
    const s = await get(`SELECT id, ot, tipo, creado_en FROM firmas_solicitudes WHERE estado = 'pendiente' AND (pantalla = '' OR pantalla = ?) ORDER BY id LIMIT 1`, [p]);
    return s ? { solicitud: s } : { solicitud: null };
}

async function documentoDePedido(id, u) {
    const s = await get(`SELECT * FROM firmas_solicitudes WHERE id = ?`, [id]);
    if (!s || s.estado !== 'pendiente') throw fail(404, 'Ese pedido ya no está disponible.');
    const d = await vista(s.ot, s.tipo, u);
    const c = await get(`SELECT nombre FROM clientes WHERE id = (SELECT cliente_id FROM unidades WHERE patente = ?)`, [d.unidad.patente]);
    return { solicitud: { id: s.id, ot: s.ot, tipo: s.tipo }, documento: d, cliente: (c && c.nombre) || '' };
}

const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

async function firmar(id, body, u, ip = '') {
    const b = body || {};
    const s = await get(`SELECT * FROM firmas_solicitudes WHERE id = ?`, [id]);
    if (!s) throw fail(404, 'El pedido no existe.');
    if (s.estado !== 'pendiente') throw fail(409, 'Ese pedido ya no está pendiente.');
    if (!(b.acepto === true || b.acepto === 1 || b.acepto === 'true')) throw fail(400, 'El cliente tiene que marcar que leyó y acepta.');
    const nombre = txt(b.nombre).slice(0, 120), dni = txt(b.dni).replace(/[^0-9A-Za-z.\- ]/g, '').slice(0, 20);
    const relacion = ['titular', 'autorizado'].includes(b.relacion) ? b.relacion : '';
    if (nombre.length < 3) throw fail(400, 'Falta el nombre y apellido de quien firma.');
    if (dni.replace(/\D/g, '').length < 6) throw fail(400, 'Falta el DNI de quien firma.');
    if (!relacion) throw fail(400, 'Indicá si firma el titular o una persona autorizada.');
    if (!PNG.test(txt(b.png)) || b.png.length > 600000) throw fail(400, 'La firma no es válida. Probá de nuevo.');
    const trazo = Array.isArray(b.trazo) ? b.trazo : [];
    const puntos = trazo.reduce((a, t) => a + (Array.isArray(t) ? t.length : 0), 0);
    if (puntos < 8) throw fail(400, 'La firma es muy corta. Firmá de nuevo.');
    const trazoJson = JSON.stringify(trazo);
    if (trazoJson.length > 400000) throw fail(400, 'La firma es demasiado grande.');
    // El documento tiene que ser el mismo que el cliente tenía en pantalla.
    const d = await vista(s.ot, s.tipo, u);
    const huella = huellaDe(d);
    if (huella !== s.huella) throw fail(409, 'La OT cambió mientras el cliente la leía. Pedí la firma de nuevo.');
    const hashFirma = sha([s.ot, s.tipo, d.impresion.hash, huella, nombre, dni, relacion, sha(b.png), sha(trazoJson)].join('|'));
    const r = await run(`INSERT INTO firmas_cliente (ot, tipo, estado, solicitud_id, hash_doc, huella, firmante_nombre, firmante_dni, relacion, acepto, trazo_json, png, hash_firma, registrado_por, pantalla_usuario, ip)
                         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [s.ot, s.tipo, 'firmada', s.id, d.impresion.hash, huella, nombre, dni, relacion, 1, trazoJson, b.png, hashFirma, s.creado_por, quien(u), String(ip).slice(0, 60)]);
    await run(`UPDATE firmas_solicitudes SET estado = 'firmada', cerrado_en = CURRENT_TIMESTAMP WHERE id = ?`, [s.id]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: s.ot, accion: 'FIRMA_CLIENTE', despues: { tipo: s.tipo, firma: r.lastID, firmante: nombre, relacion, hash_firma: hashFirma }, causa: '', usuario: quien(u), usuario_id: u.id, legajo: u.legajo || '', ip });
    return { status: 'Firmada', firma_id: r.lastID, hash_firma: hashFirma, sello: d.impresion.hash };
}

async function omitir(ot, tipo, body, u) {
    if (!TIPOS.includes(tipo)) throw fail(400, 'Tipo inválido.');
    const motivo = txt((body || {}).motivo);
    if (motivo.length < 5) throw fail(400, 'Contá el motivo por el que esta OT queda sin la firma del cliente.');
    if (!(await get(`SELECT 1 AS x FROM ordenes WHERE ot = ?`, [ot]))) throw fail(404, 'OT no encontrada.');
    const d = await vista(ot, tipo, u);
    await run(`UPDATE firmas_solicitudes SET estado = 'cancelada', cerrado_en = CURRENT_TIMESTAMP WHERE ot = ? AND tipo = ? AND estado = 'pendiente'`, [ot, tipo]);
    const r = await run(`INSERT INTO firmas_cliente (ot, tipo, estado, hash_doc, huella, motivo, registrado_por) VALUES (?,?,?,?,?,?,?)`, [ot, tipo, 'omitida', d.impresion.hash, huellaDe(d), motivo.slice(0, 300), quien(u)]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: ot, accion: 'FIRMA_OMITIDA', despues: { tipo, motivo }, causa: motivo, usuario: quien(u), usuario_id: u.id, legajo: u.legajo || '' });
    return { status: 'Registrado', firma_id: r.lastID };
}

// Para el PDF firmado: la imagen y los datos de la firma vigente.
async function firmaVigente(ot, tipo, u) {
    const f = await get(`SELECT * FROM firmas_cliente WHERE ot = ? AND tipo = ? AND estado = 'firmada' ORDER BY id DESC LIMIT 1`, [ot, tipo]);
    if (!f) throw fail(404, 'Todavía no hay firma de ese documento.');
    return { id: f.id, nombre: f.firmante_nombre, dni: f.firmante_dni, relacion: f.relacion, png: f.png, hash_firma: f.hash_firma, hash_doc: f.hash_doc, fecha: f.creado_en, vigente: f.huella === huellaDe(await vista(ot, tipo, u)) };
}

async function vincularPdf(firmaId, documentoId) {
    await run(`INSERT OR IGNORE INTO firmas_pdf (firma_id, documento_id) VALUES (?, ?)`, [firmaId, documentoId]);
}

// Antes de entregar: si el taller exige la firma, la apertura y el cierre tienen que estar firmados (vigentes) o registrados sin firma con su motivo.
async function faltantesParaEntregar(ot, u) {
    const c = await config();
    if (!c.activo || !c.exigir) return [];
    const faltan = [];
    for (const [tipo, nombre] of [['ingreso', 'la OT de apertura'], ['cierre', 'la orden de cierre']]) {
        const e = await estadoDe(ot, tipo, u);
        if (e.estado !== 'firmada' && e.estado !== 'omitida') faltan.push(nombre + (e.estado === 'desactualizada' ? ' (cambió después de firmar)' : ''));
    }
    return faltan;
}
async function exigirParaEntregar(ot, u) {
    const faltan = await faltantesParaEntregar(ot, u);
    if (faltan.length) throw fail(409, `Falta la firma del cliente en ${faltan.join(' y ')}. Pedila desde la OT, o registrá el motivo si no se puede.`);
}

module.exports = { faltantesParaEntregar, config, guardarConfig, huellaDe, estado, solicitar, cancelar, pendiente, documentoDePedido, firmar, omitir, firmaVigente, vincularPdf, exigirParaEntregar, TIPOS };
