'use strict';
const { aNumero, aNumeroOCero } = require('../utils/numero');

test('lee los importes como los escribe la gente en el taller o como los da la calculadora de Windows', () => {
    expect(aNumero('1.690.041,6')).toBe(1690041.6);
    expect(aNumero('10000.20')).toBe(10000.2);
    expect(aNumero('10000,20')).toBe(10000.2);
    expect(aNumero('1.690.041')).toBe(1690041);
    expect(aNumero('1.234')).toBe(1234);          // punto con grupos de 3: miles
    expect(aNumero('12.5')).toBe(12.5);           // punto con 1 o 2 decimales: decimal
    expect(aNumero('0.125')).toBe(0.125);
    expect(aNumero('1,5')).toBe(1.5);
    expect(aNumero('1,234,567.80')).toBe(1234567.8);
    expect(aNumero('$ 1.234,50')).toBe(1234.5);
    expect(aNumero(250.75)).toBe(250.75);
    expect(aNumero('abc')).toBeNaN();
    expect(aNumero('1.2.3')).toBeNaN();
    expect(aNumeroOCero('')).toBe(0);
    expect(aNumeroOCero(null)).toBe(0);
});
