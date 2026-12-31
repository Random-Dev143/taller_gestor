'use strict';
// Regenerar los documentos del sistema: reemplaza los de la carpeta; los firmados no se tocan y el nuevo cambia de nombre.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { get, post, put, loginAdmin } = require('./helpers/api');
const { STATE_FILE } = require('./setup/globalSetup');

const baseURL = () => JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).baseURL;
const s = Date.now().toString().slice(-5);
const OT = `78${s}`;
const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-rg-'));
const PDF = (t) => Buffer.from(`%PDF-1.4\n%${t}\n`);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
let admin;

const regenerar = async (campos) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.append(k, new Blob([v], { type: 'application/pdf' }), `${k}.pdf`);
    const res = await fetch(`${baseURL()}/api/ot-documentos/${OT}/regenerar`, { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, body: fd });
    return { status: res.status, data: await res.json().catch(() => ({})) };
};
const subirPdf = async (nombre, buf, nota = '') => {
    const fd = new FormData();
    fd.append('tipo', 'ot'); if (nota) fd.append('nota', nota);
    fd.append('archivo', new Blob([buf], { type: 'application/pdf' }), nombre);
    const res = await fetch(`${baseURL()}/api/ot-documentos/${OT}`, { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, body: fd });
    return res.json();
};
const vivos = async () => (await get(`/api/ot-documentos/${OT}`, { token: admin })).data.filter(d => !d.borrado_en);

beforeAll(async () => {
    admin = await loginAdmin();
    await put('/api/configuracion/documentos', { carpeta_documentos: carpeta }, { token: admin });
    expect((await post('/api/ordenes', { ot: OT, cliente: 'cliente rg ' + s, patente: 'RG' + s, unidad: 'DAILY', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin })).status).toBe(200);
});
afterAll(async () => { await put('/api/configuracion/documentos', { carpeta_documentos: '' }, { token: admin }); });

test('sin archivos no hace nada', async () => {
    expect((await regenerar({})).status).toBe(400);
});

test('reemplaza el cierre anterior (baja + archivo borrado) y deja uno solo', async () => {
    await subirPdf(`Orden de cierre - OT ${OT}.pdf`, PDF('viejo'));
    const antes = await vivos();
    expect(antes.length).toBe(1);
    const rutaVieja = path.join(carpeta, (await get(`/api/ot-documentos/item/${antes[0].id}/ubicacion`, { token: admin })).data.ruta.replace(carpeta, ''));
    expect(fs.existsSync(rutaVieja)).toBe(true);
    const r = await regenerar({ cierre: PDF('nuevo') });
    expect(r.status).toBe(200);
    expect(r.data.documentos[0].reemplazados).toBe(1);
    const despues = await vivos();
    expect(despues.length).toBe(1);
    expect(despues[0].nombre_original).toBe(`Orden de cierre - OT ${OT}.pdf`);
    expect(despues[0].id).not.toBe(antes[0].id);
    expect(fs.existsSync(rutaVieja)).toBe(false);
});

test('la vista previa de un documento no suma copias impresas', async () => {
    const copia = async (q) => (await get(`/api/cumplimiento/os/${OT}/documento/ingreso${q}`, { token: admin })).data.impresion.copia_numero;
    const a = await copia('?vista=1');
    expect(await copia('?vista=1')).toBe(a);
    expect(await copia('')).toBe(a);
    expect(await copia('')).toBe(a + 1);
});
