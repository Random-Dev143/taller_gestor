'use strict';
// Cifrado de los backups (AES-256-GCM, por flujo: sirve para bases grandes sin cargarlas en memoria).
// Formato del archivo .enc:  "GTBK1\n" (6 bytes) | iv (12) | datos cifrados | etiqueta de autenticación (16).
// La clave (32 bytes al azar) vive en backup.key, al lado de la base. Ojo: sin esa clave el backup NO se puede abrir.
// Si la PC se rompe se pierde la clave junto con la base: por eso hay que guardar una copia aparte (ver docs/seguridad.md).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');

const MAGIA = Buffer.from('GTBK1\n');
const TAG = 16, IV = 12;

function claveBackup(dir) {
    const ruta = path.join(dir, 'backup.key');
    if (fs.existsSync(ruta)) {
        const hex = fs.readFileSync(ruta, 'utf8').trim();
        if (/^[0-9a-f]{64}$/i.test(hex)) return Buffer.from(hex, 'hex');
        throw new Error('El archivo backup.key está dañado (tiene que tener 64 caracteres hexadecimales).');
    }
    const clave = crypto.randomBytes(32);
    fs.writeFileSync(ruta, clave.toString('hex'), { mode: 0o600 });
    return clave;
}

async function cifrarArchivo(origen, destino, clave) {
    const iv = crypto.randomBytes(IV);
    const cifrador = crypto.createCipheriv('aes-256-gcm', clave, iv);
    const salida = fs.createWriteStream(destino);
    salida.write(Buffer.concat([MAGIA, iv]));
    await pipeline(fs.createReadStream(origen), cifrador, salida, { end: false });
    await new Promise((ok, mal) => salida.end(cifrador.getAuthTag(), (e) => (e ? mal(e) : ok())));
}

async function descifrarArchivo(origen, destino, clave) {
    const { size } = fs.statSync(origen);
    if (size < MAGIA.length + IV + TAG) throw new Error('El archivo es demasiado corto para ser un backup cifrado.');
    const fd = fs.openSync(origen, 'r');
    const cabecera = Buffer.alloc(MAGIA.length + IV), tag = Buffer.alloc(TAG);
    fs.readSync(fd, cabecera, 0, cabecera.length, 0);
    fs.readSync(fd, tag, 0, TAG, size - TAG);
    fs.closeSync(fd);
    if (!cabecera.subarray(0, MAGIA.length).equals(MAGIA)) throw new Error('El archivo no es un backup cifrado de GITaller.');
    const descifrador = crypto.createDecipheriv('aes-256-gcm', clave, cabecera.subarray(MAGIA.length));
    descifrador.setAuthTag(tag);
    await pipeline(fs.createReadStream(origen, { start: cabecera.length, end: size - TAG - 1 }), descifrador, fs.createWriteStream(destino));
}

module.exports = { claveBackup, cifrarArchivo, descifrarArchivo };
