'use strict';
// Normalización para el buscador de repuestos (y del SRT): sin tildes ni mayúsculas, y el número de parte
// sin guiones, puntos ni espacios, para que "5801-123.456" y "5801123456" sean lo mismo.

const normalizarTexto = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const normalizarCodigo = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const escaparLike = (s) => String(s).replace(/[\\%_]/g, (c) => '\\' + c);

// Condiciones SQL para una búsqueda por palabras sobre la columna `busqueda`: cada palabra tiene que aparecer
// (todas, en cualquier orden). Una palabra se busca tal cual o sin separadores, así "5801-123.456", "5801 123 456"
// y "5801123456" encuentran la misma pieza aunque en la base el código esté guardado con otros separadores.
const condicionPalabras = (q, columna = 'busqueda') => {
    const cond = []; const params = [];
    for (const t of normalizarTexto(q).split(/\s+/).filter(Boolean)) {
        const pelado = normalizarCodigo(t).toLowerCase();
        if (pelado && pelado !== t) {
            cond.push(`(${columna} LIKE ? ESCAPE '\\' OR ${columna} LIKE ? ESCAPE '\\')`);
            params.push(`%${escaparLike(t)}%`, `%${escaparLike(pelado)}%`);
        } else {
            cond.push(`${columna} LIKE ? ESCAPE '\\'`);
            params.push(`%${escaparLike(t)}%`);
        }
    }
    return { cond, params };
};

// Texto en el que se busca una pieza: NP, NP alternativo, descripción, marca y categoría, más los NP "pelados".
const textoBusquedaPieza = (p) => normalizarTexto([
    p.np, p.np_alternativo, p.descripcion, p.marca, p.categoria, normalizarCodigo(p.np), normalizarCodigo(p.np_alternativo)
].filter(Boolean).join(' '));

module.exports = { normalizarTexto, normalizarCodigo, escaparLike, textoBusquedaPieza, condicionPalabras };
