'use strict';
// Reglas de las encuestas: se descartan por las causas del NPS automático; si no atienden pasa al próximo día hábil y la 3.ª llamada es la última.
const { get, post, loginAdmin } = require('./helpers/api');
const { proximoHabil } = require('../modules/crm/dias-habiles');

const sufijo = Date.now().toString().slice(-6);
let token, n = 0;
beforeAll(async () => { token = await loginAdmin(); });

const nuevaEncuesta = async (cliente = `CLI REGLAS ${sufijo}`) => {
    const ot = `6${sufijo}${++n}`;
    const patente = `RG${sufijo.slice(-3)}${n}`;
    expect((await post('/api/ordenes', { ot, cliente, patente, unidad: 'Daily', asesor_legajo: 'ADMIN' }, { token })).status).toBe(200);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
    return (await get('/api/crm/seguimientos?tipo=encuesta&forzar=1', { token })).data.find((x) => x.ot === ot);
};
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

describe('próximo día hábil', () => {
    const base = { sabados: false, feriados: new Set() };
    test('el viernes pasa al lunes si el sábado no se trabaja, y al sábado si se trabaja', () => {
        expect(proximoHabil('2026-12-18', base)).toBe('2026-12-21');
        expect(proximoHabil('2026-12-18', { ...base, sabados: true })).toBe('2026-12-19');
    });
    test('salta los feriados', () => {
        expect(proximoHabil('2026-12-18', { sabados: false, feriados: new Set(['2026-12-21']) })).toBe('2026-12-22');
        expect(proximoHabil('2026-12-23', base)).toBe('2026-12-24');
    });
});

describe('encuesta: no atiende', () => {
    test('cada "no atiende" la pasa al próximo día hábil y la 3.ª llamada la cierra como "No atendió"', async () => {
        const s = await nuevaEncuesta();
        const r1 = await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'no_atiende' }, { token });
        expect(r1.status).toBe(200);
        expect(r1.data.estado).toBe('pendiente');
        expect(r1.data.fecha_objetivo > hoy()).toBe(true);
        const dow = new Date(`${r1.data.fecha_objetivo}T12:00:00`).getDay();
        expect(dow).not.toBe(0);                       // nunca un domingo
        const r2 = await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'no_atiende' }, { token });
        expect(r2.data.estado).toBe('pendiente');
        const r3 = await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'no_atiende' }, { token });
        expect(r3.data.estado).toBe('cerrado');
        const cerrada = (await get(`/api/crm/seguimientos?tipo=encuesta&estado=cerrado&forzar=1`, { token })).data.find((x) => x.id === s.id);
        expect(cerrada.resultado).toBe('No atendió (3 llamadas)');
        expect((await post(`/api/crm/seguimientos/${s.id}/contacto`, { resultado: 'no_atiende' }, { token })).status).toBe(409);
        expect((await get('/api/crm/nps', { token })).data.no_atendieron).toBeGreaterThanOrEqual(1);
    });
});

describe('encuesta: descartar', () => {
    test('solo con una causa de la lista del NPS automático; "Otros" pide detalle; queda cerrada y fuera de la cobertura', async () => {
        const s = await nuevaEncuesta();
        const antes = (await get('/api/crm/nps', { token })).data;
        expect((await post(`/api/crm/encuestas/${s.id}/descartar`, { motivo: 'Cualquiera' }, { token })).status).toBe(400);
        expect((await post(`/api/crm/encuestas/${s.id}/descartar`, { motivo: 'Abierta' }, { token })).status).toBe(400);
        expect((await post(`/api/crm/encuestas/${s.id}/descartar`, { motivo: 'Otros' }, { token })).status).toBe(400);
        const ok = await post(`/api/crm/encuestas/${s.id}/descartar`, { motivo: 'Pre entrega', nota: 'unidad nueva' }, { token });
        expect(ok.status).toBe(200);
        expect((await post(`/api/crm/encuestas/${s.id}/descartar`, { motivo: 'Interna' }, { token })).status).toBe(409);
        const cerrada = (await get(`/api/crm/seguimientos?tipo=encuesta&estado=cerrado&forzar=1`, { token })).data.find((x) => x.id === s.id);
        expect(cerrada.resultado).toBe('Descartada: Pre entrega');
        const despues = (await get('/api/crm/nps', { token })).data;
        expect(despues.descartadas.total).toBe(antes.descartadas.total + 1);
        expect(despues.descartadas.por_motivo.find((m) => m.motivo === 'Pre entrega').n).toBeGreaterThanOrEqual(1);
        expect(despues.pendientes_de_llamar).toBe(antes.pendientes_de_llamar - 1);
        const hist = (await get(`/api/crm/seguimientos/${s.id}/historial`, { token })).data;
        expect(hist[0]).toMatchObject({ resultado: 'descartada' });
    });

    test('sugiere la causa con las mismas reglas del NPS automático (cliente interno)', async () => {
        const s = await nuevaEncuesta('IVEMAR SA');
        const r = await get(`/api/crm/encuestas/${s.id}/motivo-sugerido`, { token });
        expect(r.status).toBe(200);
        expect(r.data.motivo).toBe('Interna');
        expect(r.data.motivos).toContain('Anulada');
        expect(r.data.motivos).not.toContain('Abierta');
    });
});

describe('encuestas de otra marca', () => {
    test('se listan las pendientes de OT marcadas como otra marca y se descartan todas juntas', async () => {
        const ot = `8${sufijo}${++n}`;
        expect((await post('/api/ordenes', { ot, cliente: `CLI MARCA ${sufijo}`, patente: `OM${sufijo.slice(-3)}${n}`, unidad: 'Otra', asesor_legajo: 'ADMIN', es_no_iveco: true }, { token })).status).toBe(200);
        expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
        const normal = await nuevaEncuesta();
        const lista = (await get('/api/crm/encuestas/otra-marca', { token })).data;
        expect(lista.map((x) => x.ot)).toContain(ot);
        expect(lista.map((x) => x.ot)).not.toContain(normal.ot);
        const r = await post('/api/crm/encuestas/descartar-otra-marca', {}, { token });
        expect(r.status).toBe(200);
        expect(r.data.descartadas).toBeGreaterThanOrEqual(1);
        const cerradas = (await get('/api/crm/seguimientos?tipo=encuesta&estado=cerrado&forzar=1', { token })).data.find((x) => x.ot === ot);
        expect(cerradas.resultado).toBe('Descartada: Otra marca');
        expect((await get('/api/crm/encuestas/otra-marca', { token })).data.map((x) => x.ot)).not.toContain(ot);
        expect((await get('/api/crm/seguimientos?tipo=encuesta&estado=pendiente&forzar=1', { token })).data.some((x) => x.id === normal.id)).toBe(true);   // la normal sigue pendiente
        expect((await post('/api/crm/encuestas/descartar-otra-marca', {}, { token })).data.descartadas).toBe(0);
    });
});
