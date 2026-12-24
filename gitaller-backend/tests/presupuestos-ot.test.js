'use strict';
// Presupuesto asociado a una OT: validación, PDF guardado en el legajo (revisiones) y estado sincronizado.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { get, post, put, loginAdmin } = require('./helpers/api');
const { STATE_FILE } = require('./setup/globalSetup');

const baseURL = () => JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).baseURL;
const sufijo = Date.now().toString().slice(-5);
const patente = 'PO' + sufijo;
const OT = `8${Date.now().toString().slice(-7)}`;
const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-po-'));
let token;

const cuerpo = (extra = {}) => ({
    cliente: 'cliente po ' + sufijo, unidad: 'DAILY', patente, descripcion: 'x', fecha: '2026-12-01',
    items: [{ tipo: 'repuesto', cantidad: 2, detalle: 'FILTRO', precio_unitario: 1000 }], ...extra
});

const subir = async (id, campos = {}, conPdf = true) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.append(k, v);
    if (conPdf) fd.append('archivo', new Blob(['%PDF-1.4\n%x\n'], { type: 'application/pdf' }), 'p.pdf');
    const res = await fetch(`${baseURL()}/api/presupuestos/${id}/legajo`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
    return { status: res.status, data: await res.json() };
};

beforeAll(async () => {
    token = await loginAdmin();
    await put('/api/configuracion/documentos', { carpeta_documentos: carpeta }, { token });
    const r = await post('/api/ordenes', { ot: OT, cliente: 'cliente po ' + sufijo, patente, unidad: 'DAILY', asesor_legajo: 'ADMIN' }, { token });
    expect(r.status).toBe(200);
});
afterAll(async () => {
    await put('/api/configuracion/documentos', { carpeta_documentos: '' }, { token });
    fs.rmSync(carpeta, { recursive: true, force: true });
});

test('valida que la OT exista y sea de la misma unidad', async () => {
    expect((await post('/api/presupuestos', cuerpo({ ot: '0000000X' }), { token })).status).toBe(404);
    const otra = await post('/api/presupuestos', cuerpo({ ot: OT, patente: 'ZZ' + sufijo }), { token });
    expect(otra.status).toBe(409);
    const ok = await post('/api/presupuestos', cuerpo({ ot: OT }), { token });
    expect(ok.status).toBe(200);
    expect((await get(`/api/presupuestos/${ok.data.id}`, { token })).data.ot).toBe(OT);
});

test('guarda el PDF en el legajo: primero normal, luego como revisión, y el estado se sincroniza', async () => {
    const a = (await post('/api/presupuestos', cuerpo(), { token })).data;
    const sinOt = await subir(a.id, {});
    expect(sinOt.status).toBe(400);
    const r = await subir(a.id, { ot: OT });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ ot: OT });
    expect(r.data.documento_id).toBeGreaterThan(0);
    const docs = (await get(`/api/ot-documentos/${OT}`, { token })).data;
    const d1 = docs.find(d => d.id === r.data.documento_id);
    expect(d1).toMatchObject({ tipo: 'presupuesto', monto: 2000, estado_presupuesto: 'pendiente' });
    // aprobar el presupuesto actualiza el documento del legajo
    expect((await post(`/api/presupuestos/${a.id}/estado`, { estado: 'aprobado' }, { token })).status).toBe(200);
    const d2 = (await get(`/api/ot-documentos/${OT}`, { token })).data.find(d => d.id === d1.id);
    expect(d2.estado_presupuesto).toBe('aprobado');
    // un segundo presupuesto para la misma OT entra como revisión
    const b = (await post('/api/presupuestos', cuerpo(), { token })).data;
    const r2 = await subir(b.id, { ot: OT });
    expect(r2.status).toBe(200);
    const docs2 = (await get(`/api/ot-documentos/${OT}`, { token })).data;
    const rev = docs2.find(d => d.id === r2.data.documento_id);
    expect(rev.es_revision).toBe(1);
    expect(rev.revision_motivo).toContain('Presupuesto');
    // sin PDF solo asocia
    const c = (await post('/api/presupuestos', cuerpo(), { token })).data;
    const r3 = await subir(c.id, { ot: OT }, false);
    expect(r3.status).toBe(200);
    expect(r3.data.documento_id).toBeNull();
    expect((await get(`/api/presupuestos/${c.id}`, { token })).data.ot).toBe(OT);
});
