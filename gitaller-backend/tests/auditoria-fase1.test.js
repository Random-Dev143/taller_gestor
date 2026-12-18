'use strict';
// ─── FASE 1: identidad y auditoría ──────────────────────────────────
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { get, post, put, del, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
const OT = `77${s}`;
const OT2 = `78${s}`;
const L1 = `FA${s}`;
const L2 = `FB${s}`;
let admin;

async function usuarioConPermisos(sufijo, permisos, legajo) {
    const nombreRol = `Rol ${sufijo} ${s}`;
    await post('/api/roles', { nombre: nombreRol, permisos }, { token: admin });
    const rol = (await get('/api/roles', { token: admin })).data.find((r) => r.nombre === nombreRol);
    const email = `${sufijo}${s}@test.com`;
    await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: `Persona ${sufijo}`, rol: 'asesor' }, { token: admin });
    const usr = (await get('/api/usuarios', { token: admin })).data.find((u) => u.email === email);
    await put(`/api/usuarios/${usr.id}`, { estado: 'aprobado', rol_id: rol.id, legajo: legajo || null }, { token: admin });
    const r = await post('/api/auth/login', { email, password: 'clave1234' });
    expect(r.status).toBe(200);
    return r.data.token;
}

const bitacoraOT = async (ot) => (await get(`/api/cumplimiento/os/${ot}/revisiones`, { token: admin })).data.filas;
const sinCausa = { headers: { 'X-Causa': '' } };

beforeAll(async () => {
    admin = await loginAdmin();
    await post('/api/legajos', { legajo: L1, nombre: 'Mec Uno', rol: 'mecanico' }, { token: admin });
    await post('/api/legajos', { legajo: L2, nombre: 'Mec Dos', rol: 'mecanico' }, { token: admin });
    for (const ot of [OT, OT2]) {
        const r = await post('/api/ordenes', { ot, cliente: `CLI FASE1 ${s}`, patente: `FA${ot}`.slice(0, 8), unidad: 'U', asesor_legajo: 'ADMIN' }, { token: admin });
        expect(r.status).toBe(200);
    }
});

describe('bitácora', () => {
    test('un cambio queda asentado con antes, después y quién lo hizo', async () => {
        const r = await put(`/api/ordenes/${OT}`, { kilometraje: '12345' }, { token: admin });
        expect(r.status).toBe(200);
        await new Promise((ok) => setTimeout(ok, 400));
        const filas = await bitacoraOT(OT);
        const f = filas.find((x) => x.accion.startsWith('PUT'));
        expect(f).toBeTruthy();
        expect(f.usuario).toBeTruthy();
        expect(f.antes.orden.kilometraje).not.toBe('12345');
        expect(f.despues.orden.kilometraje).toBe('12345');
    });

    test('el alta de una OT queda asentada con su estado inicial', async () => {
        const f = (await bitacoraOT(OT)).find((x) => x.accion === 'POST /ordenes');
        expect(f).toBeTruthy();
        expect(f.antes).toBeNull();
        expect(f.despues.orden.ot).toBe(OT);
    });

    test('la cadena se verifica y no tiene contraseñas', async () => {
        await post('/api/usuarios', { email: `redac${s}@test.com`, password: 'SecretaMuy123', nombre_completo: 'Redac', rol: 'asesor' }, { token: admin });
        await new Promise((ok) => setTimeout(ok, 400));
        const v = await get('/api/cumplimiento/auditoria/verificar', { token: admin });
        expect(v.status).toBe(200);
        expect(v.data.ok).toBe(true);
        expect(v.data.total).toBeGreaterThan(1);
        const todo = await get('/api/cumplimiento/auditoria/bitacora?por_pagina=1000', { token: admin });
        expect(JSON.stringify(todo.data.filas)).not.toMatch(/SecretaMuy123/);
        expect(JSON.stringify(todo.data.filas)).toMatch(/\[oculto\]/);
    });

    test('la bitácora y las anclas requieren permisos; el texto de anclas se descarga', async () => {
        const sinPermiso = await usuarioConPermisos('sinaud', ['ot_ver_lista']);
        expect((await get('/api/cumplimiento/auditoria/bitacora', { token: sinPermiso })).status).toBe(403);
        expect((await get('/api/cumplimiento/auditoria/verificar', { token: sinPermiso })).status).toBe(403);
        const t = await get('/api/cumplimiento/auditoria/anclas.txt', { token: admin });
        expect(t.status).toBe(200);
        expect(String(t.data)).toMatch(/HOY;\d+;[0-9a-f]{64}/);
    });

    test('una baja conserva todo lo borrado (baja con respaldo)', async () => {
        await post('/api/legajos', { legajo: `Z${s}`, nombre: 'A Borrar', rol: 'mecanico' }, { token: admin });
        expect((await del(`/api/legajos/Z${s}`, { token: admin })).status).toBeLessThan(300);
        await new Promise((ok) => setTimeout(ok, 400));
        const r = await get(`/api/cumplimiento/auditoria/bitacora?entidad=legajo&entidad_id=Z${s}`, { token: admin });
        const baja = r.data.filas.find((x) => x.accion.startsWith('DELETE'));
        expect(baja.antes.nombre).toBe('A Borrar');
    });

    test('detecta una alteración: la base la rechaza y, si se saltea, la verificación marca la primera fila rota', () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bit-'));
        const script = `
            const { get, run } = require('./config/database');
            const b = require('./modules/auditoria/bitacora.service');
            (async () => {
                for (let i = 0; i < 100; i++) { try { await get('SELECT 1 FROM bitacora LIMIT 1'); await get('SELECT 1 FROM cumplimiento_config LIMIT 1'); break; } catch (_) { await new Promise(r => setTimeout(r, 150)); } }
                for (const n of [1, 2, 3]) await b.registrar({ entidad: 'x', entidad_id: String(n), accion: 'A' + n, despues: { n, password: 'abc' }, usuario: 'u' });
                const out = {};
                out.limpia = (await b.verificar()).ok;
                try { await run("UPDATE bitacora SET causa='hack' WHERE id=2"); out.update = 'permitido'; } catch (e) { out.update = 'rechazado'; }
                try { await run("DELETE FROM bitacora WHERE id=3"); out.delete = 'permitido'; } catch (e) { out.delete = 'rechazado'; }
                await run('DROP TRIGGER bitacora_no_update');
                await run("UPDATE bitacora SET causa='hack' WHERE id=2");
                const v = await b.verificar();
                out.ok = v.ok; out.rota = v.primera_rota && v.primera_rota.id;
                console.log('RESULTADO:' + JSON.stringify(out));
                process.exit(0);
            })();`;
        const out = execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), env: { ...process.env, APPDATA: tmp, JWT_SECRET: 'x'.repeat(40) }, encoding: 'utf8', timeout: 60000 });
        const r = JSON.parse(out.split('RESULTADO:')[1].trim());
        expect(r).toEqual({ limpia: true, update: 'rechazado', delete: 'rechazado', ok: false, rota: 2 });
    });
});

describe('OT controlada: causa obligatoria', () => {
    test('sin causa responde 428; con causa se modifica y la causa queda en la bitácora', async () => {
        expect((await post(`/api/ordenes/${OT}/controlar`, { jefe_legajo: 'ADMIN' }, { token: admin })).status).toBe(200);
        const sin = await put(`/api/ordenes/${OT}`, { kilometraje: '999' }, { token: admin, ...sinCausa });
        expect(sin.status).toBe(428);
        expect(sin.data.requiere_causa).toBe(true);
        const con = await put(`/api/ordenes/${OT}`, { kilometraje: '999' }, { token: admin, headers: { 'X-Causa': 'Error de tipeo del km' } });
        expect(con.status).toBe(200);
        await new Promise((ok) => setTimeout(ok, 400));
        const f = (await bitacoraOT(OT)).find((x) => x.causa === 'Error de tipeo del km');
        expect(f).toBeTruthy();
        expect(f.antes.orden.kilometraje).toBe('12345');
    });

    test('una OT abierta no pide causa', async () => {
        expect((await put(`/api/ordenes/${OT2}`, { kilometraje: '1' }, { token: admin, ...sinCausa })).status).toBe(200);
    });
});

describe('sellado y habilitación de dos personas', () => {
    let solicitante, personaB, hab;
    beforeAll(async () => {
        solicitante = await usuarioConPermisos('soli', ['ot_editar', 'ot_ver_lista']);
        personaB = await usuarioConPermisos('pb', ['os_habilitar_b', 'ot_ver_lista']);
    });

    test('solo se sella una OT finalizada y controlada', async () => {
        expect((await post(`/api/cumplimiento/os/${OT2}/sellar`, {}, { token: admin })).status).toBe(400);
        expect((await post(`/api/cumplimiento/os/${OT}/sellar`, {}, { token: admin })).status).toBe(200);
        expect((await post(`/api/cumplimiento/os/${OT}/sellar`, {}, { token: admin })).status).toBe(409);
    });

    test('sellada, no se modifica sin habilitación (423)', async () => {
        const r = await put(`/api/ordenes/${OT}`, { kilometraje: '1000' }, { token: admin });
        expect(r.status).toBe(423);
        expect(r.data.sellada).toBe(true);
    });

    test('pedir exige causa; el solicitante no se aprueba a sí mismo; una persona no completa los dos puestos', async () => {
        expect((await post(`/api/cumplimiento/os/${OT}/habilitaciones`, { causa: 'corta' }, { token: solicitante })).status).toBe(400);
        const p = await post(`/api/cumplimiento/os/${OT}/habilitaciones`, { causa: 'Corrección de kilometraje por error de carga' }, { token: solicitante });
        expect(p.status).toBe(200);
        hab = p.data.id;
        expect((await post(`/api/cumplimiento/habilitaciones/${hab}/aprobar`, { password: 'gitaller123' }, { token: solicitante })).status).toBe(403);
        expect((await post(`/api/cumplimiento/habilitaciones/${hab}/aprobar`, { password: 'mala' }, { token: admin })).status).toBe(401);
        const a = await post(`/api/cumplimiento/habilitaciones/${hab}/aprobar`, { password: 'gitaller123' }, { token: admin });
        expect(a.status).toBe(200);
        expect(a.data.estado).toBe('pendiente');
        expect((await post(`/api/cumplimiento/habilitaciones/${hab}/aprobar`, { password: 'gitaller123' }, { token: admin })).status).toBe(409);
        expect((await put(`/api/ordenes/${OT}`, { kilometraje: '1000' }, { token: admin })).status).toBe(423);
    });

    test('con las dos aprobaciones se habilita, vale una vez y queda todo en la bitácora', async () => {
        const b = await post(`/api/cumplimiento/habilitaciones/${hab}/aprobar`, { password: 'clave1234' }, { token: personaB });
        expect(b.status).toBe(200);
        expect(b.data.estado).toBe('habilitada');
        expect(new Date(b.data.vence_en) - new Date(b.data.habilitada_en)).toBe(30 * 60000);
        expect((await put(`/api/ordenes/${OT}`, { kilometraje: '1000' }, { token: admin })).status).toBe(200);
        expect((await put(`/api/ordenes/${OT}`, { kilometraje: '1001' }, { token: admin })).status).toBe(423);
        await new Promise((ok) => setTimeout(ok, 400));
        const acciones = (await bitacoraOT(OT)).map((x) => x.accion);
        for (const a of ['SELLAR', 'HABILITACION_PEDIDA', 'HABILITACION_APROBACION', 'HABILITACION_OTORGADA']) expect(acciones).toContain(a);
        const cambio = (await bitacoraOT(OT)).find((x) => x.accion.startsWith('PUT') && x.despues.orden && x.despues.orden.kilometraje === '1000');
        expect(cambio.causa).toMatch(/Corrección de kilometraje/);
    });
});

describe('identidad desde la sesión', () => {
    test('un usuario vinculado a un legajo no actúa a nombre de otro; el jefe sí', async () => {
        const tok = await usuarioConPermisos('mec', ['ot_ver_lista', 'tarea_ver_propias', 'tarea_operar'], L1);
        expect((await get(`/api/actividades/mecanico/${L2}`, { token: tok })).status).toBe(403);
        expect((await get(`/api/actividades/mecanico/${L1}`, { token: tok })).status).toBe(200);
        expect((await get(`/api/actividades/mecanico/${L2}`, { token: admin })).status).toBe(200);
        const r = await post(`/api/actividades/1/estado`, { nuevo_estado: 'En Curso', legajo_mecanico: L2 }, { token: tok });
        expect(r.status).toBe(403);
    });

    test('identidad estricta: un usuario sin legajo deja de poder actuar', async () => {
        const tok = await usuarioConPermisos('sinleg', ['ot_ver_lista', 'tarea_ver_propias', 'tarea_operar']);
        expect((await get(`/api/actividades/mecanico/${L2}`, { token: tok })).status).toBe(200);
        expect((await put('/api/cumplimiento/config', { identidad_estricta: 1 }, { token: admin })).status).toBe(200);
        try {
            expect((await get(`/api/actividades/mecanico/${L2}`, { token: tok })).status).toBe(403);
        } finally {
            await put('/api/cumplimiento/config', { identidad_estricta: 0 }, { token: admin });
        }
    });
});
