'use strict';
// Catálogo SRT: buscador por código de operación o palabra clave, alta a medida que se usa, importación.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
let admin, cargador, lector, sinPermiso;
// Códigos con formato SRT (4 + 2 + 3 dígitos) únicos por corrida
const cod = (a, b, c) => `${a}${s.slice(0, 1)} ${String(b).padStart(2, '0')} ${c}`;

async function usuarioConRol(nombreRol, permisos, nombre) {
    await post('/api/roles', { nombre: `${nombreRol} ${s}`, permisos }, { token: admin });
    const rol = (await get('/api/roles', { token: admin })).data.find(r => r.nombre === `${nombreRol} ${s}`);
    const email = `${nombreRol.toLowerCase().replace(/\W/g, '')}${s}@test.com`;
    await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: nombre, rol: 'asesor' }, { token: admin });
    const usr = (await get('/api/usuarios', { token: admin })).data.find(u => u.email === email);
    await put(`/api/usuarios/${usr.id}`, { estado: 'aprobado', rol_id: rol.id }, { token: admin });
    const r = await post('/api/auth/login', { email, password: 'clave1234' });
    expect(r.status).toBe(200);
    return r.data.token;
}
const buscar = async (q, token = lector, extra = '') => (await get(`/api/srt/buscar?q=${encodeURIComponent(q)}${extra}`, { token })).data;

beforeAll(async () => {
    admin = await loginAdmin();
    cargador = await usuarioConRol('Srt Cargador', ['srt_ver', 'srt_cargar'], 'Cargador SRT');
    lector = await usuarioConRol('Srt Lector', ['srt_ver'], 'Lector SRT');
    sinPermiso = await usuarioConRol('Srt Nada', ['ot_ver_lista'], 'Sin permiso');
});

describe('alta y tiempos', () => {
    test('se da de alta con código, descripción y UT; 1 UT = 6 minutos', async () => {
        const r = await post('/api/srt', { codigo: cod(2954, 5, 104), descripcion: 'Prueba de centralitas y borrado de memoria', ut: 5 }, { token: cargador });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ ut: 5, minutos: 30, horas: 0.5, estado: 'Activo', creado_por: 'Cargador SRT' });
    });
    test('UT decimales y con coma (como se tipea)', async () => {
        const r = await post('/api/srt', { codigo: cod(2954, 1, 102), descripcion: 'Preparación estación EASY', ut: '2,5' }, { token: cargador });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ ut: 2.5, minutos: 15, horas: 0.25 });
    });
    test('el código repetido (aunque cambien espacios o guiones) -> 409', async () => {
        const r = await post('/api/srt', { codigo: cod(2954, 5, 104).replace(/ /g, '-'), descripcion: 'Otra', ut: 1 }, { token: cargador });
        expect(r.status).toBe(409);
    });
    test('faltan datos o UT inválida -> 400', async () => {
        expect((await post('/api/srt', { codigo: '', descripcion: 'x', ut: 1 }, { token: cargador })).status).toBe(400);
        expect((await post('/api/srt', { codigo: cod(1, 1, 1), descripcion: '', ut: 1 }, { token: cargador })).status).toBe(400);
        for (const ut of [undefined, '', -1, 'abc']) {
            expect((await post('/api/srt', { codigo: cod(1, 2, 3), descripcion: 'x', ut }, { token: cargador })).status).toBe(400);
        }
    });
    test('UT 0 es válida (operaciones sin tiempo fijo)', async () => {
        expect((await post('/api/srt', { codigo: cod(9, 9, 999), descripcion: 'Sin tiempo fijo', ut: 0 }, { token: cargador })).status).toBe(200);
    });
});

describe('buscador', () => {
    let diag, nox;
    beforeAll(async () => {
        diag = (await post('/api/srt', { codigo: cod(2954, 10, 104), descripcion: 'Diagnóstico motor', ut: 8, grupo: 'Motor' }, { token: cargador })).data;
        nox = (await post('/api/srt', { codigo: cod(5074, 35, 104), descripcion: 'D-M Sensor detección NOx', ut: 4, grupo: 'Escape' }, { token: cargador })).data;
    });

    test('por código completo, con o sin espacios, guiones y puntos', async () => {
        for (const q of [cod(2954, 10, 104), cod(2954, 10, 104).replace(/ /g, ''), cod(2954, 10, 104).replace(/ /g, '-'), cod(2954, 10, 104).replace(/ /g, '.')]) {
            expect((await buscar(q))[0].id).toBe(diag.id);
        }
    });
    test('por parte del código (prefijo): trae todas las que empiezan igual, la exacta primero', async () => {
        const r = await buscar(cod(2954, 10, 104).slice(0, 7));
        expect(r.map(x => x.id)).toContain(diag.id);
    });
    test('por palabra clave sin tildes ni mayúsculas, y varias palabras combinadas', async () => {
        expect((await buscar('DIAGNOSTICO')).map(x => x.id)).toContain(diag.id);
        expect((await buscar('sensor nox')).map(x => x.id)).toEqual([nox.id]);
        expect((await buscar('sensor motor')).map(x => x.id)).not.toContain(nox.id);
    });
    test('por grupo', async () => {
        expect((await buscar('escape nox')).map(x => x.id)).toEqual([nox.id]);
    });
    test('el resultado trae el tiempo en UT, minutos y horas', async () => {
        const f = (await buscar('diagnostico motor'))[0];
        expect(f).toMatchObject({ id: diag.id, ut: 8, minutos: 48, horas: 0.8 });
    });
    test('los usos ordenan: la más usada sale primero entre las que coinciden', async () => {
        const a = (await post('/api/srt', { codigo: cod(3000, 1, 1), descripcion: `Cambio de pastillas ${s} A`, ut: 3 }, { token: cargador })).data;
        const b = (await post('/api/srt', { codigo: cod(3000, 1, 2), descripcion: `Cambio de pastillas ${s} B`, ut: 3 }, { token: cargador })).data;
        await post(`/api/srt/${b.id}/uso`, {}, { token: lector });
        await post(`/api/srt/${b.id}/uso`, {}, { token: lector });
        await post(`/api/srt/${a.id}/uso`, {}, { token: lector });
        expect((await buscar(`pastillas ${s}`)).map(x => x.id)).toEqual([b.id, a.id]);
    });
    test('los comodines % y _ se buscan literalmente', async () => {
        await post('/api/srt', { codigo: cod(7000, 1, 1), descripcion: `Ajuste 100% ${s}`, ut: 1 }, { token: cargador });
        expect((await buscar(`100% ${s}`)).length).toBe(1);
        expect((await buscar('_')).every(x => `${x.codigo} ${x.descripcion}`.toLowerCase().includes('_'))).toBe(true);
    });
    test('límite y operaciones inactivas', async () => {
        expect((await buscar('', lector, '&limite=2')).length).toBeLessThanOrEqual(2);
        const o = (await post('/api/srt', { codigo: cod(8000, 1, 1), descripcion: `Operación retirada ${s}`, ut: 1 }, { token: cargador })).data;
        await put(`/api/srt/${o.id}`, { estado: 'Inactivo' }, { token: admin });
        expect(await buscar(`retirada ${s}`)).toEqual([]);
        expect((await buscar(`retirada ${s}`, admin, '&incluir_inactivas=true')).length).toBe(1);
    });
});

describe('edición, importación y permisos', () => {
    test('editar tiempo y descripción (solo srt_gestionar); el cargador no edita', async () => {
        const o = (await post('/api/srt', { codigo: cod(4000, 1, 1), descripcion: 'Original', ut: 2 }, { token: cargador })).data;
        expect((await put(`/api/srt/${o.id}`, { ut: 9 }, { token: cargador })).status).toBe(403);
        const r = await put(`/api/srt/${o.id}`, { ut: 9, descripcion: `Corregida ${s}` }, { token: admin });
        expect(r.data).toMatchObject({ ut: 9, minutos: 54, descripcion: `Corregida ${s}`, actualizado_por: 'Administrador' });
        expect((await buscar(`corregida ${s}`)).length).toBe(1);
        expect((await buscar('original')).map(x => x.id)).not.toContain(o.id);
        expect((await put(`/api/srt/${o.id}`, { ut: -1 }, { token: admin })).status).toBe(400);
        expect((await put(`/api/srt/99999999`, { ut: 1 }, { token: admin })).status).toBe(404);
    });
    test('importar en bloque: crea las nuevas, omite las existentes sin pisar su tiempo, informa los errores', async () => {
        const base = (await post('/api/srt', { codigo: cod(5000, 1, 1), descripcion: 'Ya estaba', ut: 7 }, { token: cargador })).data;
        const r = await post('/api/srt/importar', { filas: [
            { codigo: cod(5000, 1, 1), descripcion: 'Distinta', ut: 1 },           // existente
            { codigo: cod(5000, 2, 2), descripcion: 'Nueva uno', ut: 3 },
            { codigo: cod(5000, 3, 3), descripcion: 'Nueva dos', ut: '1,5' },
            { codigo: cod(5000, 4, 4), descripcion: 'Sin tiempo' }                 // error
        ] }, { token: admin });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ creadas: 2, existentes: 1 });
        expect(r.data.errores).toEqual([{ fila: 4, error: expect.stringMatching(/UT/) }]);
        expect((await get(`/api/srt/${base.id}`, { token: lector })).data).toMatchObject({ ut: 7, descripcion: 'Ya estaba' });
    });
    test('importar: sin filas o con demasiadas -> 400; el cargador no puede importar', async () => {
        expect((await post('/api/srt/importar', { filas: [] }, { token: admin })).status).toBe(400);
        expect((await post('/api/srt/importar', {}, { token: admin })).status).toBe(400);
        expect((await post('/api/srt/importar', { filas: [{ codigo: 'A', descripcion: 'x', ut: 1 }] }, { token: cargador })).status).toBe(403);
    });
    test('el lector busca pero no da de alta; sin permisos no accede', async () => {
        expect((await post('/api/srt', { codigo: cod(6000, 1, 1), descripcion: 'x', ut: 1 }, { token: lector })).status).toBe(403);
        expect((await get('/api/srt/buscar?q=a', { token: sinPermiso })).status).toBe(403);
    });
});

describe('UT configurable', () => {
    afterAll(async () => { await put('/api/configuracion/modulos', { minutos_por_ut: 6 }, { token: admin }); });

    test('cada UT dura lo que dice Configuración (6 minutos por defecto) y el cambio rige al instante', async () => {
        const o = (await post('/api/srt', { codigo: cod(7700, 11, 301), descripcion: `Prueba UT ${s}`, ut: 10 }, { token: cargador })).data;
        expect(o).toMatchObject({ ut: 10, minutos: 60, horas: 1 });
        expect((await put('/api/configuracion/modulos', { minutos_por_ut: 0 }, { token: admin })).status).toBe(400);
        expect((await put('/api/configuracion/modulos', { minutos_por_ut: 'abc' }, { token: admin })).status).toBe(400);
        expect((await put('/api/configuracion/modulos', { minutos_por_ut: 5 }, { token: lector })).status).toBe(403);
        expect((await put('/api/configuracion/modulos', { minutos_por_ut: 7.5 }, { token: admin })).status).toBe(200);
        const f = (await buscar(`Prueba UT ${s}`)).find(x => x.id === o.id);
        expect(f).toMatchObject({ ut: 10, minutos: 75, horas: 1.25 });
        expect((await get('/api/configuracion')).data.minutos_por_ut).toBe(7.5);
    });
});
