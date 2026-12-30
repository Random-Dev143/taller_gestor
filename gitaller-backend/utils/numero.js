'use strict';
// Lectura de importes escritos por una persona o pegados de la calculadora, igual que en el frontend (utils/numeros.js):
//   «1.690.041,6» → 1690041.6   ·   «10000.20» → 10000.2   ·   «1.234» → 1234 (grupos de 3 con punto = miles)   ·   «1,5» → 1.5
// Si hay punto y coma, el último es el decimal. Una coma sola es siempre decimal. Devuelve NaN si no es un número.
function aNumero(texto) {
    if (typeof texto === 'number') return texto;
    let s = String(texto ?? '').trim();
    if (s === '') return NaN;
    let signo = 1;
    if (/^\(.*\)$/.test(s)) { signo = -1; s = s.slice(1, -1); }
    s = s.replace(/\b(ARS|USD|U\$S|AR\$)\b/gi, '').replace(/[$\s\u00a0]/g, '');
    if (s.startsWith('-')) { signo = -signo; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
    if (!/^[0-9.,]+$/.test(s) || !/\d/.test(s)) return NaN;
    const comas = (s.match(/,/g) || []).length;
    const puntos = (s.match(/\./g) || []).length;
    let decimal = null;
    if (comas && puntos) decimal = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    else if (comas > 1 || puntos > 1) decimal = null;
    else if (comas === 1) decimal = ',';
    else if (puntos === 1) {
        const [ent, dec] = s.split('.');
        decimal = (dec.length === 3 && ent.length >= 1 && ent.length <= 3 && ent !== '0') ? null : '.';
    }
    let ent = s, dec = '';
    if (decimal && s.includes(decimal)) {
        const i = s.lastIndexOf(decimal);
        ent = s.slice(0, i); dec = s.slice(i + 1);
        if (/[.,]/.test(dec)) return NaN;
    }
    if (/[.,]/.test(ent) && !/^\d{1,3}([.,]\d{3})+$/.test(ent)) return NaN;
    if (/\./.test(ent) && /,/.test(ent)) return NaN;
    ent = ent.replace(/[.,]/g, '');
    if (ent === '' && dec === '') return NaN;
    const n = Number(`${ent || '0'}${dec ? '.' + dec : ''}`);
    return Number.isFinite(n) ? signo * n : NaN;
}

// Igual que Number() para vacío (0), pero entendiendo el formato argentino.
const aNumeroOCero = (v) => (String(v ?? '').trim() === '' ? 0 : aNumero(v));

module.exports = { aNumero, aNumeroOCero };
