'use strict';
// Fase 3: los plazos de garantía se calculan desde las fechas (30 días para reclamar, 90 días de conservación desde el pago) y avisan.
const { get, post, put, loginAdmin } = require('./helpers/api');
const { calcularPlazos } = require('../modules/os/garantia-plazos.service');

const s = Date.now().toString().slice(-6);
const C = '/api/cumplimiento';
const HOY = '2026-12-28';
const P = { garantia_plazo_reclamo_dias: 30, garantia_plazo_conservar_dias: 90, garantia_alerta_dias: 7 };
const dia = (n) => new Date(Date.now() - 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

describe('cálculo (días corridos)', () => {
    test('en plazo, por vencer, vencido y reclamado', () => {
        expect(calcularPlazos({ fecha_reparacion: '2026-12-20' }, HOY, P)).toMatchObject({ limite_reclamo: '2027-01-19', dias_para_reclamar: 22, estado_reclamo: 'en_plazo', alertas: [], nivel: null });
        const pv = calcularPlazos({ fecha_reparacion: '2026-12-05' }, HOY, P);
        expect(pv).toMatchObject({ limite_reclamo: '2027-01-04', dias_para_reclamar: 7, estado_reclamo: 'por_vencer', nivel: 'alta' });
        expect(calcularPlazos({ fecha_reparacion: '2026-12-01' }, HOY, P).alertas[0].texto).toMatch(/Quedan 3 días/);
        const v = calcularPlazos({ fecha_reparacion: '2026-11-01' }, HOY, P);
        expect(v).toMatchObject({ estado_reclamo: 'vencido', nivel: 'critica' });
        expect(v.alertas[0].texto).toMatch(/venció el 2026-12-01 \(hace 27 días\)/);
        expect(calcularPlazos({ fecha_reparacion: '2026-11-01', reclamado: true }, HOY, P)).toMatchObject({ estado_reclamo: 'reclamado', alertas: [] });
        expect(calcularPlazos({ fecha_reparacion: '2026-11-01', rechazado: true }, HOY, P).estado_reclamo).toBe('rechazado');
        expect(calcularPlazos({}, HOY, P).estado_reclamo).toBe('sin_fecha');
    });
    test('la pieza se conserva 90 días desde el pago; si la marca no la pide, se puede descartar; si la pide, hay que enviarla', () => {
        const base = { fecha_reparacion: '2026-06-01', reclamado: true, piezas_causantes: 1, piezas_sin_ubicacion: 0 };
        expect(calcularPlazos(base, HOY, P).estado_pieza).toBe('conservar');                                  // sin pago todavía
        expect(calcularPlazos({ ...base, fecha_pago: '2026-12-01' }, HOY, P)).toMatchObject({ conservar_hasta: '2027-03-01', estado_pieza: 'conservar', dias_para_descartar: 63 });
        const d = calcularPlazos({ ...base, fecha_pago: '2026-09-01' }, HOY, P);
        expect(d).toMatchObject({ conservar_hasta: '2026-11-30', estado_pieza: 'descartable', nivel: 'info' });
        expect(calcularPlazos({ ...base, fecha_pago: '2026-09-01', pieza_descartada: '2026-12-02' }, HOY, P)).toMatchObject({ estado_pieza: 'descartada', alertas: [] });
        const e = calcularPlazos({ ...base, fecha_pago: '2026-09-01', envio_scrap: '2026-11-10' }, HOY, P);
        expect(e).toMatchObject({ estado_pieza: 'envio_pedido', nivel: 'alta' });
        expect(calcularPlazos({ ...base, envio_scrap: '2026-11-10', pieza_enviada: '2026-11-12' }, HOY, P)).toMatchObject({ estado_pieza: 'enviada', alertas: [] });
        expect(calcularPlazos({ ...base, piezas_sin_ubicacion: 1 }, HOY, P).alertas.map(a => a.codigo)).toContain('pieza_sin_ubicacion');
        expect(calcularPlazos({ fecha_reparacion: '2026-12-20', reclamado: true }, HOY, P).estado_pieza).toBe('sin_pieza');
    });
});

describe('API', () => {
    let admin;
    beforeAll(async () => { admin = await loginAdmin(); });
    const crearCerrada = async (ot, i) => {
        expect((await post('/api/ordenes', { ot, cliente: `CLI PL ${s}${i}`, patente: `PL${s}${i}`, unidad: 'Stralis', asesor_legajo: 'ADMIN', tipo_servicio: 'reparacion_garantia', es_garantia: true }, { token: admin })).status).toBe(200);
        expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token: admin })).status).toBe(200);
    };

    test('ficha y panel de garantías traen los plazos; la fecha de reparación cargada manda sobre el cierre', async () => {
        const ot = `72${s}1`; await crearCerrada(ot, 1);
        const v = (await get(`${C}/os/${ot}`, { token: admin })).data;
        expect(v.plazos.fecha_reparacion).toBe(dia(0));
        expect(v.plazos.limite_reclamo).toBe(dia(30));
        expect(v.plazos.estado_reclamo).toBe('en_plazo');
        const g = await put(`${C}/os/${ot}`, { garantia: { fecha_reparacion: dia(-26) } }, { token: admin, headers: { 'X-Causa': encodeURIComponent('Fecha real de reparación') } });
        expect(g.status).toBe(200);
        expect(g.data.plazos).toMatchObject({ limite_reclamo: dia(4), estado_reclamo: 'por_vencer', nivel: 'alta' });
        const panel = (await get(`/api/ordenes/garantias/reclamos?busqueda=${ot}`, { token: admin })).data.data[0];
        expect(panel.plazos).toMatchObject({ estado_reclamo: 'por_vencer', limite_reclamo: dia(4) });
        const al = (await get(`${C}/garantia/alertas`, { token: admin })).data;
        expect(al.find(x => x.ot === ot).plazos.alertas[0].codigo).toBe('reclamo_por_vencer');
    });

    test('al reclamar la OT, deja de avisar; la fecha de pago sale de la factura a la marca y fija la conservación de la pieza', async () => {
        const ot = `72${s}2`; await crearCerrada(ot, 2);
        await put(`${C}/os/${ot}`, { garantia: { fecha_reparacion: dia(-27) } }, { token: admin, headers: { 'X-Causa': encodeURIComponent('Fecha real') } });
        expect((await get(`${C}/garantia/alertas`, { token: admin })).data.some(x => x.ot === ot)).toBe(true);
        // reclamo con SAP y monto
        expect((await post(`/api/tablero/facturas/${ot}/reclamar`, { numero_sap: `SAP${s}`, monto_reclamado: 1000 }, { token: admin })).status).toBe(200);
        expect((await get(`${C}/garantia/alertas`, { token: admin })).data.some(x => x.ot === ot)).toBe(false);
        // factura a la marca con fecha → fecha de pago
        expect((await post(`/api/tablero/facturas/${ot}/extra`, { tipo: 'marca', numero: `FM${s}`, monto_neto: 1000, fecha_factura: dia(-10) }, { token: admin })).status).toBe(200);
        const v = (await get(`${C}/os/${ot}`, { token: admin })).data;
        expect(v.plazos.estado_reclamo).toBe('reclamado');
        expect(v.plazos.fecha_pago).toBe(dia(-10));
    });

    test('los plazos se configuran', async () => {
        expect((await get(`${C}/config`, { token: admin })).data).toMatchObject({ garantia_plazo_reclamo_dias: '30', garantia_plazo_conservar_dias: '90', garantia_alerta_dias: '7' });
        expect((await put(`${C}/config`, { garantia_plazo_reclamo_dias: 45 }, { token: admin })).data.garantia_plazo_reclamo_dias).toBe('45');
        const ot = `72${s}3`; await crearCerrada(ot, 3);
        expect((await get(`${C}/os/${ot}`, { token: admin })).data.plazos.limite_reclamo).toBe(dia(45));
        expect((await put(`${C}/config`, { garantia_plazo_reclamo_dias: 0 }, { token: admin })).status).toBe(400);
        expect((await put(`${C}/config`, { garantia_plazo_conservar_dias: 'x' }, { token: admin })).status).toBe(400);
        expect((await put(`${C}/config`, { garantia_plazo_reclamo_dias: 30, garantia_plazo_conservar_dias: 90, garantia_alerta_dias: 7 }, { token: admin })).status).toBe(200);
    });
});

describe('verificación de copias (QR)', () => {
    test('una copia impresa se reconoce, y avisa si la OT cambió después', async () => {
        const admin = await loginAdmin();
        const ot = `73${s}1`;
        await post('/api/ordenes', { ot, cliente: `CLI QR ${s}`, patente: `QR${s}`, unidad: 'Stralis', asesor_legajo: 'ADMIN', tipo_servicio: 'servicio_m3' }, { token: admin });
        const d = (await get(`${C}/os/${ot}/documento/cierre`, { token: admin })).data;
        expect(d.impresion.codigo_qr).toBe(`GIT|${ot}|cierre|1|${d.impresion.hash.slice(0, 12)}`);
        const r = (await get(`${C}/verificar?codigo=${encodeURIComponent(d.impresion.codigo_qr)}`, { token: admin })).data;
        expect(r).toMatchObject({ valida: true, ot, tipo: 'cierre', copia: 1, vigente: true });
        const mal = (await get(`${C}/verificar?codigo=${encodeURIComponent(`GIT|${ot}|cierre|1|000000000000`)}`, { token: admin })).data;
        expect(mal.valida).toBe(false);
        expect((await get(`${C}/verificar?codigo=${encodeURIComponent(`GIT|${ot}|cierre|9|${d.impresion.hash.slice(0, 12)}`)}`, { token: admin })).data.valida).toBe(false);
        expect((await get(`${C}/verificar?codigo=basura`, { token: admin })).status).toBe(400);
    });
});
