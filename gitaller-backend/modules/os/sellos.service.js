'use strict';
// Sellado de la OT y habilitación de modificación con DOS personas distintas (Fase 1).
//  · Sella el jefe de taller (os_sellar) una OT finalizada y controlada.
//  · Modificar una OT sellada exige una habilitación: la pide cualquiera con causa, y la aprueban dos personas
//    distintas, cada una con SU contraseña (una con os_habilitar_a, otra con os_habilitar_b). Dura N minutos
//    (cumplimiento_config.habilitacion_minutos, 30 por defecto) y se usa una sola vez (habilitacion_usos).
const bcrypt = require('bcryptjs');
const { run, all, get } = require('../../config/database');
const bitacora = require('../auditoria/bitacora.service');

const err = (status, msg) => Object.assign(new Error(msg), { status });
const ahora = () => new Date().toISOString();
const quien = (u) => ({ usuario: u.nombre_completo || u.email, usuario_id: u.id, legajo: u.legajo || '' });

async function estadoSello(ot) {
    return (await get('SELECT * FROM os_sellos WHERE ot = ?', [ot])) || null;
}

async function sellar(ot, u, ip = '') {
    const o = await get('SELECT ot, estado_actual, controlada FROM ordenes WHERE ot = ?', [ot]);
    if (!o) throw err(404, 'OT no encontrada.');
    if (o.estado_actual !== 'Finalizada' || !o.controlada) throw err(400, 'Solo se puede sellar una OT finalizada y controlada por el jefe.');
    if (await estadoSello(ot)) throw err(409, 'La OT ya está sellada.');
    await run('INSERT INTO os_sellos (ot, sellada_en, sellada_por, sellada_por_id) VALUES (?, ?, ?, ?)', [ot, ahora(), u.nombre_completo || u.email, u.id]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: ot, accion: 'SELLAR', despues: { sellada: true }, ...quien(u), ip, ruta: `/api/cumplimiento/os/${ot}/sellar` });
    return estadoSello(ot);
}

async function vencerVencidas() {
    await run(`UPDATE os_habilitaciones SET estado = 'vencida' WHERE estado = 'habilitada' AND vence_en < ?`, [ahora()]);
}

async function solicitar(ot, causa, u, ip = '') {
    if (!(await estadoSello(ot))) throw err(400, 'La OT no está sellada: no hace falta habilitación.');
    if (!causa || String(causa).trim().length < 10) throw err(400, 'Indicá la causa de la modificación (mínimo 10 caracteres).');
    await vencerVencidas();
    const abierta = await get(`SELECT id FROM os_habilitaciones WHERE ot = ? AND estado IN ('pendiente','habilitada')`, [ot]);
    if (abierta) throw err(409, 'Ya hay una habilitación abierta para esta OT.');
    const r = await run(`INSERT INTO os_habilitaciones (ot, causa, solicitante, solicitante_id, creada_en) VALUES (?, ?, ?, ?, ?)`,
        [ot, String(causa).trim(), u.nombre_completo || u.email, u.id, ahora()]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: ot, accion: 'HABILITACION_PEDIDA', despues: { habilitacion: r.lastID }, causa: String(causa).trim(), ...quien(u), ip });
    return get('SELECT * FROM os_habilitaciones WHERE id = ?', [r.lastID]);
}

async function aprobar(id, password, u, ip = '') {
    const h = await get('SELECT * FROM os_habilitaciones WHERE id = ?', [id]);
    if (!h) throw err(404, 'Habilitación no encontrada.');
    if (h.estado !== 'pendiente') throw err(409, `La habilitación está ${h.estado}.`);
    const perms = u.permisos || [];
    const puedeA = perms.includes('os_habilitar_a'), puedeB = perms.includes('os_habilitar_b');
    if (!puedeA && !puedeB) throw err(403, 'No tenés permiso para aprobar habilitaciones.');
    if (h.solicitante_id === u.id) throw err(403, 'Quien pide la habilitación no puede aprobarla.');
    if (h.aprobador_1_id === u.id || h.aprobador_2_id === u.id) throw err(409, 'Ya aprobaste esta habilitación: la segunda aprobación debe ser de otra persona.');
    const fila = await get('SELECT password_hash FROM usuarios WHERE id = ?', [u.id]);
    if (!password || !fila || !(await bcrypt.compare(String(password), fila.password_hash))) {
        await bitacora.registrar({ entidad: 'orden', entidad_id: h.ot, accion: 'HABILITACION_CLAVE_INCORRECTA', despues: { habilitacion: id }, ...quien(u), ip });
        throw err(401, 'Contraseña incorrecta.');
    }
    // Cada aprobación ocupa un puesto distinto (A o B): un solo usuario nunca completa ambos.
    // Puesto 1 = persona A (os_habilitar_a), puesto 2 = persona B (os_habilitar_b).
    let puesto = null;
    if (puedeA && !h.aprobador_1_id) puesto = 1;
    else if (puedeB && !h.aprobador_2_id) puesto = 2;
    if (!puesto) throw err(409, 'El puesto que podés ocupar ya está cubierto.');
    const como = puesto === 1 ? 'A' : 'B';
    const nombre = u.nombre_completo || u.email;
    await run(`UPDATE os_habilitaciones SET aprobador_${puesto} = ?, aprobador_${puesto}_id = ?, aprobado_${puesto}_en = ?, aprobado_${puesto}_como = ? WHERE id = ?`, [nombre, u.id, ahora(), como, id]);
    let r = await get('SELECT * FROM os_habilitaciones WHERE id = ?', [id]);
    let cerrada = false;
    if (r.aprobador_1_id && r.aprobador_2_id) {
        const min = parseInt(await bitacora.config('habilitacion_minutos', '30')) || 30;
        await run(`UPDATE os_habilitaciones SET estado = 'habilitada', habilitada_en = ?, vence_en = ? WHERE id = ?`, [ahora(), new Date(Date.now() + min * 60000).toISOString(), id]);
        r = await get('SELECT * FROM os_habilitaciones WHERE id = ?', [id]);
        cerrada = true;
    }
    await bitacora.registrar({ entidad: 'orden', entidad_id: h.ot, accion: cerrada ? 'HABILITACION_OTORGADA' : 'HABILITACION_APROBACION', despues: { habilitacion: id, aprobador: nombre, como }, causa: h.causa, ...quien(u), ip });
    return r;
}

async function rechazar(id, u, ip = '') {
    const h = await get('SELECT * FROM os_habilitaciones WHERE id = ?', [id]);
    if (!h) throw err(404, 'Habilitación no encontrada.');
    if (!['pendiente', 'habilitada'].includes(h.estado)) throw err(409, `La habilitación está ${h.estado}.`);
    const perms = u.permisos || [];
    if (!perms.includes('os_habilitar_a') && !perms.includes('os_habilitar_b') && h.solicitante_id !== u.id) throw err(403, 'No tenés permiso para rechazarla.');
    await run(`UPDATE os_habilitaciones SET estado = 'rechazada', rechazada_por = ? WHERE id = ?`, [u.nombre_completo || u.email, id]);
    await bitacora.registrar({ entidad: 'orden', entidad_id: h.ot, accion: 'HABILITACION_RECHAZADA', despues: { habilitacion: id }, causa: h.causa, ...quien(u), ip });
    return get('SELECT * FROM os_habilitaciones WHERE id = ?', [id]);
}

// Habilitación vigente de la OT (otorgada, sin vencer y con usos disponibles), o null.
async function vigente(ot) {
    await vencerVencidas();
    return (await get(`SELECT * FROM os_habilitaciones WHERE ot = ? AND estado = 'habilitada' ORDER BY id DESC LIMIT 1`, [ot])) || null;
}

async function consumir(id) {
    const max = parseInt(await bitacora.config('habilitacion_usos', '1')) || 1;
    await run(`UPDATE os_habilitaciones SET usos = usos + 1, estado = CASE WHEN usos + 1 >= ? THEN 'usada' ELSE estado END, usada_en = CASE WHEN usos + 1 >= ? THEN ? ELSE usada_en END WHERE id = ?`, [max, max, ahora(), id]);
}

async function listar({ ot, estado } = {}) {
    await vencerVencidas();
    const w = [], p = [];
    if (ot) { w.push('ot = ?'); p.push(ot); }
    if (estado) { w.push('estado = ?'); p.push(estado); }
    return all(`SELECT * FROM os_habilitaciones ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY id DESC LIMIT 500`, p);
}

async function listarSellos() {
    return all('SELECT * FROM os_sellos ORDER BY sellada_en DESC LIMIT 500');
}

module.exports = { estadoSello, sellar, solicitar, aprobar, rechazar, vigente, consumir, listar, listarSellos };
