'use strict';
// ─── REPUESTOS: códigos de barras (escáner) ───
// El escáner USB manda el código como si fuera un teclado; el sistema lo resuelve a una pieza (o a una ubicación) así:
//   1. "UB-<n>": etiqueta de una ubicación.
//   2. Un código registrado de la pieza (EAN del fabricante, código propio, del proveedor).
//   3. El NP de la pieza (sin importar guiones, puntos ni mayúsculas) o su NP alternativo.
// Por eso el catálogo actual ya se puede escanear sin haber etiquetado nada: alcanza con que el código impreso sea el NP.
const { run, all, get } = require('../../db/connection');
const { normalizarCodigo, escaparLike } = require('./normalizacion');

const err = (status, message) => Object.assign(new Error(message), { status });
const TIPOS = ['fabrica', 'propio', 'proveedor', 'otro'];
const COLUMNAS = `id, np, np_alternativo, descripcion, marca, categoria, unidad_medida, ubicacion_fisica, costo_actual, margen_ganancia, precio_venta_actual, stock_actual, stock_minimo, estado`;
const nombreDe = (u) => u?.nombre_completo || u?.email || '';

async function listarCodigos(catalogoId) {
    return all(`SELECT id, catalogo_id, codigo, tipo, creado_por, creado_en FROM repuestos_codigos WHERE catalogo_id = ? ORDER BY id`, [catalogoId]);
}

async function agregarCodigo(catalogoId, d = {}, usuario) {
    if (!usuario?.id) throw err(401, 'Hace falta un usuario autenticado.');
    if (!(await get(`SELECT id FROM catalogo_repuestos WHERE id = ?`, [catalogoId]))) throw err(404, 'La pieza no existe.');
    const codigo = String(d.codigo ?? '').trim();
    if (!codigo || codigo.length > 60) throw err(400, 'El código es obligatorio (hasta 60 caracteres).');
    const norm = normalizarCodigo(codigo);
    if (!norm) throw err(400, 'El código no tiene caracteres válidos.');
    const tipo = TIPOS.includes(d.tipo) ? d.tipo : 'otro';
    const otro = await get(`SELECT p.np FROM repuestos_codigos c JOIN catalogo_repuestos p ON p.id = c.catalogo_id WHERE c.codigo_norm = ?`, [norm]);
    if (otro) throw err(409, `Ese código ya está registrado en la pieza ${otro.np}.`);
    const np = await get(`SELECT id, np FROM catalogo_repuestos WHERE np_norm = ? AND id <> ?`, [norm, catalogoId]);
    if (np) throw err(409, `Ese código es el NP de otra pieza (${np.np}).`);
    await run(`INSERT INTO repuestos_codigos (catalogo_id, codigo, codigo_norm, tipo, creado_por) VALUES (?, ?, ?, ?, ?)`, [catalogoId, codigo, norm, tipo, nombreDe(usuario)]);
    return listarCodigos(catalogoId);
}

async function quitarCodigo(id, usuario) {
    if (!usuario?.id) throw err(401, 'Hace falta un usuario autenticado.');
    const c = await get(`SELECT id, catalogo_id FROM repuestos_codigos WHERE id = ?`, [id]);
    if (!c) throw err(404, 'El código no existe.');
    await run(`DELETE FROM repuestos_codigos WHERE id = ?`, [id]);
    return listarCodigos(c.catalogo_id);
}

// Pieza a partir de un código leído (o tipeado). Devuelve null si no hay ninguna.
async function buscarPiezaPorCodigo(texto) {
    const norm = normalizarCodigo(texto);
    if (!norm) return null;
    const porCodigo = await get(`SELECT ${COLUMNAS.split(', ').map((c) => 'p.' + c).join(', ')} FROM repuestos_codigos c JOIN catalogo_repuestos p ON p.id = c.catalogo_id WHERE c.codigo_norm = ?`, [norm]);
    if (porCodigo) return porCodigo;
    const porNp = await get(`SELECT ${COLUMNAS} FROM catalogo_repuestos WHERE np_norm = ?`, [norm]);
    if (porNp) return porNp;
    // NP alternativo: no tiene columna normalizada; se acota con el texto de búsqueda y se compara exacto.
    const candidatas = await all(`SELECT ${COLUMNAS} FROM catalogo_repuestos WHERE np_alternativo IS NOT NULL AND np_alternativo <> '' AND busqueda LIKE ? ESCAPE '\\' LIMIT 30`, [`%${escaparLike(norm.toLowerCase())}%`]);
    return candidatas.find((p) => normalizarCodigo(p.np_alternativo) === norm) || null;
}

// Lo que pasa cuando suena el escáner: { tipo: 'pieza' | 'ubicacion' | null, ... }
async function resolver(texto) {
    const crudo = String(texto ?? '').trim();
    if (!crudo) throw err(400, 'No llegó ningún código.');
    const ub = /^UB-(\d+)$/i.exec(crudo);
    if (ub) {
        const u = await get(`SELECT u.id, u.etiqueta, u.activa, u.deposito_id, d.nombre AS deposito FROM repuestos_ubicaciones u JOIN repuestos_depositos d ON d.id = u.deposito_id WHERE u.id = ?`, [Number(ub[1])]);
        if (u) return { tipo: 'ubicacion', codigo: crudo, ubicacion: u };
        return { tipo: null, codigo: crudo };
    }
    const pieza = await buscarPiezaPorCodigo(crudo);
    return pieza ? { tipo: 'pieza', codigo: crudo, pieza } : { tipo: null, codigo: crudo };
}

module.exports = { listarCodigos, agregarCodigo, quitarCodigo, buscarPiezaPorCodigo, resolver, TIPOS };
