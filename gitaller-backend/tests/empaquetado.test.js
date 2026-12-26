'use strict';
// ─── EMPAQUETADO CON pkg ─────────────────────────────────────────────
// Bug real que motivó este test: db/migrator.js descubre las migraciones en
// runtime (fs.readdirSync + require(path.join(dir, f))). `pkg`, que arma el
// .exe de producción, solo empaqueta lo que detecta por análisis estático de
// require('literal'), así que el directorio db/migrations NO quedaba dentro
// del ejecutable: en el .exe, migrar() fallaba al leer la carpeta y no
// corría NINGUNA migración (ni el seed, que va después). Con `node server.js`
// todo funcionaba perfecto, por eso ninguna prueba lo detectó.
//
// Síntoma en producción: columnas nuevas (ej: trabaja_sabados) que nunca se
// crearon -> "SQLITE_ERROR: no such column" al guardar Configuración, y el
// cron sin disparar acciones. Reproducido con pkg real: "Directory
// .../db/migrations was not included into executable at compilation stage".
//
// No se corre pkg acá (descarga binarios base, es lento): se verifica la
// configuración que lo hace funcionar.

const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const pkgJson = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));

describe('Empaquetado con pkg', () => {
    test('las migraciones están declaradas como assets (si no, el .exe no corre ninguna migración)', () => {
        const assets = (pkgJson.pkg && pkgJson.pkg.assets) || [];
        expect(assets).toContain('db/migrations/**/*.js');
    });

    test('todo lo que una migración carga con require entra al .exe (pkg no sigue los require de los assets: tiene que estar en assets o requerido estáticamente desde migrator.js)', () => {
        // Bug real: 050_contabilidad requiere ../plan_base, que solo ella usaba -> no entró al .exe -> migrar() fallaba al cargar la 050
        // y no se aplicaba NINGUNA migración nueva (045 en adelante) sin ningún aviso.
        const assets = ((pkgJson.pkg && pkgJson.pkg.assets) || []).map(a => path.normalize(a));
        const dirMig = path.join(RAIZ, 'db', 'migrations');
        const migrator = fs.readFileSync(path.join(RAIZ, 'db', 'migrator.js'), 'utf8');
        const sinCubrir = [];
        for (const f of fs.readdirSync(dirMig).filter(x => x.endsWith('.js'))) {
            const txt = fs.readFileSync(path.join(dirMig, f), 'utf8');
            for (const m of txt.matchAll(/require\(\s*'(\.{1,2}\/[^']+)'\s*\)/g)) {
                const destino = path.relative(RAIZ, path.resolve(dirMig, m[1])).replace(/\.js$/, '') + '.js';
                if (destino.startsWith(path.join('db', 'migrations') + path.sep)) continue;   // otra migración: ya es asset
                const asset = assets.includes(path.normalize(destino));
                const estatico = migrator.includes(`require('./${path.basename(destino, '.js')}')`);
                if (!asset && !estatico) sinCubrir.push(`${f} -> ${destino}`);
            }
        }
        expect(sinCubrir).toEqual([]);
    });

    test('la plantilla de la planilla NPS está declarada como asset y existe en disco', () => {
        // services/reporte-nps.service.js la lee en runtime con fs (no con require):
        // si no está en pkg.assets, el .exe falla recién al generar el informe.
        const assets = (pkgJson.pkg && pkgJson.pkg.assets) || [];
        expect(assets).toContain('templates/**/*');
        expect(fs.existsSync(path.join(RAIZ, 'templates', 'planilla_nps.xlsx'))).toBe(true);
    });

    test('exceljs no arrastra dependencias que pkg no puede empaquetar (traverse fijado en 0.3.9)', () => {
        // exceljs -> unzipper -> binary -> chainsaw -> traverse. La 0.3.10 de traverse
        // agrega una cadena de paquetes con "exports" que pkg no incluye en el .exe
        // ("Cannot find module .../generator-function/index.js" al generar la planilla NPS).
        expect((pkgJson.overrides || {}).traverse).toBe('0.3.9');
        // Se resuelve desde chainsaw (que es quien lo pide): npm puede dejarlo anidado.
        const desdeChainsaw = path.dirname(require.resolve('chainsaw'));
        const v = require(require.resolve('traverse/package.json', { paths: [desdeChainsaw] })).version;
        expect(v).toBe('0.3.9');
    });

    test('hay migraciones en disco que ese glob cubre', () => {
        const archivos = fs.readdirSync(path.join(RAIZ, 'db', 'migrations')).filter(f => f.endsWith('.js'));
        expect(archivos.length).toBeGreaterThan(0);
    });

    test('no hay otros require() dinámicos en el backend fuera de los ya cubiertos por assets', () => {
        // Un require() con argumento que no es un string literal no es
        // detectable por pkg: el archivo no se incluye en el .exe y falla
        // recién en producción. Si agregás uno, declaralo en pkg.assets (o
        // pkg.scripts) y sumalo a esta lista.
        const PERMITIDOS = new Set([path.join('db', 'migrator.js')]);
        const IGNORAR_DIRS = new Set(['node_modules', 'tests', 'dist', 'backups', 'firmas']);

        const encontrados = [];
        (function recorrer(dir) {
            for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
                if (entrada.isDirectory()) {
                    if (!IGNORAR_DIRS.has(entrada.name)) recorrer(path.join(dir, entrada.name));
                } else if (entrada.name.endsWith('.js') && !entrada.name.endsWith('.test.js')) {
                    const ruta = path.join(dir, entrada.name);
                    const relativa = path.relative(RAIZ, ruta);
                    const lineas = fs.readFileSync(ruta, 'utf8').split('\n');
                    lineas.forEach((linea, i) => {
                        const sinComentario = linea.replace(/\/\/.*$/, '');
                        if (/\brequire\(\s*(?!['"])/.test(sinComentario) && !PERMITIDOS.has(relativa)) {
                            encontrados.push(`${relativa}:${i + 1}: ${linea.trim()}`);
                        }
                    });
                }
            }
        })(RAIZ);

        expect(encontrados).toEqual([]);
    });
});
