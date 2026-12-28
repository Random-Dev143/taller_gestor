'use strict';
// El mecánico puede informar su trabajo aunque el jefe ya haya cerrado (controlado) la OT: es un cambio auditado, con causa.
const { get, post, put, loginAdmin } = require('./helpers/api');
const { baseURL } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
const L1 = `IC${s}`;
const OT = `67${s}`;
let admin, mec, actId;

const conCausa = (token, causa) => ({ token, headers: causa === null ? { 'X-Causa': '' } : { 'X-Causa': encodeURIComponent(causa) } });

beforeAll(async () => {
    admin = await loginAdmin();
    await post('/api/legajos', { legajo: L1, nombre: 'Mec Informa', rol: 'mecanico' }, { token: admin });
    const nombreRol = `Rol Informa ${s}`;
    await post('/api/roles', { nombre: nombreRol, permisos: ['ot_ver_lista', 'tarea_ver_propias', 'tarea_operar'] }, { token: admin });
    const rol = (await get('/api/roles', { token: admin })).data.find(r => r.nombre === nombreRol);
    const email = `inf${s}@test.com`;
    await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: 'Mec Informa', rol: 'mecanico' }, { token: admin });
    const usr = (await get('/api/usuarios', { token: admin })).data.find(u => u.email === email);
    await put(`/api/usuarios/${usr.id}`, { estado: 'aprobado', rol_id: rol.id, legajo: L1 }, { token: admin });
    mec = (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;

    expect((await post('/api/ordenes', { ot: OT, cliente: `CLI INF ${s}`, patente: `INF${s}`, unidad: 'U', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin })).status).toBe(200);
    expect((await post(`/api/actividades/orden/${OT}`, { descripcion: 'Cambio de aceite', tiempo_estimado: 1, legajos_mecanicos: [L1], jefe_legajo: 'ADMIN' }, { token: admin })).status).toBe(200);
    const acts = (await get(`/api/actividades/mecanico/${L1}`, { token: admin })).data;
    actId = acts.find(a => a.ot === OT).id;
    // el jefe controla la OT sin que el mecánico haya informado: la tarea queda «Cerrada por Jefe»
    expect((await post(`/api/ordenes/${OT}/controlar`, { jefe_legajo: 'ADMIN' }, { token: admin })).status).toBe(200);
});

test('con la OT controlada, el mecánico recibe el pedido de causa (428) y no un rechazo mudo', async () => {
    const r = await post(`/api/ordenes/${OT}/aportes`, { legajo: L1, actividades: 'Cambié el aceite', horas: 0 }, conCausa(mec, null));
    expect(r.status).toBe(428);
    expect(r.data.requiere_causa).toBe(true);
});

test('con la causa, el mecánico informa: causa de la OT, aporte y cierre de su parte', async () => {
    const h = conCausa(mec, 'Informe tardío del mecánico');
    const a = await put(`/api/ordenes/${OT}/explicacion`, { causa: 'Aceite degradado' }, h);
    expect(a.status).toBe(200);
    const b = await post(`/api/ordenes/${OT}/aportes`, { legajo: L1, actividades: 'Cambié el aceite', horas: 0 }, h);
    expect(b.status).toBe(200);
    const c = await post(`/api/actividades/${actId}/estado`, { nuevo_estado: 'Finalizada', legajo_mecanico: L1 }, h);
    expect(c.status).toBe(200);
    const det = (await get(`/api/ordenes/${OT}`, { token: admin })).data;
    expect(det.aportes.some(x => x.legajo === L1 && /aceite/.test(x.actividades))).toBe(true);
    // su parte quedó finalizada: ya no figura entre sus tareas pendientes
    expect((await get(`/api/actividades/mecanico/${L1}`, { token: admin })).data.find(x => x.id === actId)).toBeUndefined();
});
