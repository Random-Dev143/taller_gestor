'use strict';
// Arma un .xlsx a partir de tablas que ya se ven en pantalla (columnas + filas).
// No consulta la base: la pantalla manda lo que muestra, el servidor sólo le da formato de planilla.
const ExcelJS = require('exceljs');

const MAX_HOJAS = 12, MAX_COLUMNAS = 60, MAX_FILAS = 50000;
const TIPOS = new Set(['texto', 'numero', 'entero', 'moneda', 'porcentaje', 'fecha']);
const FORMATOS = { numero: '#,##0.00', entero: '#,##0', moneda: '"$" #,##0', porcentaje: '0.0"%"', fecha: 'dd/mm/yyyy' };

const falla = (msg) => Object.assign(new Error(msg), { status: 400 });
const nombreHoja = (n, i) => (String(n || `Hoja ${i + 1}`).replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Hoja ${i + 1}`);

function valorCelda(v, tipo) {
    if (v === null || v === undefined || v === '') return null;
    if (tipo === 'fecha') {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
        return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : String(v);
    }
    if (tipo === 'texto') return String(v).slice(0, 32000);
    const n = Number(v);
    return Number.isFinite(n) ? n : String(v).slice(0, 32000);
}

async function generar({ titulo, subtitulo, hojas } = {}) {
    if (!Array.isArray(hojas) || !hojas.length) throw falla('No hay nada para exportar.');
    if (hojas.length > MAX_HOJAS) throw falla(`Como máximo ${MAX_HOJAS} hojas.`);
    const libro = new ExcelJS.Workbook();
    libro.creator = 'GITaller';
    libro.created = new Date();
    const usados = new Set();

    hojas.forEach((h, i) => {
        const cols = Array.isArray(h.columnas) ? h.columnas : [];
        const filas = Array.isArray(h.filas) ? h.filas : [];
        if (!cols.length || cols.length > MAX_COLUMNAS) throw falla('Cantidad de columnas inválida.');
        if (filas.length > MAX_FILAS) throw falla(`Demasiadas filas (máximo ${MAX_FILAS}).`);
        let nombre = nombreHoja(h.nombre, i), n = 2;
        while (usados.has(nombre.toLowerCase())) nombre = `${nombre.slice(0, 28)} ${n++}`;
        usados.add(nombre.toLowerCase());
        const ws = libro.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 0 }] });
        const tipos = cols.map(c => (TIPOS.has(c.tipo) ? c.tipo : 'texto'));

        let fila = 1;
        const encabezado = i === 0 ? [titulo, subtitulo].filter(Boolean) : [];
        encabezado.forEach((t, k) => {
            const c = ws.getCell(fila, 1); c.value = String(t).slice(0, 250);
            c.font = k === 0 ? { bold: true, size: 14 } : { italic: true, color: { argb: 'FF555555' } };
            fila++;
        });
        if (encabezado.length) fila++;

        const cab = ws.getRow(fila);
        cols.forEach((c, j) => {
            const cel = cab.getCell(j + 1);
            cel.value = String(c.titulo || '').slice(0, 120);
            cel.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
            cel.alignment = { vertical: 'middle', wrapText: true };
        });
        const filaCab = fila;
        ws.views = [{ state: 'frozen', ySplit: filaCab }];
        fila++;

        const anchos = cols.map(c => Math.min(60, Math.max(8, String(c.titulo || '').length + 2)));
        for (const f of filas) {
            if (!Array.isArray(f)) continue;
            const r = ws.getRow(fila++);
            cols.forEach((c, j) => {
                const val = valorCelda(f[j], tipos[j]);
                const cel = r.getCell(j + 1);
                cel.value = val;
                if (FORMATOS[tipos[j]] && val !== null && typeof val !== 'string') cel.numFmt = FORMATOS[tipos[j]];
                const largo = val === null ? 0 : (val instanceof Date ? 10 : String(val).length);
                if (largo + 2 > anchos[j]) anchos[j] = Math.min(60, largo + 2);
            });
        }
        cols.forEach((c, j) => { ws.getColumn(j + 1).width = anchos[j]; });
        if (filas.length) ws.autoFilter = { from: { row: filaCab, column: 1 }, to: { row: filaCab, column: cols.length } };
    });
    return libro.xlsx.writeBuffer();
}

module.exports = { generar, MAX_FILAS };
