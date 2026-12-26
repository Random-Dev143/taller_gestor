'use strict';
// Diagnóstico de migraciones SIN tocar la base real: copia %APPDATA%\GITaller\taller.db a una carpeta temporal, corre ahí las migraciones
// pendientes y cuenta cuál falla y por qué. Uso (desde gitaller-backend):   node scripts/diagnostico-migraciones.js [ruta\a\otro\taller.db]
const fs = require('fs');
const os = require('os');
const path = require('path');

const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const origen = process.argv[2] || path.join(base, process.env.GITALLER_APPDATA_FOLDER || 'GITaller', 'taller.db');
if (!fs.existsSync(origen)) { console.error(`No encuentro la base: ${origen}`); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-diag-'));
fs.mkdirSync(path.join(tmp, 'GITaller'));
for (const ext of ['', '-wal', '-shm']) {
    if (fs.existsSync(origen + ext)) fs.copyFileSync(origen + ext, path.join(tmp, 'GITaller', 'taller.db' + ext));
}
process.env.APPDATA = tmp;           // la conexión abre la COPIA, nunca la base real
delete process.env.GITALLER_APPDATA_FOLDER;

(async () => {
    const { all, get } = require('../db/connection');
    const { migrar } = require('../db/migrator');
    const antes = (await all(`SELECT id FROM schema_migrations ORDER BY id`).catch(() => [])).map(r => r.id);
    console.log(`Base copiada de: ${origen}`);
    console.log(`Migraciones registradas: ${antes.length}${antes.length ? ` (la última: ${antes[antes.length - 1]})` : ''}`);
    const dir = path.join(__dirname, '..', 'db', 'migrations');
    const pendientes = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => f.replace('.js', '')).filter(id => !antes.includes(id)).sort();
    console.log(`Pendientes en esta copia: ${pendientes.length ? pendientes.join(', ') : 'ninguna'}`);
    let falla = null;
    try { await migrar(); } catch (e) { falla = e; }
    const fin = await get(`SELECT name FROM sqlite_master WHERE name = 'fin_config'`).catch(() => null);
    console.log(falla
        ? `\n❌ FALLA la migración "${require('../db/migrator').estado.fallida?.id}": ${falla.message}\n${String(falla.stack || '').split('\n').slice(0, 6).join('\n')}`
        : '\n✅ Todas las migraciones corrieron bien sobre la copia.');
    console.log(`Tabla fin_config: ${fin ? 'existe' : 'NO existe'}`);
    console.log('\n(La base real no se modificó.)');
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* en Windows el archivo puede seguir abierto: es una carpeta temporal */ }
    process.exit(falla ? 2 : 0);
})();
