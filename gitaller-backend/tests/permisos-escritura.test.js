'use strict';
// Auditoría de seguridad: quien solo puede VER no puede escribir, y «gestionar usuarios» no alcanza para volverse administrador.
const { get, post, put, del, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin;

async function usuarioCon(nombre, permisos) {
    await post('/api/roles', { nombre: `${nombre} ${s}`, permisos }, { token: admin });
    const rol = (await get('/api/roles', { token: admin })).data.find((r) => r.nombre === `${nombre} ${s}`);
    const email = `${nombre.toLowerCase()}${s}@test.com`;
    await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: nombre, rol: 'asesor' }, { token: admin });
    const u = (await get('/api/usuarios', { token: admin })).data.find((x) => x.email === email);
    await put(`/api/usuarios/${u.id}`, { estado: 'aprobado', rol_id: rol.id }, { token: admin });
    const token = (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;
    return { token, id: u.id };
}
const bodyOT = (ot, patente) => ({ ot, cliente: `CLI SEG ${s}`, patente, unidad: 'Stralis', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' });

beforeAll(async () => { admin = await loginAdmin(); });

describe('órdenes de trabajo', () => {
    test('el mecánico (solo ve la lista) no puede crear, editar, cambiar el estado ni controlar', async () => {
        const mec = (await usuarioCon('Mecanico', ['ot_ver_lista', 'tarea_ver_propias', 'tarea_operar'])).token;
        const ot = `6${s}`;
        expect((await post('/api/ordenes', bodyOT(ot, `SA${s}`), { token: admin })).status).toBe(200);
        expect((await post('/api/ordenes', bodyOT(`5${s}`, `SB${s}`), { token: mec })).status).toBe(403);
        expect((await put(`/api/ordenes/${ot}`, { observaciones: 'x' }, { token: mec })).status).toBe(403);
        expect((await post(`/api/ordenes/${ot}/estado`, { estado: 'Finalizada' }, { token: mec })).status).toBe(403);
        expect((await put(`/api/ordenes/${ot}/estado`, { estado: 'Finalizada' }, { token: mec })).status).toBe(403);
        expect((await post(`/api/ordenes/${ot}/espera`, { tipo: 'repuestos' }, { token: mec })).status).toBe(403);
        expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token: mec })).status).toBe(403);
        expect((await put('/api/ordenes/aportes/1', { actividades: 'x', horas: 1 }, { token: mec })).status).toBe(403);
        // lo que sí puede: ver y dejar su explicación
        expect((await get(`/api/ordenes/${ot}`, { token: mec })).status).toBe(200);
    });
    test('con su permiso propio, cada rol puede lo suyo', async () => {
        const ase = (await usuarioCon('Asesor', ['ot_ver_lista', 'ot_crear', 'ot_editar', 'ot_cambiar_estado'])).token;
        const ot = `4${s}`;
        expect((await post('/api/ordenes', bodyOT(ot, `SC${s}`), { token: ase })).status).toBe(200);
        expect((await put(`/api/ordenes/${ot}`, { observaciones: 'ok' }, { token: ase })).status).toBe(200);
        expect((await put(`/api/ordenes/${ot}/estado`, { estado: 'Espera de Repuestos' }, { token: ase })).status).toBe(200);
    });
});

describe('agenda, legajos y tareas', () => {
    test('quien solo ve no escribe', async () => {
        const ag = (await usuarioCon('AgVer', ['agenda_ver'])).token;
        expect((await post('/api/unidades', { patente: `SD${s}`, cliente: 'HACK SA', unidad: 'x' }, { token: ag })).status).toBe(403);
        expect((await put('/api/unidades/1', { cliente: 'X', unidad: 'x' }, { token: ag })).status).toBe(403);
        expect((await del('/api/unidades/1', { token: ag })).status).toBe(403);
        const lg = (await usuarioCon('LegVer', ['legajo_ver'])).token;
        expect((await post('/api/legajos', { legajo: `H${s}`, nombre: 'Hack', rol: 'mecanico' }, { token: lg })).status).toBe(403);
        expect((await del('/api/legajos/ADMIN', { token: lg })).status).toBe(403);
        expect((await post('/api/legajos/excepciones', { legajo: 'ADMIN', fecha: '2026-12-31' }, { token: lg })).status).toBe(403);
        const tp = (await usuarioCon('TareaProp', ['tarea_ver_propias'])).token;
        expect((await post('/api/actividades/orden/0000', { descripcion: 'x', tiempo_estimado: 1, legajos_mecanicos: [] }, { token: tp })).status).toBe(403);
        expect((await del('/api/actividades/1', { token: tp })).status).toBe(403);
        expect((await put('/api/actividades/1', { descripcion: 'x' }, { token: tp })).status).toBe(403);
        expect((await post('/api/actividades/1/cerrar-jefe', {}, { token: tp })).status).toBe(403);
    });
    test('el que gestiona sí puede', async () => {
        const g = (await usuarioCon('LegGes', ['legajo_ver', 'legajo_gestionar'])).token;
        expect((await post('/api/legajos', { legajo: `G${s}`, nombre: 'Nuevo', rol: 'mecanico' }, { token: g })).status).toBe(200);
        expect((await del(`/api/legajos/G${s}`, { token: g })).status).toBe(200);
    });
});

describe('escalada de privilegios con «gestionar usuarios»', () => {
    test('no puede crear administradores, cambiarse el rol ni tocar al administrador', async () => {
        const gu = await usuarioCon('GestorUsr', ['usuario_gestionar']);
        expect((await post('/api/usuarios', { email: `esc${s}@test.com`, password: 'clave1234', nombre_completo: 'Esc', rol: 'admin' }, { token: gu.token })).status).toBe(403);
        const rolAdmin = (await get('/api/roles', { token: admin })).data.find((r) => r.nombre === 'Administrador');
        expect((await put(`/api/usuarios/${gu.id}`, { estado: 'aprobado', rol_id: rolAdmin.id }, { token: gu.token })).data.error).toMatch(/propio rol/);
        const adm = (await get('/api/usuarios', { token: admin })).data.find((u) => u.email === 'admin@gitaller.com');
        expect((await put(`/api/usuarios/${adm.id}/password`, { nueva_password: 'otraClave123' }, { token: gu.token })).status).toBe(403);
        expect((await del(`/api/usuarios/${adm.id}`, { token: gu.token })).status).toBe(403);
        expect((await put(`/api/usuarios/${adm.id}`, { estado: 'suspendido', rol_id: adm.rol_id }, { token: gu.token })).status).toBe(403);
        expect((await del(`/api/usuarios/${gu.id}`, { token: gu.token })).status).toBe(400);
        // con el administrador vigente: la contraseña de admin no cambió
        expect((await post('/api/auth/login', { email: 'admin@gitaller.com', password: 'gitaller123' })).status).toBe(200);
    });
    test('sí puede administrar a quien tiene sus mismos permisos o menos, y dar roles que él tiene', async () => {
        const gu = await usuarioCon('GestorDos', ['usuario_gestionar', 'ot_ver_lista']);
        const otro = await usuarioCon('Simple', ['ot_ver_lista']);
        expect((await put(`/api/usuarios/${otro.id}/password`, { nueva_password: 'nuevaClave456' }, { token: gu.token })).status).toBe(200);
        const rolSimple = (await get('/api/roles', { token: admin })).data.find((r) => r.nombre === `Simple ${s}`);
        expect((await put(`/api/usuarios/${otro.id}`, { estado: 'aprobado', rol_id: rolSimple.id }, { token: gu.token })).status).toBe(200);
        const rolAdmin = (await get('/api/roles', { token: admin })).data.find((r) => r.nombre === 'Administrador');
        expect((await put(`/api/usuarios/${otro.id}`, { estado: 'aprobado', rol_id: rolAdmin.id }, { token: gu.token })).status).toBe(403);
    });
});

describe('contraseña de fábrica', () => {
    test('el administrador con la clave de fábrica recibe el aviso; los demás no', async () => {
        const yo = (await get('/api/auth/me', { token: admin })).data.usuario;
        expect(yo.clave_por_defecto).toBe(true);
        const otro = await usuarioCon('SinAviso', ['ot_ver_lista']);
        expect((await get('/api/auth/me', { token: otro.token })).data.usuario.clave_por_defecto).toBeUndefined();
    });
});
