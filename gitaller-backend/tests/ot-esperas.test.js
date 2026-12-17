'use strict';
const { get, post, put, loginAdmin } = require('./helpers/api');

const sufijo = Date.now().toString().slice(-6);
const MEC = `EM${sufijo}`, OT = `7${sufijo}`, PAT = `EP${sufijo}`;
const pad = (n) => String(n).padStart(2, '0');
const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let token, actividadId;

const detalle = async () => (await get(`/api/ordenes/${OT}`, { token })).data;
const eta = async () => (await get(`/api/turnos/capacidad?desde=${enDias(0)}&hasta=${enDias(6)}`, { token })).data;

beforeAll(async () => {
    token = await loginAdmin();
    await post('/api/legajos', { legajo: MEC, nombre: 'Mecánico Esperas', rol: 'mecanico' }, { token });
    await post('/api/ordenes', { ot: OT, cliente: `Cliente E${sufijo}`, patente: PAT, unidad: 'Tector', asesor_legajo: 'ADMIN' }, { token });
    await post(`/api/actividades/orden/${OT}`, { descripcion: 'Cambio de bomba', tiempo_estimado: 3, legajos_mecanicos: [MEC] }, { token });
    actividadId = (await detalle()).actividades[0].id;
});

describe('esperas con fecha estimada', () => {
    test('una OT con trabajo pendiente consume capacidad y tiene fecha de fin estimada', async () => {
        const c = await eta();
        expect(c.ots_eta.map(x => x.ot)).toContain(OT);
        expect(c.esperas.map(x => x.ot)).not.toContain(OT);
    });

    test('el detalle por persona trae todas las OT del día (para la vista general)', async () => {
        const c = await eta();
        const hay = c.dias.flatMap(d => d.por_persona.flatMap(p => p.trabajo || []));
        expect(hay.map(t => t.ot)).toContain(OT);
        for (const d of c.dias) for (const p of d.por_persona) expect(p.ocupado_con.length).toBeLessThanOrEqual(3);
    });

    test('validaciones: tipo inválido, fecha inválida, OT inexistente', async () => {
        expect((await post(`/api/ordenes/${OT}/espera`, { tipo: 'otra' }, { token })).status).toBe(400);
        expect((await post(`/api/ordenes/${OT}/espera`, { tipo: 'repuestos', fecha_estimada: '31/12' }, { token })).status).toBe(400);
        expect((await post(`/api/ordenes/9${sufijo}9/espera`, { tipo: 'repuestos' }, { token })).status).toBe(404);
        expect((await put(`/api/ordenes/${OT}/espera`, { fecha_estimada: enDias(2) }, { token })).status).toBe(404);   // sin espera vigente
    });

    test('espera de repuestos con fecha: cambia el estado, deja de contar y se informa cuánto vuelve y cuándo', async () => {
        const r = await post(`/api/ordenes/${OT}/espera`, { tipo: 'repuestos', fecha_estimada: enDias(3), nota: 'Bomba pedida a fábrica' }, { token });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ tipo: 'repuestos', fecha_estimada: enDias(3), vencida: false });
        const d = await detalle();
        expect(d.estado_actual).toBe('Espera de Repuestos');
        expect(d.espera).toMatchObject({ tipo: 'repuestos', dias_restantes: 3 });

        const c = await eta();
        expect(c.ots_eta.map(x => x.ot)).not.toContain(OT);
        expect(c.esperas.find(x => x.ot === OT)).toMatchObject({ tipo: 'repuestos', fecha_estimada: enDias(3), horas_pendientes: 3, vencida: false });
        const dia = c.dias.find(x => x.fecha === enDias(3));
        expect(dia.vuelven).toEqual(expect.arrayContaining([expect.objectContaining({ ot: OT, horas: 3 })]));

        const lista = (await get(`/api/ordenes?limit=200&estado=Espera de Repuestos`, { token })).data.data.find(o => o.ot === OT);
        expect(lista).toMatchObject({ espera_tipo: 'repuestos', espera_fecha: enDias(3), espera_vencida: 0 });
    });

    test('al vencer la fecha avisa (OT y mecánico) y sigue sin contar hasta que se acepte', async () => {
        const r = await put(`/api/ordenes/${OT}/espera`, { fecha_estimada: enDias(0) }, { token });
        expect(r.data).toMatchObject({ vencida: true, aviso: 'Llegó el repuesto' });
        expect((await detalle()).espera.vencida).toBe(true);

        const avisos = (await get(`/api/actividades/mecanico/${MEC}/esperas`, { token })).data;
        expect(avisos.map(a => a.ot)).toContain(OT);
        const globales = (await get('/api/ordenes/esperas/vigentes?vencidas=1', { token })).data;
        expect(globales.map(a => a.ot)).toContain(OT);

        expect((await eta()).ots_eta.map(x => x.ot)).not.toContain(OT);
    });

    test('la tarjeta de Inicio y el filtro del listado coinciden en las esperas vencidas', async () => {
        const panel = (await get('/api/analitica/panel', { token })).data;
        const lista = (await get('/api/ordenes?estado=activas&limit=200&filtro=esperas_vencidas', { token })).data;
        expect(lista.total).toBe(panel.taller.esperas_vencidas);
        expect(lista.data.map(o => o.ot)).toContain(OT);
    });

    test('reprogramar conserva la espera con la fecha nueva; sin fecha válida da 400', async () => {
        expect((await put(`/api/ordenes/${OT}/espera`, { fecha_estimada: 'mañana' }, { token })).status).toBe(400);
        const r = await put(`/api/ordenes/${OT}/espera`, { fecha_estimada: enDias(2), nota: 'Se demora' }, { token });
        expect(r.data).toMatchObject({ fecha_estimada: enDias(2), vencida: false, nota: 'Se demora' });
        const avisos = (await get(`/api/actividades/mecanico/${MEC}/esperas`, { token })).data;
        expect(avisos.map(a => a.ot)).not.toContain(OT);
    });

    test('aceptar cierra la espera, la OT vuelve a contar y queda el historial', async () => {
        expect((await post(`/api/ordenes/${OT}/espera/aceptar`, {}, { token })).status).toBe(200);
        const d = await detalle();
        expect(d.espera).toBeNull();
        expect(d.estado_actual).toBe('En Espera');
        expect((await eta()).ots_eta.map(x => x.ot)).toContain(OT);
        expect((await post(`/api/ordenes/${OT}/espera/aceptar`, {}, { token })).status).toBe(404);
    });

    test('espera de cliente y de terceros: el cambio de tipo reemplaza a la anterior', async () => {
        expect((await post(`/api/ordenes/${OT}/espera`, { tipo: 'cliente', fecha_estimada: enDias(1) }, { token })).status).toBe(200);
        let d = await detalle();
        expect(d.estado_actual).toBe('En Espera');
        expect(d.espera).toMatchObject({ tipo: 'cliente', etiqueta: 'Espera de confirmación del cliente' });
        expect((await eta()).ots_eta.map(x => x.ot)).not.toContain(OT);   // En Espera pero esperando al cliente: no cuenta

        expect((await post(`/api/ordenes/${OT}/espera`, { tipo: 'terceros', fecha_estimada: enDias(4) }, { token })).status).toBe(200);
        d = await detalle();
        expect(d.estado_actual).toBe('Trabajos de Terceros');
        expect(d.espera.tipo).toBe('terceros');
    });

    test('retomar el trabajo (En Curso) cierra la espera sola', async () => {
        const r = await post(`/api/actividades/${actividadId}/estado`, { nuevo_estado: 'En Curso', legajo_mecanico: MEC }, { token });
        expect(r.status).toBe(200);
        const d = await detalle();
        expect(d.estado_actual).toBe('En Proceso');
        expect(d.espera).toBeNull();
    });

    test('pausar con motivo "Espera de Repuestos" puede dejar la fecha estimada en el mismo paso', async () => {
        const r = await post(`/api/actividades/${actividadId}/estado`, { nuevo_estado: 'Pausada', motivo: 'Espera de Repuestos', legajo_mecanico: MEC, fecha_estimada: enDias(5) }, { token });
        expect(r.status).toBe(200);
        const d = await detalle();
        expect(d.estado_actual).toBe('Espera de Repuestos');
        expect(d.espera).toMatchObject({ tipo: 'repuestos', fecha_estimada: enDias(5) });
    });

    test('cambiar el estado por la API con fecha estimada también la registra; finalizar cierra la espera', async () => {
        await post(`/api/ordenes/${OT}/espera/aceptar`, {}, { token });
        const r = await post(`/api/ordenes/${OT}/estado`, { estado: 'Trabajos de Terceros', fecha_estimada: enDias(7) }, { token });
        expect(r.status).toBe(200);
        expect((await detalle()).espera).toMatchObject({ tipo: 'terceros', fecha_estimada: enDias(7) });
        await post(`/api/ordenes/${OT}/estado`, { estado: 'Finalizada' }, { token });
        expect((await detalle()).espera).toBeNull();
        expect((await post(`/api/ordenes/${OT}/espera`, { tipo: 'repuestos' }, { token })).status).toBe(409);
    });
});
