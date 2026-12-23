'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { get, post, put, loginAdmin, baseURL } = require('./helpers/api');

const sufijo = Date.now().toString().slice(-6);
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const enMeses = (n) => { const d = new Date(); d.setMonth(d.getMonth() + n); return iso(d); };
let token;

const crearOt = (extra) => post('/api/ordenes', { cliente: `Cliente CRM ${sufijo}`, unidad: 'Daily 70C16', asesor_legajo: 'ADMIN', ...extra }, { token });
const crearUnidad = (patente) => post('/api/unidades', { patente, cliente: `Cliente CRM ${sufijo}`, unidad: 'Daily 70C16' }, { token });
const unidad = async (patente) => (await get(`/api/unidades/${patente}`, { token })).data;
const seguimientos = async (q) => (await get(`/api/crm/seguimientos?forzar=1&${q}`, { token })).data;

beforeAll(async () => { token = await loginAdmin(); });

describe('tipo de servicio y pre-entrega', () => {
    const PAT = `CA${sufijo}`;
    test('un tipo de servicio inválido se rechaza y uno válido se guarda con las horas de motor', async () => {
        expect((await crearOt({ ot: `8${sufijo}0`, patente: PAT, tipo_servicio: 'inventado' })).status).toBe(400);
        expect((await crearOt({ ot: `8${sufijo}0`, patente: PAT, tipo_servicio: 'servicio_m1', horas_motor: '1.250' })).status).toBe(200);
        const d = (await get(`/api/ordenes/8${sufijo}0`, { token })).data;
        expect(d).toMatchObject({ tipo_servicio: 'servicio_m1', horas_motor: 1250 });
    });

    test('una pre-entrega cargo fábrica deja la fecha de entrega y el inicio de garantía de la unidad (sin pisarlos después)', async () => {
        const pat = `CB${sufijo}`;
        expect((await crearOt({ ot: `8${sufijo}1`, patente: pat, tipo_servicio: 'pre_entrega_fabrica' })).status).toBe(200);
        const u = await unidad(pat);
        expect(u.fecha_entrega).toBe(enDias(0));
        expect(u.inicio_garantia).toBe(enDias(0));
        expect(u.fecha_entrega_origen).toBe('ot');
        await put(`/api/ordenes/8${sufijo}1`, { tipo_servicio: 'pre_entrega_fabrica', fecha_apertura: '2020-01-01T10:00:00Z' }, { token });
        expect((await unidad(pat)).fecha_entrega).toBe(enDias(0));
    });
});

describe('próximo servicio y seguimientos', () => {
    const PAT = `CC${sufijo}`;
    let id;

    beforeAll(async () => {
        await crearUnidad(PAT);
        id = (await unidad(PAT)).id;
    });

    test('la ficha valida los datos de servicio', async () => {
        const base = { cliente: `Cliente CRM ${sufijo}`, unidad: 'Daily 70C16' };
        expect((await put(`/api/unidades/${id}`, { ...base, intervalo_km: 'abc' }, { token })).status).toBe(400);
        expect((await put(`/api/unidades/${id}`, { ...base, ult_servicio_fecha: '12/05' }, { token })).status).toBe(400);
    });

    test('con el último servicio cargado a mano, vence a los 12 meses por defecto y con intervalo propio antes', async () => {
        const base = { cliente: `Cliente CRM ${sufijo}`, unidad: 'Daily 70C16' };
        expect((await put(`/api/unidades/${id}`, { ...base, ult_servicio_fecha: enMeses(-11) }, { token })).status).toBe(200);
        let r = (await get(`/api/crm/proximos-servicios?patente=${PAT}`, { token })).data;
        expect(r).toHaveLength(1);
        expect(r[0]).toMatchObject({ patente: PAT, tipo: 'servicio', motivo: 'tiempo', vence: enMeses(1) });

        await put(`/api/unidades/${id}`, { ...base, intervalo_meses: 6 }, { token });
        r = (await get(`/api/crm/proximos-servicios?patente=${PAT}`, { token })).data;
        expect(r[0].vence).toBe(enMeses(-5));
        await put(`/api/unidades/${id}`, { ...base, intervalo_meses: '' }, { token });
    });

    test('genera la llamada 7 días antes del vencimiento y no la duplica', async () => {
        const a = (await seguimientos(`tipo=servicio&patente=${PAT}`));
        expect(a).toHaveLength(1);
        expect(a[0]).toMatchObject({ estado: 'pendiente', tipo: 'servicio', patente: PAT, vencido: false });
        const venceEn = new Date(); venceEn.setMonth(venceEn.getMonth() + 1);
        const esperado = new Date(venceEn); esperado.setDate(esperado.getDate() - 7);
        expect(a[0].fecha_objetivo).toBe(iso(esperado));
        expect((await seguimientos(`tipo=servicio&patente=${PAT}`))).toHaveLength(1);
    });

    test('si se agenda un turno, sale de la lista; si el turno se cae, vuelve', async () => {
        const turno = await post('/api/turnos', { fecha_hora: new Date(Date.now() + 5 * 864e5).toISOString(), cliente: `Cliente CRM ${sufijo}`, patente: PAT, unidad: 'Daily 70C16', motivo: 'Service', horas_estimadas: 2 }, { token });
        expect(turno.status).toBe(200);
        expect(await seguimientos(`tipo=servicio&patente=${PAT}`)).toHaveLength(0);
        expect((await seguimientos(`tipo=servicio&estado=agendado&patente=${PAT}`))[0].resultado).toBe('Turno existente');
        const c = await post(`/api/turnos/${turno.data.id}/estado`, { estado: 'cancelado', motivo: 'Prueba' }, { token });
        expect(c.status).toBe(200);
        expect(await seguimientos(`tipo=servicio&patente=${PAT}`)).toHaveLength(1);
    });

    test('registrar llamadas: valida, reprograma y cierra tras 3 intentos sin respuesta', async () => {
        const [s] = await seguimientos(`tipo=servicio&patente=${PAT}`);
        expect((await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'otro' }, { token })).status).toBe(400);
        expect((await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'volver_a_llamar' }, { token })).status).toBe(400);
        const v = await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'volver_a_llamar', fecha_nueva: enDias(3), nota: 'Está de viaje' }, { token });
        expect(v.data.fecha_objetivo).toBe(enDias(3));
        await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'no_atiende' }, { token });
        await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'no_atiende' }, { token });
        const ultimo = await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'no_atiende' }, { token });
        expect(ultimo.data.estado).toBe('cerrado');
        expect((await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'agendo' }, { token })).status).toBe(409);
        const h = (await get(`/api/crm/seguimientos/${s.id}/historial`, { token })).data;
        expect(h).toHaveLength(4);
        expect(await seguimientos(`tipo=servicio&patente=${PAT}`)).toHaveLength(0);   // cerrado: no se regenera
    });

    test('un servicio nuevo hace que la llamada pendiente ya no corresponda', async () => {
        const pat = `CD${sufijo}`;
        await crearUnidad(pat);
        const u = await unidad(pat);
        await put(`/api/unidades/${u.id}`, { cliente: `Cliente CRM ${sufijo}`, unidad: 'Daily', ult_servicio_fecha: enMeses(-12) }, { token });
        expect(await seguimientos(`tipo=servicio&patente=${pat}`)).toHaveLength(1);
        await crearOt({ ot: `8${sufijo}4`, patente: pat, tipo_servicio: 'servicio_m1' });
        expect(await seguimientos(`tipo=servicio&patente=${pat}`)).toHaveLength(0);
        expect((await get(`/api/crm/proximos-servicios?patente=${pat}`, { token })).data[0].ultimo).toMatchObject({ ot: `8${sufijo}4`, origen: 'tipo' });
    });

    test('PDI: una unidad entregada sin servicio previo vence al año de la entrega', async () => {
        const pat = `CE${sufijo}`;
        await crearOt({ ot: `8${sufijo}5`, patente: pat, tipo_servicio: 'pre_entrega_interno', fecha_apertura: new Date(Date.now() - 364 * 864e5).toISOString() });
        await post(`/api/ordenes/8${sufijo}5/controlar`, { jefe_legajo: 'ADMIN' }, { token });
        const r = (await get(`/api/crm/proximos-servicios?patente=${pat}`, { token })).data;
        expect(r[0]).toMatchObject({ tipo: 'pdi' });
        const s = await seguimientos(`tipo=pdi&patente=${pat}`);
        expect(s).toHaveLength(1);
        expect(s[0].fecha_objetivo <= enDias(0)).toBe(true);   // la llamada ya toca (vence en 1 día, se llama 7 antes)
    });

    test('historial: detecta el último servicio por palabras en las tareas y completa la fecha de entrega con una "pre entrega"', async () => {
        const pat = `CK${sufijo}`, mec = `HM${sufijo}`;
        await post('/api/legajos', { legajo: mec, nombre: 'Mecánico Historial', rol: 'mecanico' }, { token });
        await crearOt({ ot: `8${sufijo}D`, patente: pat, fecha_apertura: new Date(Date.now() - 400 * 864e5).toISOString() });
        await post(`/api/actividades/orden/8${sufijo}D`, { descripcion: 'Pre entrega de la unidad', tiempo_estimado: 1, legajos_mecanicos: [mec] }, { token });
        await post(`/api/ordenes/8${sufijo}D/controlar`, { jefe_legajo: 'ADMIN' }, { token });
        await crearOt({ ot: `8${sufijo}E`, patente: pat, fecha_apertura: new Date(Date.now() - 100 * 864e5).toISOString() });
        await post(`/api/actividades/orden/8${sufijo}E`, { descripcion: 'Servicio de 20.000 km', tiempo_estimado: 3, legajos_mecanicos: [mec] }, { token });
        await post(`/api/ordenes/8${sufijo}E/controlar`, { jefe_legajo: 'ADMIN' }, { token });
        const r = (await get(`/api/crm/proximos-servicios?patente=${pat}`, { token })).data[0];
        expect(r.ultimo).toMatchObject({ ot: `8${sufijo}E`, origen: 'historial' });
        expect(r.tipo).toBe('servicio');
        await seguimientos(`tipo=servicio&patente=${pat}`);   // la sincronización completa la entrega
        const u = await unidad(pat);
        expect(u.fecha_entrega_origen).toBe('historial');
        expect(u.fecha_entrega).toBe(iso(new Date(Date.now() - 400 * 864e5)));
    });

    test('resumen y calendario', async () => {
        const r = (await get('/api/crm/resumen?forzar=1', { token })).data;
        expect(r).toEqual(expect.objectContaining({ vencidos: expect.any(Number), hoy: expect.any(Number), total: expect.any(Number) }));
        const c = (await get(`/api/crm/calendario?desde=${enDias(0)}`, { token })).data;
        expect(c.dias).toHaveLength(7);
        expect(c.dias[0].fecha).toBe(enDias(0));
    });
});

describe('presupuestos sin turno (48 h)', () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-crm-'));
    const PAT = `CF${sufijo}`, OT = `8${sufijo}6`;
    let docId;

    beforeAll(async () => {
        await put('/api/configuracion/documentos', { carpeta_documentos: carpeta }, { token });
        await crearOt({ ot: OT, patente: PAT });
        const fd = new FormData();
        fd.append('tipo', 'presupuesto'); fd.append('monto', '90000');
        fd.append('archivo', new Blob(['%PDF-1.4\n%x\n'], { type: 'application/pdf' }), 'p.pdf');
        const res = await fetch(`${baseURL()}/api/ot-documentos/${OT}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
        docId = (await res.json()).id;
    });
    afterAll(async () => {
        await put('/api/configuracion/documentos', { carpeta_documentos: '' }, { token });
        fs.rmSync(carpeta, { recursive: true, force: true });
    });

    test('con la OT abierta no hace falta llamar; al controlar la OT, el presupuesto pendiente pasa a seguimiento a 48 h', async () => {
        expect(await seguimientos(`tipo=presupuesto&patente=${PAT}`)).toHaveLength(0);
        expect((await post(`/api/ordenes/${OT}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
        const s = await seguimientos(`tipo=presupuesto&patente=${PAT}`);
        expect(s).toHaveLength(1);
        expect(s[0]).toMatchObject({ documento_id: docId, fecha_objetivo: enDias(2) });
        expect(s[0].datos.monto).toBe(90000);
    });

    test('al responder el presupuesto, el seguimiento se cierra solo', async () => {
        expect((await put(`/api/ot-documentos/item/${docId}`, { estado_presupuesto: 'rechazado' }, { token })).status).toBe(200);
        expect(await seguimientos(`tipo=presupuesto&patente=${PAT}`)).toHaveLength(0);
        expect((await seguimientos(`tipo=presupuesto&estado=cerrado&patente=${PAT}`))[0].resultado).toBe('Presupuesto respondido');
    });
});

describe('encuestas y NPS', () => {
    const PAT = `CG${sufijo}`, OT = `8${sufijo}7`;
    let seg;

    test('controlar una OT crea la encuesta para el día siguiente', async () => {
        await crearOt({ ot: OT, patente: PAT });
        await post(`/api/ordenes/${OT}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
        const s = await seguimientos(`tipo=encuesta&patente=${PAT}`);
        expect(s).toHaveLength(1);
        expect(s[0]).toMatchObject({ ot: OT });
        expect(s[0].fecha_objetivo > enDias(0)).toBe(true);                      // el día hábil siguiente
        expect(new Date(`${s[0].fecha_objetivo}T12:00:00`).getDay()).not.toBe(0);  // nunca un domingo
        seg = s[0];
    });

    test('encuesta de tres preguntas: el NPS usa solo al concesionario y los detractores exigen comentario por pregunta', async () => {
        const mk = async () => {
            const ot = `5${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
            await post('/api/ordenes', { ot, cliente: 'CLI 3P', patente: `TP${ot.slice(-4)}`, unidad: 'U', asesor_legajo: 'ADMIN' }, { token });
            await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
            return (await get(`/api/crm/seguimientos?tipo=encuesta`, { token })).data.find((x) => x.ot === ot);
        };
        const antes = (await get('/api/crm/nps', { token })).data;
        const a = await mk();
        expect((await post(`/api/crm/encuestas/${a.id}/respuesta`, { notas: { marca: 9, unidad: 10 } }, { token })).status).toBe(400);
        expect((await post(`/api/crm/encuestas/${a.id}/respuesta`, { notas: { marca: 9, unidad: 10, concesionario: 11 } }, { token })).status).toBe(400);
        // marca 4 es detractora: sin comentario de la marca no se acepta
        expect((await post(`/api/crm/encuestas/${a.id}/respuesta`, { notas: { marca: 4, unidad: 10, concesionario: 10 } }, { token })).status).toBe(400);
        const r = await post(`/api/crm/encuestas/${a.id}/respuesta`, { notas: { marca: 4, unidad: 8, concesionario: 10 }, comentarios: { marca: 'No le gusta el servicio posventa de la marca' } }, { token });
        expect(r.status).toBe(200);
        expect(r.data.nota).toBe(10); // la nota del NPS es la del concesionario
        expect(r.data.promedio).toBe(7.3);
        expect(r.data.categoria).toBe('promotor');
        const b = await mk();
        const r2 = await post(`/api/crm/encuestas/${b.id}/respuesta`, { notas: { marca: 10, unidad: 10, concesionario: 5 }, comentarios: { concesionario: 'Tardaron mucho' } }, { token });
        expect(r2.data.nota).toBe(5);
        expect(r2.data.categoria).toBe('detractor');
        const nps = (await get('/api/crm/nps', { token })).data;
        const pq = nps.por_pregunta;
        expect(pq.respuestas - antes.por_pregunta.respuestas).toBe(2);
        expect(pq.marca.total).toBe(pq.concesionario.total);
        expect(pq.marca.detractores - antes.por_pregunta.marca.detractores).toBe(1);
        expect(pq.concesionario.detractores - antes.por_pregunta.concesionario.detractores).toBe(1);
        expect(pq.unidad.promotores - antes.por_pregunta.unidad.promotores).toBe(1);
        expect(pq.promedio_general).toBeGreaterThan(0);
        // El NPS general cuenta una sola nota por encuesta: la del concesionario (10 promotor y 5 detractor)
        expect(nps.promotores - antes.promotores).toBe(1);
        expect(nps.detractores - antes.detractores).toBe(1);
        expect(nps.detractores_recientes.find((x) => x.ot === a.ot).nota_marca).toBe(4); // marca detractora aunque el NPS sea promotor
        const det = nps.detractores_recientes.find((x) => x.ot === b.ot);
        expect(det.comentario).toMatch(/Concesionario: Tardaron mucho/);
    });

    test('la nota se valida y se cargan las respuestas', async () => {
        expect((await post(`/api/crm/encuestas/${seg.id}/respuesta`, { nota: 11 }, { token })).status).toBe(400);
        expect((await post(`/api/crm/encuestas/${seg.id}/respuesta`, { nota: 'a' }, { token })).status).toBe(400);
        const r = await post(`/api/crm/encuestas/${seg.id}/respuesta`, { nota: 10, comentario: 'Todo bien' }, { token });
        expect(r.data.categoria).toBe('promotor');
        expect((await post(`/api/crm/encuestas/${seg.id}/respuesta`, { nota: 9 }, { token })).status).toBe(409);
        expect(await seguimientos(`tipo=encuesta&patente=${PAT}`)).toHaveLength(0);
    });

    test('NPS clásico: promotores − detractores, con objetivo configurable', async () => {
        const antes = (await get(`/api/crm/nps?desde=${enDias(0)}&hasta=${enDias(0)}`, { token })).data;
        // 3 respuestas nuevas: neutra (8), detractora (4) y promotora (9)
        for (const [i, nota] of [[8, 8], [9, 4], [10, 9]]) {
            const ot = `8${sufijo}${i}`, pat = `CH${sufijo}${i}`;
            await crearOt({ ot, patente: pat });
            await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
            const [e] = await seguimientos(`tipo=encuesta&patente=${pat}`);
            await post(`/api/crm/encuestas/${e.id}/respuesta`, { nota, comentario: nota < 7 ? 'Demoró mucho' : '' }, { token });
        }
        const n = (await get(`/api/crm/nps?desde=${enDias(0)}&hasta=${enDias(0)}`, { token })).data;
        expect(n.total - antes.total).toBe(3);
        expect(n.promotores - antes.promotores).toBe(1);
        expect(n.neutros - antes.neutros).toBe(1);
        expect(n.detractores - antes.detractores).toBe(1);
        expect(n.nps).toBe(Math.round(1000 * (n.promotores - n.detractores) / n.total) / 10);
        expect(n.objetivo).toBe(85);
        expect(n.detractores_recientes.some(d => d.comentario === 'Demoró mucho')).toBe(true);
        const r = await put('/api/configuracion/modulos', { nps_objetivo: 70 }, { token });
        expect(r.data.nps_objetivo).toBe(70);
        expect((await get('/api/crm/nps', { token })).data.objetivo).toBe(70);
        expect((await put('/api/configuracion/modulos', { nps_objetivo: 150 }, { token })).status).toBe(400);
        await put('/api/configuracion/modulos', { nps_objetivo: 85 }, { token });
    });
});

describe('reclamos', () => {
    const PAT = `CI${sufijo}`;
    let id;
    test('se registra, se le agregan acciones y no se resuelve con acciones pendientes', async () => {
        await crearOt({ ot: `8${sufijo}A`, patente: PAT });
        expect((await post('/api/crm/reclamos', { descripcion: '' }, { token })).status).toBe(400);
        expect((await post('/api/crm/reclamos', { descripcion: 'Pérdida de aceite' }, { token })).status).toBe(400);   // sin cliente
        const r = await post('/api/crm/reclamos', { patente: PAT, descripcion: 'Pérdida de aceite', canal: 'Teléfono' }, { token });
        expect(r.status).toBe(200);
        id = r.data.id;
        expect((await post(`/api/crm/reclamos/${id}/acciones`, { accion: 'Revisar retén' }, { token })).status).toBe(400);   // sin responsable
        const a = await post(`/api/crm/reclamos/${id}/acciones`, { accion: 'Revisar retén', responsable: 'Jefe de taller', fecha_compromiso: enDias(-1) }, { token });
        const lista = (await get('/api/crm/reclamos?estado=abierto', { token })).data.find(x => x.id === id);
        expect(lista).toMatchObject({ acciones: 1, acciones_pendientes: 1, acciones_vencidas: 1 });
        expect((await post(`/api/crm/reclamos/${id}/resolver`, { resolucion: 'Listo' }, { token })).status).toBe(409);
        expect((await post(`/api/crm/reclamos/acciones/${a.data.id}/cumplir`, { nota: 'Cambiado' }, { token })).status).toBe(200);
        expect((await post(`/api/crm/reclamos/acciones/${a.data.id}/cumplir`, {}, { token })).status).toBe(404);
    });
    test('se resuelve y entra en los indicadores (cumplimiento fuera de plazo)', async () => {
        expect((await post(`/api/crm/reclamos/${id}/resolver`, { resolucion: '' }, { token })).status).toBe(400);
        expect((await post(`/api/crm/reclamos/${id}/resolver`, { resolucion: 'Se cambió el retén' }, { token })).status).toBe(200);
        const d = (await get(`/api/crm/reclamos/${id}`, { token })).data;
        expect(d).toMatchObject({ estado: 'resuelto', cliente: expect.stringContaining('CLIENTE CRM') });
        const r = (await get('/api/crm/reclamos/resumen', { token })).data;
        expect(r.resueltos_mes).toBeGreaterThanOrEqual(1);
        expect(r.cumplimiento_pct).not.toBeNull();
    });
});

describe('retrabajos', () => {
    const PAT = `CJ${sufijo}`, ORIGEN = `8${sufijo}B`, RETRAB = `8${sufijo}C`, MEC = `RM${sufijo}`;
    test('se completa el análisis y se sugiere el operario de la OT original', async () => {
        await post('/api/legajos', { legajo: MEC, nombre: 'Mecánico Retrabajo', rol: 'mecanico' }, { token });
        await crearOt({ ot: ORIGEN, patente: PAT });
        await post(`/api/actividades/orden/${ORIGEN}`, { descripcion: 'Cambio de embrague', tiempo_estimado: 2, legajos_mecanicos: [MEC] }, { token });
        await crearOt({ ot: RETRAB, patente: PAT, es_retrabajo: true, ot_retrabajo_origen: ORIGEN });
        const d = (await get(`/api/crm/retrabajos/${RETRAB}`, { token })).data;
        expect(d.operarios_sugeridos.map(o => o.legajo)).toEqual([MEC]);
        expect(d.tareas_origen).toEqual(['Cambio de embrague']);
        expect((await put(`/api/crm/retrabajos/${RETRAB}`, { componente: 'Embrague', operario_legajo: 'NOEXISTE' }, { token })).status).toBe(400);
        expect((await put(`/api/crm/retrabajos/${RETRAB}`, { componente: 'Embrague', reparacion_origen: 'Cambio de embrague', operario_legajo: MEC, solucion: 'Se reemplazó el disco' }, { token })).status).toBe(200);
        expect((await put(`/api/crm/retrabajos/${ORIGEN}`, { componente: 'x' }, { token })).status).toBe(400);   // no es retrabajo
    });
    test('el listado y las estadísticas lo reflejan', async () => {
        const l = (await get(`/api/crm/retrabajos?q=${PAT}`, { token })).data;
        expect(l).toHaveLength(1);
        expect(l[0]).toMatchObject({ ot: RETRAB, ot_origen: ORIGEN, componente: 'Embrague', operario: 'Mecánico Retrabajo', completo: true });
        const e = (await get('/api/crm/retrabajos/estadisticas', { token })).data;
        expect(e.retrabajos).toBeGreaterThanOrEqual(1);
        expect(e.por_componente.map(c => c.componente)).toContain('Embrague');
        expect(e.por_operario.map(c => c.operario)).toContain('Mecánico Retrabajo');
    });
});

describe('producción por persona', () => {
    test('el administrador ve su producción y la de todos', async () => {
        const yo = (await get(`/api/crm/produccion?desde=${enDias(-1)}&hasta=${enDias(0)}`, { token })).data;
        expect(yo.usuario.nombre).toBeTruthy();
        expect(yo.ordenes).toEqual(expect.objectContaining({ abiertas: expect.any(Number) }));
        expect(yo.presupuestos.subidos).toBeGreaterThanOrEqual(1);
        expect(yo.llamadas.realizadas).toBeGreaterThanOrEqual(4);
        const todos = (await get(`/api/crm/produccion?persona=todos&desde=${enDias(-1)}&hasta=${enDias(0)}`, { token })).data;
        expect(todos.personas.length).toBeGreaterThanOrEqual(1);
        expect((await get('/api/crm/personas', { token })).data.length).toBeGreaterThanOrEqual(1);
    });
});

describe('seguimiento de los presupuestos numerados (módulo Presupuestos)', () => {
    const cuerpo = (extra = {}) => ({ cliente: `Cliente Pres ${sufijo}`, telefono: '3794000000', unidad: 'Daily 70C16', patente: `PZ${sufijo}`, descripcion: 'Cambio de embrague', items: [{ tipo: 'repuesto', detalle: 'Embrague', cantidad: 1, precio_unitario: 1500 }], ...extra });
    test('enviado y sin respuesta genera la llamada; al aprobarse se cierra sola', async () => {
        const r = await post('/api/presupuestos', cuerpo(), { token });
        expect(r.status).toBe(200);
        const id = r.data.id;
        // Solicitado todavía no genera llamada: falta enviarlo.
        expect((await seguimientos('tipo=presupuesto')).filter(s => s.datos.presupuesto_id === id)).toHaveLength(0);
        expect((await post(`/api/presupuestos/${id}/estado`, { estado: 'enviado' }, { token })).status).toBe(200);
        const lista = (await seguimientos('tipo=presupuesto')).filter(s => s.datos.presupuesto_id === id);
        expect(lista).toHaveLength(1);
        expect(lista[0]).toMatchObject({ tipo: 'presupuesto', cliente: `CLIENTE PRES ${sufijo}`, telefono: '3794000000', estado: 'pendiente', patente: `PZ${sufijo}` });
        expect(lista[0].datos).toMatchObject({ monto: 1500, version: 1 });
        // Sigue pendiente en una segunda sincronización (no se duplica ni se cierra sola).
        expect((await seguimientos('tipo=presupuesto')).filter(s => s.datos.presupuesto_id === id)).toHaveLength(1);
        expect((await post(`/api/presupuestos/${id}/estado`, { estado: 'aprobado' }, { token })).status).toBe(200);
        expect((await seguimientos('tipo=presupuesto')).filter(s => s.datos.presupuesto_id === id)).toHaveLength(0);
        const cerrado = (await seguimientos('tipo=presupuesto&estado=cerrado')).filter(s => s.datos.presupuesto_id === id);
        expect(cerrado).toHaveLength(1);
        expect(cerrado[0].resultado).toBe('Presupuesto respondido');
    });
});
