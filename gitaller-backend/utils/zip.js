'use strict';
// ZIP mínimo sin compresión (método "store"): alcanza para PDF y fotos, que ya vienen comprimidos, y evita sumar una dependencia.
// entradas: [{ nombre, datos: Buffer, fecha?: Date }] → Buffer del .zip. Los nombres se guardan en UTF-8.
const TABLA = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
})();
function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = TABLA[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}
function fechaDos(d) {
    const f = d instanceof Date && !isNaN(d) ? d : new Date();
    return {
        hora: (f.getHours() << 11) | (f.getMinutes() << 5) | (f.getSeconds() >> 1),
        dia: ((Math.max(f.getFullYear(), 1980) - 1980) << 9) | ((f.getMonth() + 1) << 5) | f.getDate()
    };
}
function crearZip(entradas) {
    const partes = [], central = [];
    let pos = 0;
    for (const e of entradas) {
        const nombre = Buffer.from(String(e.nombre), 'utf8');
        const datos = Buffer.isBuffer(e.datos) ? e.datos : Buffer.from(e.datos || '');
        const crc = crc32(datos);
        const { hora, dia } = fechaDos(e.fecha);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
        local.writeUInt16LE(hora, 10); local.writeUInt16LE(dia, 12); local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(datos.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(nombre.length, 26); local.writeUInt16LE(0, 28);
        partes.push(local, nombre, datos);
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
        c.writeUInt16LE(hora, 12); c.writeUInt16LE(dia, 14); c.writeUInt32LE(crc, 16);
        c.writeUInt32LE(datos.length, 20); c.writeUInt32LE(datos.length, 24); c.writeUInt16LE(nombre.length, 28);
        c.writeUInt32LE(pos, 42);
        central.push(c, nombre);
        pos += 30 + nombre.length + datos.length;
    }
    const centralBuf = Buffer.concat(central);
    const fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(entradas.length, 8); fin.writeUInt16LE(entradas.length, 10);
    fin.writeUInt32LE(centralBuf.length, 12); fin.writeUInt32LE(pos, 16);
    return Buffer.concat([...partes, centralBuf, fin]);
}
module.exports = { crearZip, crc32 };
