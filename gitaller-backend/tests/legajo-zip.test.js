'use strict';
const { crearZip, crc32 } = require('../utils/zip');
const { baseURL, post, loginAdmin } = require('./helpers/api');
const zlib = require('zlib');

test('el ZIP propio es válido: tiene el CRC y los nombres en UTF-8', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xCBF43926);
    const zip = crearZip([{ nombre: 'OT 1/presupuesto_ñandú.pdf', datos: Buffer.from('hola') }, { nombre: 'LEEME.txt', datos: Buffer.from('x') }]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const fin = zip.length - 22;
    expect(zip.readUInt32LE(fin)).toBe(0x06054b50);
    expect(zip.readUInt16LE(fin + 10)).toBe(2);
    expect(zip.toString('utf8')).toContain('OT 1/presupuesto_ñandú.pdf');
});

test('el legajo completo de una OT sin documentos avisa con claridad; con ruta inválida no revela nada', async () => {
    const token = await loginAdmin();
    const r = await fetch(`${baseURL()}/api/ot-documentos/NOEXISTE9/zip`, { headers: { Authorization: `Bearer ${token}` } });
    expect([404, 409]).toContain(r.status);   // 409 si todavía no se configuró la carpeta de documentos
    expect(typeof (await r.json()).error).toBe('string');
    expect((await fetch(`${baseURL()}/api/ot-documentos/NOEXISTE9/zip`)).status).toBe(401);
});
