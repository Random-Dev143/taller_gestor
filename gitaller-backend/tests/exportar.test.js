'use strict';
const ExcelJS = require('exceljs');
const { baseURL, loginAdmin } = require('./helpers/api');

let token;
beforeAll(async () => { token = await loginAdmin(); });

const pedir = (cuerpo, t = token) => fetch(`${baseURL()}/api/exportar/xlsx`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(cuerpo)
});

describe('exportación a Excel', () => {
    test('exige sesión', async () => {
        expect((await pedir({ hojas: [] }, null)).status).toBe(401);
    });

    test('arma una planilla con título, encabezados, tipos y varias hojas', async () => {
        const r = await pedir({
            titulo: 'Informe de prueba', subtitulo: 'Mes 12/2026', nombre: 'prueba',
            hojas: [
                { nombre: 'Órdenes', columnas: [{ titulo: 'OT' }, { titulo: 'Fecha', tipo: 'fecha' }, { titulo: 'Total', tipo: 'moneda' }, { titulo: 'Eficiencia', tipo: 'porcentaje' }],
                  filas: [['1001', '2026-12-01', 1500.5, 87.2], ['=1+1', '2026-12-02', null, 50]] },
                { nombre: 'Órdenes', columnas: [{ titulo: 'A' }], filas: [['x']] }
            ]
        });
        expect(r.status).toBe(200);
        expect(r.headers.get('content-type')).toContain('spreadsheetml');
        const libro = new ExcelJS.Workbook();
        await libro.xlsx.load(Buffer.from(await r.arrayBuffer()));
        expect(libro.worksheets.map(h => h.name)).toEqual(['Órdenes', 'Órdenes 2']);
        const h = libro.getWorksheet('Órdenes');
        expect(h.getCell('A1').value).toBe('Informe de prueba');
        expect(h.getCell('A4').value).toBe('OT');
        expect(h.getCell('C5').value).toBe(1500.5);
        expect(h.getCell('B5').value).toBeInstanceOf(Date);
        expect(h.getCell('A6').value).toBe('=1+1');          // un texto que empieza con "=" no se convierte en fórmula
        expect(typeof h.getCell('A6').value).toBe('string');
    });

    test('rechaza pedidos vacíos o desmedidos', async () => {
        expect((await pedir({ hojas: [] })).status).toBe(400);
        expect((await pedir({ hojas: [{ columnas: [], filas: [] }] })).status).toBe(400);
        expect((await pedir({ hojas: Array.from({ length: 13 }, () => ({ columnas: [{ titulo: 'a' }], filas: [] })) })).status).toBe(400);
    });
});
