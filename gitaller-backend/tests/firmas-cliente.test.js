'use strict';
// Firma del cliente en pantalla: pedido, firma, vigencia (tipeo vs. cambio real), inmutabilidad, omisión y exigencia al entregar.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin; const ot = `6${s}`;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const trazo = [Array.from({ length: 12 }, (_, i) => ({ x: i * 3, y: i * 2, t: i * 10 }))];
const datosFirma = { acepto: true, nombre: 'Juan Pérez', dni: '30123456', relacion: 'titular', png: PNG, trazo };
const A = (p) => `/api/firmas${p}`;

beforeAll(async () => {
    admin = await loginAdmin();
    expect((await post('/api/ordenes', { ot, cliente: `CLI FIRMA ${s}`, patente: `FM${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin })).status).toBe(200);
});

test('sin activar no se puede pedir la firma', async () => {
    await put(A('/config'), { activo: false, pantallas: [] }, { token: admin });
    const r = await post(A(`/ot/${ot}/ingreso/solicitar`), {}, { token: admin });
    expect(r.status).toBe(409);
});

test('pedido → pantalla → firma → vigente; y el documento no cuenta como copia impresa', async () => {
    expect((await put(A('/config'), { activo: true }, { token: admin })).data.activo).toBe(true);
    const antes = (await get(`/api/cumplimiento/os/${ot}/documento/ingreso`, { token: admin })).data.impresion.copia_numero;
    const sol = await post(A(`/ot/${ot}/ingreso/solicitar`), { pantalla: 'mostrador' }, { token: admin });
    expect(sol.status).toBe(200);
    expect((await get(A(`/ot/${ot}`), { token: admin })).data.documentos[0].estado).toBe('pendiente');
    const pend = (await get(A('/pantalla/pendiente?pantalla=mostrador'), { token: admin })).data;
    expect(pend.solicitud.id).toBe(sol.data.solicitud_id);
    const doc = (await get(A(`/pantalla/${sol.data.solicitud_id}`), { token: admin })).data;
    expect(doc.documento.ot).toBe(ot);
    // ver el documento en la pantalla no suma copias impresas
    const despues = (await get(`/api/cumplimiento/os/${ot}/documento/ingreso`, { token: admin })).data.impresion.copia_numero;
    expect(despues).toBe(antes + 1);

    // rechazos: sin aceptar, sin DNI, firma vacía
    expect((await post(A(`/pantalla/${sol.data.solicitud_id}/firmar`), { ...datosFirma, acepto: false }, { token: admin })).status).toBe(400);
    expect((await post(A(`/pantalla/${sol.data.solicitud_id}/firmar`), { ...datosFirma, dni: '' }, { token: admin })).status).toBe(400);
    expect((await post(A(`/pantalla/${sol.data.solicitud_id}/firmar`), { ...datosFirma, trazo: [[{ x: 1, y: 1 }]] }, { token: admin })).status).toBe(400);
    const f = await post(A(`/pantalla/${sol.data.solicitud_id}/firmar`), datosFirma, { token: admin });
    expect(f.status).toBe(200);
    expect(f.data.hash_firma).toMatch(/^[0-9a-f]{64}$/);
    expect((await post(A(`/pantalla/${sol.data.solicitud_id}/firmar`), datosFirma, { token: admin })).status).toBe(409);
    expect((await get(A(`/ot/${ot}`), { token: admin })).data.documentos[0].estado).toBe('firmada');
    expect((await get(A('/pantalla/pendiente'), { token: admin })).data.solicitud).toBeNull();
});

test('un error de tipeo no invalida la firma; un cambio de valores sí', async () => {
    const ver = async () => (await get(A(`/ot/${ot}`), { token: admin })).data.documentos[0].estado;
    // tipeo: se corrige el texto de la falla (ya había o no: se carga con texto y luego se corrige)
    expect((await put(`/api/cumplimiento/os/${ot}`, { datos: { falla_cliente: 'ruido en la tracción' } }, { token: admin })).status).toBe(200);
    const tras1 = await ver();
    expect(['firmada', 'desactualizada']).toContain(tras1); // la falla es un comentario nuevo si antes estaba vacía
    // Firmar de nuevo para partir de un estado vigente
    const s2 = await post(A(`/ot/${ot}/ingreso/solicitar`), {}, { token: admin });
    expect((await post(A(`/pantalla/${s2.data.solicitud_id}/firmar`), datosFirma, { token: admin })).status).toBe(200);
    expect(await ver()).toBe('firmada');
    expect((await put(`/api/cumplimiento/os/${ot}`, { datos: { falla_cliente: 'ruido en la traccion' } }, { token: admin })).status).toBe(200);
    expect(await ver()).toBe('firmada'); // solo cambió la redacción
    expect((await put(`/api/cumplimiento/os/${ot}`, { datos: { costo_estimado_modo: 'monto', costo_estimado_monto: 150000 } }, { token: admin })).status).toBe(200);
    expect(await ver()).toBe('desactualizada'); // cambió un valor
});

test('exigir al entregar: sin firma se frena; con motivo registrado se puede', async () => {
    expect((await put(A('/config'), { activo: true, exigir: true }, { token: admin })).data.exigir).toBe(true);
    const falta = async () => (await get(A(`/ot/${ot}`), { token: admin })).data.faltan_para_entregar;
    expect((await falta()).length).toBe(2); // el ingreso quedó desactualizado y el cierre sin firmar
    expect((await post(A(`/ot/${ot}/ingreso/omitir`), { motivo: '' }, { token: admin })).status).toBe(400);
    expect((await post(A(`/ot/${ot}/ingreso/omitir`), { motivo: 'El cliente retiró la unidad sin pasar por el mostrador' }, { token: admin })).status).toBe(200);
    expect((await falta()).length).toBe(1);
    expect((await post(A(`/ot/${ot}/cierre/omitir`), { motivo: 'El cliente retiró la unidad sin pasar por el mostrador' }, { token: admin })).status).toBe(200);
    expect(await falta()).toEqual([]);
    // desactivar la exigencia desactiva el control
    await put(A('/config'), { exigir: false }, { token: admin });
    expect(await falta()).toEqual([]);
});

test('varias pantallas: el pedido llega solo a la pantalla elegida', async () => {
    expect((await put(A('/config'), { activo: true, pantallas: ['Mostrador', 'Oficina'] }, { token: admin })).data.pantallas).toEqual(['Mostrador', 'Oficina']);
    expect((await post(A(`/ot/${ot}/cierre/solicitar`), {}, { token: admin })).status).toBe(400); // falta elegir pantalla
    expect((await post(A(`/ot/${ot}/cierre/solicitar`), { pantalla: 'Otra' }, { token: admin })).status).toBe(400);
    const r = await post(A(`/ot/${ot}/cierre/solicitar`), { pantalla: 'Oficina' }, { token: admin });
    expect(r.status).toBe(200);
    expect((await get(A('/pantalla/pendiente?pantalla=Mostrador'), { token: admin })).data.solicitud).toBeNull();
    expect((await get(A('/pantalla/pendiente?pantalla=Oficina'), { token: admin })).data.solicitud.id).toBe(r.data.solicitud_id);
    await post(A(`/solicitudes/${r.data.solicitud_id}/cancelar`), {}, { token: admin });
    await put(A('/config'), { pantallas: [] }, { token: admin });
});

// Regenerar documentos: lo firmado no se borra y el nuevo cambia de nombre (en este archivo para no pisar la configuración de firmas de otros tests).
describe('regenerar con firma', () => {
    const fs = require('fs'), os = require('os'), path = require('path');
    const { STATE_FILE } = require('./setup/globalSetup');
    const base = () => JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).baseURL;
    const OTR = `78${s}`;
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-rgf-'));
    const PDFB = (t) => Buffer.from(`%PDF-1.4\n%${t}\n`);
    const regenerar = async (campos) => {
        const fd = new FormData();
        for (const [k, v] of Object.entries(campos)) fd.append(k, new Blob([v], { type: 'application/pdf' }), `${k}.pdf`);
        const res = await fetch(`${base()}/api/ot-documentos/${OTR}/regenerar`, { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, body: fd });
        return { status: res.status, data: await res.json().catch(() => ({})) };
    };
    test('un documento firmado no se borra y el nuevo cambia de nombre', async () => {
        await put('/api/configuracion/documentos', { carpeta_documentos: carpeta }, { token: admin });
        expect((await post('/api/ordenes', { ot: OTR, cliente: `CLI RGF ${s}`, patente: `RF${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin })).status).toBe(200);
        await put(A('/config'), { activo: true, pantallas: [] }, { token: admin });
        const sol = await post(A(`/ot/${OTR}/cierre/solicitar`), {}, { token: admin });
        const f = await post(A(`/pantalla/${sol.data.solicitud_id}/firmar`), datosFirma, { token: admin });
        expect(f.status).toBe(200);
        const fd = new FormData(); fd.append('archivo', new Blob([PDFB('firmado')], { type: 'application/pdf' }), `Orden de cierre firmada - OT ${OTR}.pdf`);
        expect((await fetch(`${base()}/api/firmas/pantalla/firma/${f.data.firma_id}/pdf`, { method: 'POST', headers: { Authorization: `Bearer ${admin}` }, body: fd })).status).toBe(200);
        const r = await regenerar({ cierre: PDFB('nuevo2') });
        expect(r.status).toBe(200);
        expect(r.data.documentos[0].conservados_firmados).toBe(1);
        const nombres = (await get(`/api/ot-documentos/${OTR}`, { token: admin })).data.filter(d => !d.borrado_en).map(d => d.nombre_original);
        expect(nombres).toContain(`Orden de cierre firmada - OT ${OTR}.pdf`);
        expect(nombres.some(n => /^Orden de cierre - OT .* \(regenerado .*\)\.pdf$/.test(n))).toBe(true);
        await put('/api/configuracion/documentos', { carpeta_documentos: '' }, { token: admin });
    });
});
