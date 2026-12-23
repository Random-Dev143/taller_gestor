'use strict';
// ─── REPUESTOS: depósitos, niveles y ubicaciones configurables + ajustes (etiquetas) ───
// El taller define sus propios niveles ("Fila" = letra, "Estante" = número, "Posición" = número…) y sus depósitos. Una ubicación
// es una combinación de valores; su etiqueta ("A-3-2") se arma con los niveles activos, en el orden configurado. Nada se borra:
// lo que ya no se usa se desactiva, para no perder dónde estuvo cada pieza.
const { run, all, get, withTransaction } = require('../../db/connection');
const { normalizarTexto } = require('./normalizacion');

const err = (status, message) => Object.assign(new Error(message), { status });
const FORMATOS = ['letra', 'numero', 'texto'];
const MAX_GENERADAS = 2000;

// ───────────────────────── Valores y etiquetas ─────────────────────────

function normalizarValor(formato, bruto, nombreNivel) {
    const v = String(bruto ?? '').trim();
    if (v === '') return '';
    if (formato === 'letra') {
        if (!/^[A-Za-z]{1,2}$/.test(v)) throw err(400, `${nombreNivel}: tiene que ser una o dos letras (por ejemplo A).`);
        return v.toUpperCase();
    }
    if (formato === 'numero') {
        if (!/^\d{1,4}$/.test(v)) throw err(400, `${nombreNivel}: tiene que ser un número (por ejemplo 3).`);
        return String(parseInt(v, 10));
    }
    if (v.length > 20) throw err(400, `${nombreNivel}: hasta 20 caracteres.`);
    return v.toUpperCase();
}

const armarEtiqueta = (niveles, valores) => niveles.map((n) => String(valores?.[n.id] ?? '').trim()).filter(Boolean).join('-');
const nivelesActivos = () => all(`SELECT id, nombre, formato, orden FROM repuestos_niveles WHERE activo = 1 ORDER BY orden, id`);

// ───────────────────────── Estructura ─────────────────────────

async function estructura() {
    const depositos = await all(`SELECT d.id, d.nombre, d.orden, d.activo, (SELECT COUNT(*) FROM repuestos_ubicaciones u WHERE u.deposito_id = d.id AND u.activa = 1) AS ubicaciones FROM repuestos_depositos d ORDER BY d.orden, d.id`);
    const niveles = await all(`SELECT id, nombre, formato, orden, activo FROM repuestos_niveles ORDER BY orden, id`);
    return { depositos, niveles };
}

async function crearDeposito(d = {}) {
    const nombre = String(d.nombre || '').trim();
    if (!nombre || nombre.length > 60) throw err(400, 'El nombre del depósito es obligatorio (hasta 60 caracteres).');
    if (await get(`SELECT id FROM repuestos_depositos WHERE nombre_norm = ?`, [normalizarTexto(nombre)])) throw err(409, 'Ya hay un depósito con ese nombre.');
    const { m } = await get(`SELECT COALESCE(MAX(orden), 0) AS m FROM repuestos_depositos`);
    await run(`INSERT INTO repuestos_depositos (nombre, nombre_norm, orden) VALUES (?, ?, ?)`, [nombre, normalizarTexto(nombre), m + 1]);
    await sincronizarTodosLosTextos();
    return estructura();
}

async function actualizarDeposito(id, d = {}) {
    const dep = await get(`SELECT * FROM repuestos_depositos WHERE id = ?`, [id]);
    if (!dep) throw err(404, 'El depósito no existe.');
    const nombre = d.nombre !== undefined ? String(d.nombre).trim() : dep.nombre;
    if (!nombre || nombre.length > 60) throw err(400, 'El nombre del depósito es obligatorio (hasta 60 caracteres).');
    if (normalizarTexto(nombre) !== dep.nombre_norm && await get(`SELECT id FROM repuestos_depositos WHERE nombre_norm = ? AND id <> ?`, [normalizarTexto(nombre), id])) throw err(409, 'Ya hay un depósito con ese nombre.');
    const activo = d.activo === undefined ? dep.activo : (d.activo ? 1 : 0);
    if (!activo && dep.activo) {
        const quedan = await get(`SELECT COUNT(*) AS n FROM repuestos_depositos WHERE activo = 1 AND id <> ?`, [id]);
        if (!quedan.n) throw err(409, 'Tiene que quedar al menos un depósito activo.');
        const usadas = await get(`SELECT COUNT(*) AS n FROM repuestos_pieza_ubicaciones pu JOIN repuestos_ubicaciones u ON u.id = pu.ubicacion_id WHERE u.deposito_id = ?`, [id]);
        if (usadas.n) throw err(409, 'Hay piezas ubicadas en este depósito: movelas antes de desactivarlo.');
    }
    await run(`UPDATE repuestos_depositos SET nombre = ?, nombre_norm = ?, activo = ?, orden = ? WHERE id = ?`, [nombre, normalizarTexto(nombre), activo, Number.isInteger(d.orden) ? d.orden : dep.orden, id]);
    await sincronizarTodosLosTextos();
    return estructura();
}

async function crearNivel(d = {}) {
    const nombre = String(d.nombre || '').trim();
    if (!nombre || nombre.length > 30) throw err(400, 'El nombre del nivel es obligatorio (hasta 30 caracteres).');
    const formato = FORMATOS.includes(d.formato) ? d.formato : 'texto';
    if (await get(`SELECT id FROM repuestos_niveles WHERE LOWER(nombre) = LOWER(?) AND activo = 1`, [nombre])) throw err(409, 'Ya hay un nivel con ese nombre.');
    const { m } = await get(`SELECT COALESCE(MAX(orden), 0) AS m FROM repuestos_niveles`);
    await run(`INSERT INTO repuestos_niveles (nombre, formato, orden) VALUES (?, ?, ?)`, [nombre, formato, m + 1]);
    return estructura();
}

async function actualizarNivel(id, d = {}) {
    const n = await get(`SELECT * FROM repuestos_niveles WHERE id = ?`, [id]);
    if (!n) throw err(404, 'El nivel no existe.');
    const nombre = d.nombre !== undefined ? String(d.nombre).trim() : n.nombre;
    if (!nombre || nombre.length > 30) throw err(400, 'El nombre del nivel es obligatorio (hasta 30 caracteres).');
    const formato = d.formato !== undefined ? d.formato : n.formato;
    if (!FORMATOS.includes(formato)) throw err(400, 'Formato inválido (letra, numero o texto).');
    if (formato !== n.formato && await nivelEnUso(id)) throw err(409, 'Ya hay ubicaciones con valores en este nivel: no se puede cambiar su formato.');
    const activo = d.activo === undefined ? n.activo : (d.activo ? 1 : 0);
    await run(`UPDATE repuestos_niveles SET nombre = ?, formato = ?, activo = ?, orden = ? WHERE id = ?`, [nombre, formato, activo, Number.isInteger(d.orden) ? d.orden : n.orden, id]);
    await recalcularEtiquetas();
    return estructura();
}

// Reordena los niveles según la lista de ids recibida (los que no estén van al final, en su orden).
async function reordenarNiveles(ids = []) {
    if (!Array.isArray(ids)) throw err(400, 'Falta la lista de niveles.');
    const todos = await all(`SELECT id FROM repuestos_niveles ORDER BY orden, id`);
    const pedidos = ids.map(Number).filter((i) => todos.some((t) => t.id === i));
    const resto = todos.map((t) => t.id).filter((i) => !pedidos.includes(i));
    await withTransaction(async () => {
        let o = 1;
        for (const i of [...pedidos, ...resto]) await run(`UPDATE repuestos_niveles SET orden = ? WHERE id = ?`, [o++, i]);
    });
    await recalcularEtiquetas();
    return estructura();
}

async function nivelEnUso(nivelId) {
    const filas = await all(`SELECT valores FROM repuestos_ubicaciones`);
    return filas.some((f) => { try { return String(JSON.parse(f.valores)?.[nivelId] ?? '') !== ''; } catch { return false; } });
}

// Rearma la etiqueta de todas las ubicaciones (después de activar/desactivar o reordenar niveles). Si dos ubicaciones de un mismo
// depósito quedaran con la misma etiqueta, no cambia nada y avisa.
async function recalcularEtiquetas() {
    const niveles = await nivelesActivos();
    const ubic = await all(`SELECT id, deposito_id, valores, etiqueta FROM repuestos_ubicaciones`);
    const vistas = new Map(); const cambios = [];
    for (const u of ubic) {
        let valores = {}; try { valores = JSON.parse(u.valores) || {}; } catch { valores = {}; }
        const etiqueta = armarEtiqueta(niveles, valores) || u.etiqueta;
        const clave = `${u.deposito_id}|${etiqueta.toUpperCase()}`;
        if (vistas.has(clave)) throw err(409, `Con esa configuración dos ubicaciones quedarían con la misma etiqueta (${etiqueta}).`);
        vistas.set(clave, u.id);
        if (etiqueta !== u.etiqueta) cambios.push({ id: u.id, etiqueta });
    }
    if (!cambios.length) return;
    await withTransaction(async () => {
        for (const c of cambios) await run(`UPDATE repuestos_ubicaciones SET etiqueta = ?, etiqueta_norm = ? WHERE id = ?`, [c.etiqueta, c.etiqueta.toUpperCase(), c.id]);
    });
    await sincronizarTodosLosTextos();
}

// ───────────────────────── Ubicaciones ─────────────────────────

async function validarValores(valoresBrutos = {}) {
    const niveles = await nivelesActivos();
    if (!niveles.length) throw err(409, 'No hay niveles activos: configurá primero la estructura (Fila, Estante, Posición…).');
    const valores = {};
    for (const n of niveles) valores[n.id] = normalizarValor(n.formato, valoresBrutos[n.id], n.nombre);
    const etiqueta = armarEtiqueta(niveles, valores);
    if (!etiqueta) throw err(400, 'Completá al menos un nivel de la ubicación.');
    return { valores, etiqueta };
}

async function crearUbicacion(d = {}) {
    const dep = await get(`SELECT id, activo FROM repuestos_depositos WHERE id = ?`, [Number(d.deposito_id)]);
    if (!dep || !dep.activo) throw err(400, 'Elegí un depósito activo.');
    const { valores, etiqueta } = await validarValores(d.valores);
    if (await get(`SELECT id FROM repuestos_ubicaciones WHERE deposito_id = ? AND etiqueta_norm = ?`, [dep.id, etiqueta.toUpperCase()])) throw err(409, `Ya existe la ubicación ${etiqueta} en ese depósito.`);
    const r = await run(`INSERT INTO repuestos_ubicaciones (deposito_id, valores, etiqueta, etiqueta_norm, notas) VALUES (?, ?, ?, ?, ?)`, [dep.id, JSON.stringify(valores), etiqueta, etiqueta.toUpperCase(), String(d.notas || '').trim().slice(0, 200)]);
    return obtenerUbicacion(r.lastID);
}

async function obtenerUbicacion(id) {
    const u = await get(`SELECT u.*, d.nombre AS deposito FROM repuestos_ubicaciones u JOIN repuestos_depositos d ON d.id = u.deposito_id WHERE u.id = ?`, [id]);
    if (!u) throw err(404, 'La ubicación no existe.');
    return u;
}

async function actualizarUbicacion(id, d = {}) {
    const u = await obtenerUbicacion(id);
    let { valores, etiqueta } = { valores: u.valores, etiqueta: u.etiqueta };
    if (d.valores !== undefined) {
        const v = await validarValores(d.valores);
        if (v.etiqueta.toUpperCase() !== u.etiqueta_norm && await get(`SELECT id FROM repuestos_ubicaciones WHERE deposito_id = ? AND etiqueta_norm = ? AND id <> ?`, [u.deposito_id, v.etiqueta.toUpperCase(), id])) throw err(409, `Ya existe la ubicación ${v.etiqueta} en ese depósito.`);
        valores = JSON.stringify(v.valores); etiqueta = v.etiqueta;
    }
    const activa = d.activa === undefined ? u.activa : (d.activa ? 1 : 0);
    if (!activa && u.activa) {
        const n = await get(`SELECT COUNT(*) AS n FROM repuestos_pieza_ubicaciones WHERE ubicacion_id = ?`, [id]);
        if (n.n) throw err(409, `Hay ${n.n} pieza(s) en esta ubicación: movelas antes de desactivarla.`);
    }
    await run(`UPDATE repuestos_ubicaciones SET valores = ?, etiqueta = ?, etiqueta_norm = ?, notas = ?, activa = ? WHERE id = ?`,
        [valores, etiqueta, etiqueta.toUpperCase(), d.notas !== undefined ? String(d.notas).trim().slice(0, 200) : u.notas, activa, id]);
    await sincronizarTextos((await all(`SELECT catalogo_id FROM repuestos_pieza_ubicaciones WHERE ubicacion_id = ?`, [id])).map((r) => r.catalogo_id));
    return obtenerUbicacion(id);
}

// "A-C", "A,B,F", "1-8", "1,3,5", "4" → lista de valores.
function expandirRango(texto, formato, nombre) {
    const t = String(texto ?? '').trim();
    if (!t) return [''];
    const out = [];
    for (const parte of t.split(',').map((x) => x.trim()).filter(Boolean)) {
        const m = /^([A-Za-z]{1,2}|\d{1,4})\s*[-–]\s*([A-Za-z]{1,2}|\d{1,4})$/.exec(parte);
        if (m && formato === 'numero' && /^\d+$/.test(m[1]) && /^\d+$/.test(m[2])) {
            const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
            if (b < a || b - a > 999) throw err(400, `${nombre}: rango inválido (${parte}).`);
            for (let i = a; i <= b; i++) out.push(String(i));
        } else if (m && formato === 'letra' && /^[A-Za-z]$/.test(m[1]) && /^[A-Za-z]$/.test(m[2])) {
            const a = m[1].toUpperCase().charCodeAt(0), b = m[2].toUpperCase().charCodeAt(0);
            if (b < a) throw err(400, `${nombre}: rango inválido (${parte}).`);
            for (let i = a; i <= b; i++) out.push(String.fromCharCode(i));
        } else out.push(parte);
    }
    return out;
}

// Crea de una vez todas las combinaciones: rangos = { "<id de nivel>": "A-C", ... }. Las que ya existen se saltean.
async function generarUbicaciones(d = {}) {
    const dep = await get(`SELECT id, activo FROM repuestos_depositos WHERE id = ?`, [Number(d.deposito_id)]);
    if (!dep || !dep.activo) throw err(400, 'Elegí un depósito activo.');
    const niveles = await nivelesActivos();
    if (!niveles.length) throw err(409, 'No hay niveles activos.');
    const listas = niveles.map((n) => expandirRango(d.rangos?.[n.id], n.formato, n.nombre).map((v) => normalizarValor(n.formato, v, n.nombre)));
    const total = listas.reduce((p, l) => p * l.length, 1);
    if (total > MAX_GENERADAS) throw err(400, `Son ${total} ubicaciones: el máximo por vez es ${MAX_GENERADAS}.`);
    let combos = [[]];
    for (const l of listas) combos = combos.flatMap((c) => l.map((v) => [...c, v]));
    let creadas = 0, existentes = 0;
    await withTransaction(async () => {
        for (const c of combos) {
            const valores = {}; niveles.forEach((n, i) => { valores[n.id] = c[i]; });
            const etiqueta = armarEtiqueta(niveles, valores);
            if (!etiqueta) continue;
            if (await get(`SELECT id FROM repuestos_ubicaciones WHERE deposito_id = ? AND etiqueta_norm = ?`, [dep.id, etiqueta.toUpperCase()])) { existentes++; continue; }
            await run(`INSERT INTO repuestos_ubicaciones (deposito_id, valores, etiqueta, etiqueta_norm) VALUES (?, ?, ?, ?)`, [dep.id, JSON.stringify(valores), etiqueta, etiqueta.toUpperCase()]);
            creadas++;
        }
    });
    return { creadas, existentes };
}

async function listarUbicaciones({ deposito_id, q = '', incluir_inactivas = false, limite = 500 } = {}) {
    const cond = []; const params = [];
    if (deposito_id) { cond.push('u.deposito_id = ?'); params.push(Number(deposito_id)); }
    if (!(incluir_inactivas === true || incluir_inactivas === 'true' || incluir_inactivas === '1')) cond.push('u.activa = 1');
    const t = String(q).trim().toUpperCase();
    if (t) { cond.push(`u.etiqueta_norm LIKE ? ESCAPE '\\'`); params.push(`%${t.replace(/[\\%_]/g, (c) => '\\' + c)}%`); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 500, 1), 5000);
    return all(`SELECT u.id, u.deposito_id, d.nombre AS deposito, u.valores, u.etiqueta, u.notas, u.activa,
                       (SELECT COUNT(*) FROM repuestos_pieza_ubicaciones pu WHERE pu.ubicacion_id = u.id) AS piezas
                FROM repuestos_ubicaciones u JOIN repuestos_depositos d ON d.id = u.deposito_id
                ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY d.orden, u.etiqueta_norm LIMIT ${lim}`, params);
}

// ───────────────────────── Piezas en ubicaciones ─────────────────────────

async function etiquetaCompleta(ubicacionId) {
    const varios = (await get(`SELECT COUNT(*) AS n FROM repuestos_depositos WHERE activo = 1`)).n > 1;
    const u = await get(`SELECT u.etiqueta, d.nombre AS deposito FROM repuestos_ubicaciones u JOIN repuestos_depositos d ON d.id = u.deposito_id WHERE u.id = ?`, [ubicacionId]);
    if (!u) return null;
    return varios ? `${u.deposito} · ${u.etiqueta}` : u.etiqueta;
}

async function ubicacionesDePieza(catalogoId) {
    return all(`SELECT pu.ubicacion_id, pu.principal, u.etiqueta, u.activa, d.nombre AS deposito
                FROM repuestos_pieza_ubicaciones pu JOIN repuestos_ubicaciones u ON u.id = pu.ubicacion_id JOIN repuestos_depositos d ON d.id = u.deposito_id
                WHERE pu.catalogo_id = ? ORDER BY pu.principal DESC, u.etiqueta_norm`, [catalogoId]);
}

// El texto `ubicacion_fisica` del catálogo (lo que ven pedidos y buscadores) sigue a la ubicación principal.
async function sincronizarTextos(ids) {
    for (const id of [...new Set(ids)]) {
        const p = await get(`SELECT ubicacion_id FROM repuestos_pieza_ubicaciones WHERE catalogo_id = ? ORDER BY principal DESC, id LIMIT 1`, [id]);
        if (p) await run(`UPDATE catalogo_repuestos SET ubicacion_fisica = ? WHERE id = ?`, [await etiquetaCompleta(p.ubicacion_id), id]);
    }
}
const sincronizarTodosLosTextos = async () => sincronizarTextos((await all(`SELECT DISTINCT catalogo_id FROM repuestos_pieza_ubicaciones`)).map((r) => r.catalogo_id));

// Reemplaza las ubicaciones de una pieza. `lista` = [{ ubicacion_id, principal }]; si ninguna es principal lo es la primera.
async function asignarUbicaciones(catalogoId, lista = [], usuario) {
    if (!usuario?.id) throw err(401, 'Hace falta un usuario autenticado.');
    if (!(await get(`SELECT id FROM catalogo_repuestos WHERE id = ?`, [catalogoId]))) throw err(404, 'La pieza no existe.');
    if (!Array.isArray(lista)) throw err(400, 'Falta la lista de ubicaciones.');
    const ids = [];
    for (const x of lista) {
        const uid = Number(x?.ubicacion_id);
        const u = await get(`SELECT activa FROM repuestos_ubicaciones WHERE id = ?`, [uid]);
        if (!u) throw err(400, 'Una de las ubicaciones no existe.');
        if (!ids.includes(uid)) ids.push(uid);
    }
    const principal = ids.find((i) => lista.some((x) => Number(x.ubicacion_id) === i && x.principal)) ?? ids[0];
    await withTransaction(async () => {
        await run(`DELETE FROM repuestos_pieza_ubicaciones WHERE catalogo_id = ?`, [catalogoId]);
        for (const uid of ids) await run(`INSERT INTO repuestos_pieza_ubicaciones (catalogo_id, ubicacion_id, principal) VALUES (?, ?, ?)`, [catalogoId, uid, uid === principal ? 1 : 0]);
        if (!ids.length) await run(`UPDATE catalogo_repuestos SET ubicacion_fisica = NULL WHERE id = ?`, [catalogoId]);
        else await sincronizarTextos([catalogoId]);
    });
    return ubicacionesDePieza(catalogoId);
}

// Suma una ubicación a la pieza sin tocar las demás (la recepción de mercadería la usa). Debe correr dentro de una transacción si hace falta.
async function agregarUbicacion(catalogoId, ubicacionId) {
    if (!(await get(`SELECT id FROM repuestos_ubicaciones WHERE id = ?`, [ubicacionId]))) return;
    const tiene = await get(`SELECT id FROM repuestos_pieza_ubicaciones WHERE catalogo_id = ? AND ubicacion_id = ?`, [catalogoId, ubicacionId]);
    if (tiene) return;
    const hay = await get(`SELECT id FROM repuestos_pieza_ubicaciones WHERE catalogo_id = ? LIMIT 1`, [catalogoId]);
    await run(`INSERT INTO repuestos_pieza_ubicaciones (catalogo_id, ubicacion_id, principal) VALUES (?, ?, ?)`, [catalogoId, ubicacionId, hay ? 0 : 1]);
    await sincronizarTextos([catalogoId]);
}

async function piezasEnUbicacion(ubicacionId) {
    await obtenerUbicacion(ubicacionId);
    return all(`SELECT p.id, p.np, p.descripcion, p.stock_actual, p.unidad_medida, pu.principal
                FROM repuestos_pieza_ubicaciones pu JOIN catalogo_repuestos p ON p.id = pu.catalogo_id WHERE pu.ubicacion_id = ? ORDER BY p.np`, [ubicacionId]);
}

// ───────────────────────── Ajustes del módulo (etiquetas) ─────────────────────────

const ETIQUETAS_DEFECTO = {
    ancho_mm: 50, alto_mm: 30, dpi: 203, salida: 'pdf',      // pdf | zpl
    campos: { np: true, descripcion: true, ubicacion: true, marca: false, precio: false },
    copias: 1
};

const num = (v, def, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : def; };

function limpiarEtiquetas(d = {}, base = ETIQUETAS_DEFECTO) {
    const campos = { ...base.campos };
    for (const k of Object.keys(ETIQUETAS_DEFECTO.campos)) if (d.campos && d.campos[k] !== undefined) campos[k] = !!d.campos[k];
    return {
        ancho_mm: num(d.ancho_mm, base.ancho_mm, 20, 210),
        alto_mm: num(d.alto_mm, base.alto_mm, 10, 297),
        dpi: [150, 200, 203, 300, 600].includes(Number(d.dpi)) ? Number(d.dpi) : base.dpi,
        salida: ['pdf', 'zpl'].includes(d.salida) ? d.salida : base.salida,
        campos,
        copias: Math.round(num(d.copias, base.copias, 1, 99))
    };
}

async function leerEtiquetas() {
    const f = await get(`SELECT valor FROM repuestos_config WHERE clave = 'etiquetas'`);
    let guardado = {}; try { guardado = f ? JSON.parse(f.valor) : {}; } catch { guardado = {}; }
    return limpiarEtiquetas(guardado);
}

async function guardarEtiquetas(d = {}) {
    const nuevo = limpiarEtiquetas(d, await leerEtiquetas());
    await run(`INSERT INTO repuestos_config (clave, valor, actualizado_en) VALUES ('etiquetas', ?, CURRENT_TIMESTAMP)
               ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = CURRENT_TIMESTAMP`, [JSON.stringify(nuevo)]);
    return nuevo;
}

module.exports = {
    estructura, crearDeposito, actualizarDeposito, crearNivel, actualizarNivel, reordenarNiveles,
    crearUbicacion, obtenerUbicacion, actualizarUbicacion, generarUbicaciones, listarUbicaciones,
    ubicacionesDePieza, asignarUbicaciones, agregarUbicacion, piezasEnUbicacion, etiquetaCompleta,
    leerEtiquetas, guardarEtiquetas, ETIQUETAS_DEFECTO, expandirRango
};
