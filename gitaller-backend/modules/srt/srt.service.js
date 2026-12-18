'use strict';
// ─── CATÁLOGO SRT ───────────────────────────────────────────────────
// Operaciones de tiempos de reparación (código + descripción + tiempo en UT; 1 UT = minutos configurables, 6 por defecto).
// Se completa a medida que se usa: si el asesor busca una operación y no está, la da de alta ahí mismo.
const { run, all, get, withTransaction } = require('../../db/connection');
const { normalizarTexto, normalizarCodigo, escaparLike, condicionPalabras } = require('../repuestos/normalizacion');

const err = (status, message) => Object.assign(new Error(message), { status });
const clases = require('../../services/clases-servicio');
const configModulos = require('../../services/config-modulos');
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const horasDe = (ut, min) => r2((Number(ut) * min) / 60);
const quien = (u) => u?.nombre_completo || u?.email || '';
const conTiempos = (o, min) => o && ({ ...o, minutos: Math.round(o.ut * min), horas: horasDe(o.ut, min) });
const textoBusqueda = (o) => normalizarTexto([o.codigo, normalizarCodigo(o.codigo), o.descripcion, o.grupo].filter(Boolean).join(' '));

function validarUt(v) {
    const n = Number(String(v ?? '').replace(',', '.'));
    if (v === undefined || v === null || v === '' || !Number.isFinite(n) || n < 0) throw err(400, 'El tiempo (UT) tiene que ser un número mayor o igual a 0.');
    return n;
}

async function buscar({ q = '', limite = 30, incluir_inactivas = false, todo = false } = {}) {
    // `todo` (exportaciones): trae el catálogo completo con los mismos filtros, hasta 50.000 filas.
    const lim = (todo === true || todo === 'true' || todo === '1') ? 50000 : Math.min(Math.max(parseInt(limite, 10) || 30, 1), 100);
    const codigo = normalizarCodigo(q);
    const { cond, params } = condicionPalabras(q);
    if (!incluir_inactivas) cond.push(`estado = 'Activo'`);
    const orden = codigo
        ? `CASE WHEN codigo_norm = ? THEN 0 WHEN codigo_norm LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, usos DESC, codigo`
        : `usos DESC, codigo`;
    const ordenParams = codigo ? [codigo, `${escaparLike(codigo)}%`] : [];
    const filas = await all(`SELECT id, codigo, descripcion, ut, grupo, estado, usos, clase_servicio, es_servicio FROM srt_operaciones ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY ${orden} LIMIT ${lim}`, [...params, ...ordenParams]);
    const { minutos_por_ut } = await configModulos.leer();
    return filas.map(f => conTiempos(f, minutos_por_ut));
}

async function obtener(id) {
    const o = await get(`SELECT * FROM srt_operaciones WHERE id = ?`, [id]);
    if (!o) throw err(404, 'La operación SRT no existe.');
    const { minutos_por_ut } = await configModulos.leer();
    return conTiempos(o, minutos_por_ut);
}

// Clase de servicio de la operación (ligero, regular, pesado, electrico); vacío = todavía sin definir.
function claseValida(v, permitirVacia) {
    if (v === undefined || v === null || v === '') { if (permitirVacia) return null; throw err(400, 'Indicá la clase de servicio.'); }
    const c = clases.normalizar(v);
    if (!c) throw err(400, 'Clase de servicio inválida (ligero, regular, pesado o eléctrico).');
    return c;
}

async function crear(d = {}, usuario) {
    if (!usuario?.id) throw err(401, 'Hace falta un usuario autenticado.');
    const codigo = String(d.codigo || '').trim().replace(/\s+/g, ' ');
    const descripcion = String(d.descripcion || '').trim();
    if (!codigo) throw err(400, 'El código de operación es obligatorio.');
    if (!descripcion) throw err(400, 'La descripción es obligatoria.');
    const norm = normalizarCodigo(codigo);
    if (!norm) throw err(400, 'El código no tiene caracteres válidos.');
    const ut = validarUt(d.ut);
    if (await get(`SELECT id FROM srt_operaciones WHERE codigo_norm = ?`, [norm])) throw err(409, `Ya existe la operación ${codigo}.`);
    const o = { codigo, descripcion, grupo: d.grupo?.trim() || null };
    const res = await run(`INSERT INTO srt_operaciones (codigo, codigo_norm, descripcion, ut, grupo, busqueda, creado_por, clase_servicio, es_servicio) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [codigo, norm, descripcion, ut, o.grupo, textoBusqueda(o), quien(usuario), claseValida(d.clase_servicio, true), d.es_servicio ? 1 : 0]);
    return obtener(res.lastID);
}

async function actualizar(id, d = {}, usuario) {
    if (!usuario?.id) throw err(401, 'Hace falta un usuario autenticado.');
    const actual = await obtener(id);
    const codigo = d.codigo !== undefined ? String(d.codigo).trim().replace(/\s+/g, ' ') : actual.codigo;
    const descripcion = d.descripcion !== undefined ? String(d.descripcion).trim() : actual.descripcion;
    if (!codigo || !descripcion) throw err(400, 'El código y la descripción son obligatorios.');
    const norm = normalizarCodigo(codigo);
    if (norm !== actual.codigo_norm && await get(`SELECT id FROM srt_operaciones WHERE codigo_norm = ? AND id <> ?`, [norm, id])) throw err(409, `Ya existe la operación ${codigo}.`);
    const ut = d.ut !== undefined ? validarUt(d.ut) : actual.ut;
    const estado = d.estado !== undefined ? d.estado : actual.estado;
    if (!['Activo', 'Inactivo'].includes(estado)) throw err(400, 'Estado inválido.');
    const grupo = d.grupo !== undefined ? (String(d.grupo).trim() || null) : actual.grupo;
    const clase = d.clase_servicio !== undefined ? claseValida(d.clase_servicio, true) : actual.clase_servicio;
    await run(`UPDATE srt_operaciones SET codigo = ?, codigo_norm = ?, descripcion = ?, ut = ?, grupo = ?, estado = ?, busqueda = ?, clase_servicio = ?, es_servicio = ?, actualizado_por = ?, actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`,
        [codigo, norm, descripcion, ut, grupo, estado, textoBusqueda({ codigo, descripcion, grupo }), clase, d.es_servicio !== undefined ? (d.es_servicio ? 1 : 0) : actual.es_servicio, quien(usuario), id]);
    return obtener(id);
}

// Se llama cuando una operación se usa en una OT: sirve para ordenar primero las que más se usan.
async function registrarUso(id) {
    await obtener(id);
    await run(`UPDATE srt_operaciones SET usos = usos + 1, ultimo_uso = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    return obtener(id);
}

// Importación masiva: filas = [{ codigo, descripcion, ut, grupo? }]. Las que ya existen se omiten (no se pisan sus tiempos).
async function importar(filas, usuario) {
    if (!usuario?.id) throw err(401, 'Hace falta un usuario autenticado.');
    if (!Array.isArray(filas) || !filas.length) throw err(400, 'No hay filas para importar.');
    if (filas.length > 5000) throw err(400, 'Máximo 5000 filas por importación.');
    const resultado = { creadas: 0, existentes: 0, errores: [] };
    await withTransaction(async () => {
        for (let i = 0; i < filas.length; i++) {
            try {
                await crear(filas[i], usuario);
                resultado.creadas++;
            } catch (e) {
                if (e.status === 409) resultado.existentes++;
                else resultado.errores.push({ fila: i + 1, error: e.message });
            }
        }
    });
    return resultado;
}

module.exports = { buscar, obtener, crear, actualizar, registrarUso, importar };
