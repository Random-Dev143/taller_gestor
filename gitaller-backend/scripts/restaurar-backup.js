#!/usr/bin/env node
'use strict';
// Abre un backup cifrado (.db.enc) y deja la base común (.db) lista para usar.
//   node scripts/restaurar-backup.js <archivo.db.enc> <salida.db> [clave-hex | ruta-de-backup.key]
// Sin clave, busca backup.key al lado del archivo cifrado.
const fs = require('fs');
const path = require('path');
const { descifrarArchivo } = require('../utils/backup-cifrado');

(async () => {
    const [origen, destino, claveArg] = process.argv.slice(2);
    if (!origen || !destino) { console.error('Uso: node scripts/restaurar-backup.js <archivo.db.enc> <salida.db> [clave]'); process.exit(1); }
    let hex = claveArg || path.join(path.dirname(path.resolve(origen)), '..', 'backup.key');
    if (!/^[0-9a-f]{64}$/i.test(hex)) {
        if (!fs.existsSync(hex)) { console.error('No encuentro la clave. Pasala como tercer argumento (64 caracteres) o indicá la ruta de backup.key.'); process.exit(1); }
        hex = fs.readFileSync(hex, 'utf8').trim();
    }
    try {
        await descifrarArchivo(origen, destino, Buffer.from(hex, 'hex'));
        console.log(`Listo: ${destino}`);
    } catch (e) {
        try { fs.unlinkSync(destino); } catch (_) { /* no se llegó a crear */ }
        console.error(`No se pudo abrir el backup: ${e.message}`);
        process.exit(1);
    }
})();
