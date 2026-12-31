'use strict';
// Legajo de la OT: subcarpetas por tipo, fotos (JPG/PNG/WebP) y el permiso de fotos del mecánico.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { get, post, put, loginAdmin } = require('./helpers/api');
const { STATE_FILE } = require('./setup/globalSetup');

const baseURL = () => JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).baseURL;
const s = Date.now().toString().slice(-5);
const OT = `77${s}`;
const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-lf-'));
const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(32, 2)]);
const PDF = Buffer.from('%PDF-1.4\n%x\n');
let admin, mec;

const subir = async (token, ot, campos, buf, nombre, mime) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.append(k, v);
    if (buf) fd.append('archivo', new Blob([buf], { type: mime }), nombre);
    const res = await fetch(`${baseURL()}/api/ot-documentos/${ot}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
    return { status: res.status, data: await res.json().catch(() => ({})) };
};

beforeAll(async () => {
    admin = await loginAdmin();
    await put('/api/configuracion/documentos', { carpeta_documentos: carpeta }, { token: admin });
    const r = await post('/api/ordenes', { ot: OT, cliente: 'cliente lf ' + s, patente: 'LF' + s, unidad: 'DAILY', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin });
    expect(r.status).toBe(200);
    const nombreRol = `Rol Foto ${s}`;
    await post('/api/roles', { nombre: nombreRol, permisos: ['tarea_ver_propias', 'tarea_operar', 'ot_foto_subir'] }, { token: admin });
    const rol = (await get('/api/roles', { token: admin })).data.find(x => x.nombre === nombreRol);
    const email = `foto${s}@test.com`;
    await post('/api/usuarios', { email, password: 'clave1234', nombre_completo: 'Mec Foto', rol: 'mecanico' }, { token: admin });
    const usr = (await get('/api/usuarios', { token: admin })).data.find(u => u.email === email);
    await put(`/api/usuarios/${usr.id}`, { estado: 'aprobado', rol_id: rol.id }, { token: admin });
    mec = (await post('/api/auth/login', { email, password: 'clave1234' })).data.token;
});
afterAll(async () => {
    await put('/api/configuracion/documentos', { carpeta_documentos: '' }, { token: admin });
    fs.rmSync(carpeta, { recursive: true, force: true });
});

test('al crear la OT se arma su carpeta con una subcarpeta por tipo de documento', () => {
    const dir = path.join(carpeta, `OT-${OT}`);
    expect(fs.readdirSync(dir).sort()).toEqual(['FA', 'Fotos', 'Informes', 'OC', 'OT', 'Otros', 'Presupuesto']);
});

test('cada tipo se guarda en su subcarpeta y las fotos aceptan JPG/PNG pero no PDF', async () => {
    const oc = await subir(admin, OT, { tipo: 'oc' }, PDF, 'oc.pdf', 'application/pdf');
    expect(oc.status).toBe(200);
    expect(fs.readdirSync(path.join(carpeta, `OT-${OT}`, 'OC')).length).toBe(1);
    const f1 = await subir(admin, OT, { tipo: 'foto', nota: 'Daño en el paragolpes' }, JPG, 'a.jpg', 'image/jpeg');
    expect(f1.status).toBe(200);
    expect((await subir(admin, OT, { tipo: 'foto' }, PNG, 'b.png', 'image/png')).status).toBe(200);
    expect(fs.readdirSync(path.join(carpeta, `OT-${OT}`, 'Fotos')).sort()).toEqual(expect.arrayContaining([expect.stringMatching(/\.jpg$/), expect.stringMatching(/\.png$/)]));
    // una foto no puede ser un PDF, ni un PDF puede ser una foto; un archivo cualquiera tampoco entra
    expect((await subir(admin, OT, { tipo: 'foto' }, PDF, 'x.pdf', 'application/pdf')).status).toBe(400);
    expect((await subir(admin, OT, { tipo: 'fa' }, JPG, 'x.jpg', 'image/jpeg')).status).toBe(400);
    expect((await subir(admin, OT, { tipo: 'foto' }, Buffer.from('no soy una imagen....'), 'x.jpg', 'image/jpeg')).status).toBe(400);
    expect((await subir(admin, OT, { tipo: 'raro' }, PDF, 'x.pdf', 'application/pdf')).status).toBe(400);
    const docs = (await get(`/api/ot-documentos/${OT}`, { token: admin })).data;
    expect(docs.find(d => d.id === f1.data.id)).toMatchObject({ tipo: 'foto', nota: 'Daño en el paragolpes' });
});

test('el mecánico con permiso de fotos sube y ve solo fotos, con su tipo de contenido', async () => {
    const f = await subir(mec, OT, { tipo: 'foto' }, JPG, 'm.jpg', 'image/jpeg');
    expect(f.status).toBe(200);
    expect((await subir(mec, OT, { tipo: 'oc' }, PDF, 'oc.pdf', 'application/pdf')).status).toBe(403);
    const lista = await get(`/api/ot-documentos/${OT}`, { token: mec });
    expect(lista.status).toBe(200);
    expect(lista.data.length).toBeGreaterThanOrEqual(3);
    expect(lista.data.every(d => d.tipo === 'foto')).toBe(true);
    const foto = await fetch(`${baseURL()}/api/ot-documentos/item/${f.data.id}/archivo`, { headers: { Authorization: `Bearer ${mec}` } });
    expect(foto.status).toBe(200);
    expect(foto.headers.get('content-type')).toBe('image/jpeg');
    const ocId = (await get(`/api/ot-documentos/${OT}`, { token: admin })).data.find(d => d.tipo === 'oc').id;
    expect((await fetch(`${baseURL()}/api/ot-documentos/item/${ocId}/archivo`, { headers: { Authorization: `Bearer ${mec}` } })).status).toBe(403);
});

test('el permiso nuevo aparece en el catálogo de permisos', async () => {
    const perms = (await get('/api/roles/permisos', { token: admin })).data;
    expect(JSON.stringify(perms)).toContain('ot_foto_subir');
});

test('el legajo completo se descarga en un .zip (OT y unidad); el mecánico solo recibe las fotos', async () => {
    const pedir = (token, ruta) => fetch(`${baseURL()}/api/ot-documentos${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
    const r = await pedir(admin, `/${OT}/zip`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/zip');
    expect(decodeURIComponent(r.headers.get('content-disposition'))).toContain(`legajo-OT-${OT}.zip`);
    const zip = Buffer.from(await r.arrayBuffer());
    const texto = zip.toString('latin1');
    expect(texto).toContain('LEEME.txt');
    expect(texto).toMatch(/oc_/);            // el PDF de la OC
    expect(texto).toMatch(/foto_/);          // y las fotos
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
    // por unidad: agrupa en una carpeta por OT
    const u = await pedir(admin, `/unidad/${encodeURIComponent('LF' + s)}/zip`);
    expect(u.status).toBe(200);
    expect(Buffer.from(await u.arrayBuffer()).toString('latin1')).toContain(`OT ${OT}/`);
    // el mecánico con permiso de fotos: sin la OC
    const m = Buffer.from(await (await pedir(mec, `/${OT}/zip`)).arrayBuffer()).toString('latin1');
    expect(m).toMatch(/foto_/);
    expect(m).not.toMatch(/oc_/);
});
