'use strict';
// Ficha de garantía (SRT de las tareas, falla desde el alta) y segunda ronda de seguridad:
// firmas con sesión, cierre de sesión real, bloqueo por equipo, registro sin filtrar cuentas y errores que no revelan la base.
const { get, post, put, del, loginAdmin, baseURL } = require('./helpers/api');
const errorHandler = require('../middlewares/errorHandler');

const s = Date.now().toString().slice(-6);
let admin;

beforeAll(async () => { admin = await loginAdmin(); });

describe('ficha de garantía', () => {
    test('la falla del cliente se carga desde el alta (OT sin turno) y las tareas con SRT cuentan como operaciones', async () => {
        const ot = `7${s}`;
        const r = await post('/api/ordenes', { ot, cliente: `CLI R2 ${s}`, patente: `R2${s}`, unidad: 'Stralis', asesor_legajo: 'ADMIN', tipo_servicio: 'reparacion_garantia', es_garantia: 1,
            falla_cliente: 'No arranca en frío', fecha_falla: '2026-12-20', kilometraje: 12000 }, { token: admin });
        expect(r.status).toBe(200);
        let v = (await get(`/api/cumplimiento/os/${ot}`, { token: admin })).data;
        expect(v.datos.falla_cliente).toBe('No arranca en frío');
        expect(v.datos.fecha_falla).toBe('2026-12-20');
        expect(v.faltantes.join(' ')).not.toMatch(/falla expresada|fecha de la falla/i);
        expect(v.faltantes.join(' ')).toMatch(/operación/i);   // todavía no hay ninguna

        const srt = await post('/api/srt', { codigo: `29${s.slice(0, 2)} 01 ${s.slice(2, 5)}`, descripcion: 'Diagnóstico de arranque', ut: 3 }, { token: admin });
        expect(srt.status).toBe(200);
        const mec = (await get('/api/legajos', { token: admin })).data[0];
        const t = await post(`/api/actividades/orden/${ot}`, { descripcion: 'diagnosticar', tiempo_estimado: 1, legajos_mecanicos: [mec.legajo], clase_servicio: 'ligero', srt_id: srt.data.id }, { token: admin });
        expect(t.status).toBe(200);

        v = (await get(`/api/cumplimiento/os/${ot}`, { token: admin })).data;
        expect(v.tareas_srt).toHaveLength(1);
        expect(v.tareas_srt[0]).toMatchObject({ ut: 3 });
        expect(v.faltantes.join(' ')).not.toMatch(/operación/i);   // la tarea con SRT ya cuenta

        // al traerla a la ficha deja de figurar como pendiente
        const g = await put(`/api/cumplimiento/os/${ot}`, { operaciones: [{ srt: v.tareas_srt[0].srt, descripcion: v.tareas_srt[0].descripcion, ut: 3, cargo: 'G', actividad_id: v.tareas_srt[0].actividad_id }] }, { token: admin });
        expect(g.status).toBe(200);
        v = (await get(`/api/cumplimiento/os/${ot}`, { token: admin })).data;
        expect(v.tareas_srt).toHaveLength(0);
        expect(v.operaciones.filter(o => !o.baja)).toHaveLength(1);
    });

    test('el código SRT acepta 9 caracteres con letras («MMPD00093») y rechaza otra longitud', async () => {
        const ot = `6${s}`;
        expect((await post('/api/ordenes', { ot, cliente: `CLI R3 ${s}`, patente: `R3${s}`, unidad: 'Stralis', asesor_legajo: 'ADMIN', tipo_servicio: 'reparacion_garantia', es_garantia: 1 }, { token: admin })).status).toBe(200);
        const ok = await put(`/api/cumplimiento/os/${ot}`, { operaciones: [{ srt: 'mmpd00093', descripcion: 'Op letras', ut: 2, cargo: 'G' }] }, { token: admin });
        expect(ok.status).toBe(200);
        const v = (await get(`/api/cumplimiento/os/${ot}`, { token: admin })).data;
        expect(v.operaciones[0].srt).toBe('MMPD00093');
        const mala = await put(`/api/cumplimiento/os/${ot}`, { operaciones: [{ srt: 'MMPD0009', descripcion: 'x', ut: 2, cargo: 'G' }] }, { token: admin });
        expect(mala.status).toBe(400);
        expect(mala.data.error).toMatch(/9 caracteres/);
    });

    test('el manejador de errores deja pasar lo que falta completar (solo en errores del cliente)', () => {
        let status = 0, cuerpo = null;
        const res = { status(c) { status = c; return this; }, json(b) { cuerpo = b; return this; } };
        const e = Object.assign(new Error('Falta algo'), { status: 409, faltantes: ['La falla.'], password: 'x' });
        const log = console.error; console.error = () => {};
        try { errorHandler(e, { method: 'POST', originalUrl: '/x' }, res, () => {}); } finally { console.error = log; }
        expect(status).toBe(409);
        expect(cuerpo.faltantes).toEqual(['La falla.']);
        expect(cuerpo.password).toBeUndefined();
    });

    test('un error interno de la base no le llega al usuario común', () => {
        let cuerpo = null;
        const res = { status() { return this; }, json(b) { cuerpo = b; return this; } };
        const log = console.error; console.error = () => {};
        try { errorHandler(new Error('SQLITE_CONSTRAINT: CHECK constraint failed: ordenes'), { method: 'GET', originalUrl: '/x', usuario: { rol_nombre: 'asesor', permisos: [] } }, res, () => {}); } finally { console.error = log; }
        expect(cuerpo.error).not.toMatch(/SQLITE|constraint|ordenes/i);
    });
});

describe('sesiones y cuentas', () => {
    const email = `r2${s}@test.com`;
    const crearUsuario = async () => {
        await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: 'Prueba R2', rol: 'asesor' }, { token: admin });
        const u = (await get('/api/usuarios', { token: admin })).data.find(x => x.email === email);
        await put(`/api/usuarios/${u.id}`, { estado: 'aprobado' }, { token: admin });
        return u;
    };

    test('al cerrar sesión el token anterior deja de servir; uno nuevo sí', async () => {
        await crearUsuario();
        const t1 = (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;
        expect((await get('/api/auth/me', { token: t1 })).data.loggedIn).toBe(true);
        expect((await post('/api/auth/logout', {}, { token: t1 })).status).toBe(200);
        expect((await get('/api/auth/me', { token: t1 })).data.loggedIn).toBe(false);
        expect((await post('/api/auth/refresh', {}, { token: t1 })).status).toBe(401);
        await new Promise(r => setTimeout(r, 1100));
        const t2 = (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;
        expect((await get('/api/auth/me', { token: t2 })).data.loggedIn).toBe(true);
    });

    test('al resetearle la contraseña, la sesión abierta se cae', async () => {
        const u = (await get('/api/usuarios', { token: admin })).data.find(x => x.email === email);
        await new Promise(r => setTimeout(r, 1100));
        const t = (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;
        expect((await get('/api/auth/me', { token: t })).data.loggedIn).toBe(true);
        await new Promise(r => setTimeout(r, 1100));
        expect((await put(`/api/usuarios/${u.id}/password`, { nueva_password: 'otraclave99' }, { token: admin })).status).toBe(200);
        expect((await get('/api/auth/me', { token: t })).data.loggedIn).toBe(false);
        expect((await post('/api/auth/refresh', {}, { token: t })).status).toBe(401);
    });

    test('registrar un email que ya existe responde igual que uno nuevo (no revela cuentas)', async () => {
        const nuevo = await post('/api/auth/register', { email: `nuevo${s}@test.com`, password: 'clave1234', nombre_completo: 'Nuevo' });
        const repetido = await post('/api/auth/register', { email, password: 'clave1234', nombre_completo: 'Otro' });
        expect(nuevo.status).toBe(200);
        expect(repetido.status).toBe(200);
        expect(repetido.data).toEqual(nuevo.data);
        const mayus = await post('/api/auth/register', { email: email.toUpperCase(), password: 'clave1234', nombre_completo: 'Otro' });
        expect(mayus.status).toBe(200);
        expect((await get('/api/usuarios', { token: admin })).data.filter(x => x.email.toLowerCase() === email).length).toBe(1);
        expect((await post('/api/auth/register', { email: 'sin-arroba', password: 'clave1234', nombre_completo: 'X' })).status).toBe(400);
    });
});

describe('firmas', () => {
    test('las firmas piden sesión y el logo del taller no', async () => {
        const base = baseURL();
        expect((await fetch(`${base}/firmas/1.png`)).status).toBe(401);
        expect((await fetch(`${base}/firmas/1.png?t=basura`)).status).toBe(401);
        const conSesion = await fetch(`${base}/firmas/no-existe-${s}.png?t=${admin}`);
        expect(conSesion.status).toBe(404);   // pasó la sesión; el archivo no existe
        expect((await fetch(`${base}/firmas/logo_taller.png`)).status).not.toBe(401);
    });
});

describe('feriados', () => {
    test('quien solo justifica ausencias puede ver los feriados pero no cambiarlos', async () => {
        await post('/api/roles', { nombre: `Justifica ${s}`, permisos: ['ausencia_justificar'] }, { token: admin });
        const rol = (await get('/api/roles', { token: admin })).data.find(r => r.nombre === `Justifica ${s}`);
        const email = `just${s}@test.com`;
        await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: 'Justifica', rol: 'asesor' }, { token: admin });
        const u = (await get('/api/usuarios', { token: admin })).data.find(x => x.email === email);
        await put(`/api/usuarios/${u.id}`, { estado: 'aprobado', rol_id: rol.id }, { token: admin });
        const token = (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;
        expect((await get('/api/feriados', { token })).status).toBe(200);
        expect((await post('/api/feriados', { fecha: '2027-05-25', descripcion: 'Prueba' }, { token })).status).toBe(403);
        expect((await del('/api/feriados/2027-05-25', { token })).status).toBe(403);
        expect((await post('/api/feriados', { fecha: '2027-05-25', descripcion: 'Prueba' }, { token: admin })).status).toBe(200);
        await del('/api/feriados/2027-05-25', { token: admin });
    });
});

describe('bloqueo de ingreso', () => {
    test('los intentos fallidos bloquean por email y equipo, y el admin sigue pudiendo entrar con su clave', async () => {
        for (let i = 0; i < 6; i++) await post('/api/auth/login', { email: `nadie${s}@test.com`, password: 'mala-clave' });
        const bloqueado = await post('/api/auth/login', { email: `nadie${s}@test.com`, password: 'mala-clave' });
        expect(bloqueado.status).toBe(429);
        expect((await post('/api/auth/login', { email: 'admin@gitaller.com', password: 'gitaller123' })).status).toBe(200);
    });
});
