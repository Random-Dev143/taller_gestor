'use strict';
// Fase 2 · OT extendida, operaciones con SRT/UT, Orden de Cierre y Anexo de garantía. Las garantías no se cierran sin la ficha completa.
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let admin;
const C = '/api/cumplimiento';
const crear = async (ot, extra = {}) => {
    const r = await post('/api/ordenes', { ot, cliente: `CLI F2 ${s}`, patente: `F2${s}${ot.slice(-1)}`, unidad: 'Stralis', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3', ...extra }, { token: admin });
    expect(r.status).toBe(200);
};
const FICHA = { datos: { falla_cliente: 'Pérdida de potencia en carga', fecha_falla: '2026-12-20', kilometraje: 438556 }, unidad: { chasis: '8ATM2SSH0PX119947' },
    operaciones: [{ srt: '2954 01 102', descripcion: 'Preparación estación', ut: 1, cargo: 'G' }] };

beforeAll(async () => {
    admin = await loginAdmin();
    expect((await put(`${C}/config`, { garantia_exigir_datos: 1 }, { token: admin })).status).toBe(200);
});
afterAll(async () => { await put(`${C}/config`, { garantia_exigir_datos: 0 }, { token: admin }); });

test('una OT común: datos extendidos, operaciones con SRT validado y baja lógica con motivo', async () => {
    const ot = `71${s}1`; await crear(ot);
    const v0 = (await get(`${C}/os/${ot}`, { token: admin })).data;
    expect(v0).toMatchObject({ lleva_reclamo: false, faltantes: [] });
    expect(v0.datos).toMatchObject({ costo_estimado_modo: 'a_presupuestar', prueba_ruta: 0 });
    // SRT inválido (no son 9 dígitos)
    expect((await put(`${C}/os/${ot}`, { operaciones: [{ srt: '12345', descripcion: 'x', ut: 1 }] }, { token: admin })).status).toBe(400);
    const g = await put(`${C}/os/${ot}`, { datos: { preorden: '108358', retorno: true, hora_prometida: '2026-12-30T18:00', costo_estimado_modo: 'monto', costo_estimado_monto: 150000, horas_motor: 5200 },
        unidad: { van: 'VAN-77', motor: 'F3BE3681N', fin_garantia: '2027-01-08' },
        operaciones: [{ requerimiento: 'Diagnóstico pérdida de potencia', srt: '295401102', descripcion: 'Preparación Estación EASY', ut: 1, cargo: 'C' }, { srt: '2954 10 104', descripcion: 'Diagnóstico motor', ut: 4 }] }, { token: admin });
    expect(g.status).toBe(200);
    expect(g.data.datos).toMatchObject({ preorden: '108358', retorno: 1, costo_estimado_monto: 150000 });
    expect(g.data.unidad).toMatchObject({ van: 'VAN-77', motor: 'F3BE3681N', fin_garantia: '2027-01-08' });
    expect(g.data.orden.horas_motor).toBe(5200);
    expect(g.data.operaciones.map(o => o.srt)).toEqual(['2954 01 102', '2954 10 104']);
    // baja: exige motivo y la operación queda (baja lógica)
    const id = g.data.operaciones[1].id;
    expect((await put(`${C}/os/${ot}`, { operaciones: [{ id, baja: true }] }, { token: admin })).status).toBe(400);
    const b = await put(`${C}/os/${ot}`, { operaciones: [{ id, baja: true, baja_motivo: 'Cargada por error' }] }, { token: admin });
    expect(b.status).toBe(200);
    expect(b.data.operaciones.find(o => o.id === id)).toMatchObject({ baja: 1, baja_motivo: 'Cargada por error' });
    // todo cambio quedó en la bitácora
    const bit = (await get(`${C}/auditoria/bitacora?entidad=orden&id=${ot}`, { token: admin })).data;
    expect(bit.filas.filter(f => f.accion === 'OS_EDITAR').length).toBeGreaterThanOrEqual(2);
});

test('una garantía no se puede cerrar (controlar) sin la ficha completa; con la ficha sí', async () => {
    const ot = `71${s}2`; await crear(ot, { tipo_servicio: 'reparacion_garantia', es_garantia: true });
    expect((await get(`${C}/os/${ot}`, { token: admin })).data.faltantes.length).toBeGreaterThanOrEqual(4);
    const c1 = await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token: admin });
    expect(c1.status).toBe(409);
    expect(c1.data.error).toMatch(/ficha completa/i);
    expect(c1.data.error).toMatch(/falla expresada/i);
    // SRT sin UT sigue faltando
    await put(`${C}/os/${ot}`, { ...FICHA, operaciones: [{ srt: '2954 01 102', descripcion: 'Prep', ut: 0, cargo: 'G' }] }, { token: admin });
    expect((await get(`${C}/os/${ot}`, { token: admin })).data.faltantes.join(' ')).toMatch(/UT/);
    const op = (await get(`${C}/os/${ot}`, { token: admin })).data.operaciones[0];
    await put(`${C}/os/${ot}`, { operaciones: [{ id: op.id, ut: 2 }] }, { token: admin });
    expect((await get(`${C}/os/${ot}`, { token: admin })).data.faltantes).toEqual([]);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token: admin })).status).toBe(200);
});

test('con la OT controlada, modificar los datos pide causa (428) y queda auditado con esa causa', async () => {
    const ot = `71${s}3`; await crear(ot);
    expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token: admin })).status).toBe(200);
    const sin = await put(`${C}/os/${ot}`, { datos: { km_salida: 10 } }, { token: admin, headers: { 'X-Causa': '' } });
    expect(sin.status).toBe(428);
    expect(sin.data.requiere_causa).toBe(true);
    const con = await put(`${C}/os/${ot}`, { datos: { km_salida: 438571, prueba_ruta: true } }, { token: admin, headers: { 'X-Causa': encodeURIComponent('Se olvidó el km de salida') } });
    expect(con.status).toBe(200);
    const bit = (await get(`${C}/auditoria/bitacora?entidad=orden&id=${ot}`, { token: admin })).data.filas.find(f => f.accion === 'OS_EDITAR');
    expect(bit.causa).toBe('Se olvidó el km de salida');
    expect(bit.antes.datos.km_salida).toBeNull();
    expect(bit.despues.datos.km_salida).toBe(438571);
});

test('Orden de Cierre: operaciones con SRT/UT, tiempos de taller por técnico, piezas, control y sello; cada impresión suma una copia', async () => {
    const ot = `71${s}4`; await crear(ot);
    await put(`${C}/os/${ot}`, { datos: { falla_cliente: 'Ruido en el motor', kilometraje: 1000, km_salida: 1015 }, operaciones: [{ srt: '2954 01 102', descripcion: 'Preparación', ut: 1, cargo: 'C' }] }, { token: admin });
    const d1 = await get(`${C}/os/${ot}/documento/cierre`, { token: admin });
    expect(d1.status).toBe(200);
    expect(d1.data).toMatchObject({ ot, tipo: 'cierre', prioridad: 'NORMAL', minutos_por_ut: 6 });
    expect(d1.data.tiempos.filas[0]).toMatchObject({ srt: '2954 01 102', ut: 1, ref_min: 6 });
    expect(d1.data.tiempos.total).toMatchObject({ ut: 1, ref_min: 6 });
    expect(d1.data.impresion).toMatchObject({ copia_numero: 1, original: true, sellada: false });
    expect(d1.data.impresion.hash).toMatch(/^[0-9a-f]{64}$/);
    const d2 = await get(`${C}/os/${ot}/documento/cierre`, { token: admin });
    expect(d2.data.impresion).toMatchObject({ copia_numero: 2, original: false });
    expect((await get(`${C}/os/${ot}`, { token: admin })).data.impresiones.length).toBe(2);
    expect((await get(`${C}/os/${ot}/documento/garantia`, { token: admin })).status).toBe(409);    // el anexo es solo para garantías/PDI
    expect((await get(`${C}/os/${ot}/documento/otro`, { token: admin })).status).toBe(400);
});

test('el anexo de garantía lleva los datos de la ficha y las piezas con su marca de causante', async () => {
    const ot = `71${s}5`; await crear(ot, { tipo_servicio: 'reparacion_garantia', es_garantia: true });
    const r = await put(`${C}/os/${ot}`, { ...FICHA, garantia: { cuenta: 'B', codigo_averia: '1234567890123', codigo_inconveniente: '123456', autorizacion_nro: 'AP-1', causa: 'Sensor NOx en falla', correccion: 'Se reemplazó el sensor' } }, { token: admin });
    expect(r.status).toBe(200);
    const d = (await get(`${C}/os/${ot}/documento/garantia`, { token: admin })).data;
    expect(d).toMatchObject({ lleva_reclamo: true, tipo: 'garantia', prioridad: 'ALTA' });
    expect(d.garantia).toMatchObject({ cuenta: 'B', codigo_averia: '1234567890123', causa: 'Sensor NOx en falla' });
    expect(d.unidad.chasis).toBe('8ATM2SSH0PX119947');
    expect(d.operaciones[0]).toMatchObject({ srt: '2954 01 102', cargo: 'G' });
});
