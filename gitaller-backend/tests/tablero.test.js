'use strict';
// Tablero de procesos: etapas, historial inalterable, repuestos del turno con check, diagnóstico, factura y entrega.
const fs = require('fs');
const os = require('os');
const path = require('path');
// La lógica pura se prueba cargando el servicio en ESTE proceso: que use una base temporal, nunca la del usuario.
process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-puro-'));
const { get, post, put, del, loginAdmin } = require('./helpers/api');
const { execFileSync } = require('child_process');
const tablero = require('../modules/tablero/tablero.service');

let token;
beforeAll(async () => { token = await loginAdmin(); });

const base = { sabados: true, feriados: new Set() };

describe('etapas (lógica pura)', () => {
    test('el turno entra en N-3, N-2 y N-1 según los días hábiles que faltan', () => {
        expect(tablero.etapaDeFecha(9)).toBe('turno');
        expect(tablero.etapaDeFecha(3)).toBe('n3');
        expect(tablero.etapaDeFecha(2)).toBe('n2');
        expect(tablero.etapaDeFecha(1)).toBe('n1');
        expect(tablero.etapaDeFecha(0)).toBe('hoy');
    });

    test('los domingos y feriados no cuentan como días hábiles; el sábado según la configuración', () => {
        const manana = new Date(Date.now() - 3 * 3600e3); manana.setUTCDate(manana.getUTCDate() + 1);
        const pasadoAMananaSql = (n) => { const d = new Date(Date.now() + n * 86400e3); return d.toISOString().slice(0, 19).replace('T', ' '); };
        const sinSabado = tablero.diasHabilesHasta(pasadoAMananaSql(14), { sabados: false, feriados: new Set() });
        const conSabado = tablero.diasHabilesHasta(pasadoAMananaSql(14), { sabados: true, feriados: new Set() });
        expect(sinSabado).toBe(10);
        expect(conSabado).toBeGreaterThanOrEqual(11);
        expect(tablero.diasHabilesHasta(pasadoAMananaSql(-2), base)).toBe(0);
    });

    const ot = (o = {}) => ({ acts: 0, acts_fin: 0, acts_curso: 0, acts_pausa: 0, cargos_pend: 0, espera_tipo: null, controlada: 0, estado_actual: 'En Espera', factura_nro: null, ...o });
    const tarj = (o, extra = {}) => tablero.decidir({ ot_datos: o, rep_pend: 0, requiere_dx: false, dx_hecho: false, ...extra }, null);

    test('OT: en espera → en proceso → pausado → a controlar → a facturar → listo', () => {
        expect(tarj(ot()).etapa).toBe('en_espera');
        expect(tarj(ot({ acts: 2, acts_curso: 1 })).etapa).toBe('en_proceso');
        expect(tarj(ot({ acts: 2, acts_pausa: 1 })).subestado).toBe('Pausa del mecánico');
        expect(tarj(ot({ acts: 2, acts_fin: 1, acts_pausa: 1, espera_tipo: 'cliente' }))).toMatchObject({ etapa: 'pausado', subestado: 'Aceptación de presupuesto' });
        expect(tarj(ot({ acts: 1, espera_tipo: 'terceros' })).subestado).toBe('Trabajos de terceros');
        expect(tarj(ot({ acts: 1, espera_tipo: 'repuestos' })).subestado).toBe('Espera de repuestos');
        expect(tarj(ot({ acts: 2, acts_fin: 2 })).etapa).toBe('a_controlar');
        expect(tarj(ot({ acts: 2, acts_fin: 2, cargos_pend: 1 }))).toMatchObject({ etapa: 'pausado', subestado: 'Espera de repuestos' });
        expect(tarj(ot({ acts: 2, acts_fin: 2, controlada: 1, estado_actual: 'Finalizada' })).etapa).toBe('a_facturar');
        expect(tarj(ot({ acts: 2, acts_fin: 2, controlada: 1, estado_actual: 'Finalizada', factura_nro: 'A-1' })).etapa).toBe('listo');
        expect(tarj(ot({ acts: 2, acts_fin: 2, controlada: 1, estado_actual: 'Finalizada', factura_nro: 'A-1', cargos_pend: 1 })).etapa).toBe('a_facturar');
    });

    test('con repuestos sin confirmar o diagnóstico pendiente la OT no pasa a "en espera"', () => {
        expect(tarj(ot(), { rep_pend: 2 }).etapa).toBe('repuestos');
        expect(tarj(ot(), { requiere_dx: true }).etapa).toBe('diagnostico');
        expect(tarj(ot(), { requiere_dx: true, dx_hecho: true }).etapa).toBe('en_espera');
        expect(tarj(ot({ acts: 1, acts_curso: 1 }), { rep_pend: 2 }).etapa).toBe('en_proceso');   // ya empezó: no se frena
    });

    test('turno sin OT: repuestos sin confirmar primero; diagnóstico el día del turno', () => {
        const t = (dias, extra) => tablero.decidir({ ot_datos: null, rep_pend: 0, requiere_dx: false, dx_hecho: false, ...extra }, dias).etapa;
        expect(t(2, {})).toBe('n2');
        expect(t(2, { rep_pend: 1 })).toBe('repuestos');
        expect(t(2, { requiere_dx: true })).toBe('n2');
        expect(t(0, { requiere_dx: true })).toBe('diagnostico');
        expect(t(0, { requiere_dx: true, dx_hecho: true })).toBe('hoy');
    });
});

describe('flujo completo por la API', () => {
    const s = Date.now().toString().slice(-5);
    let turnoId, otNro, tarjeta;

    const tarjetaDe = async () => {
        const b = (await get('/api/tablero', { token })).data;
        return b.tarjetas.find(c => c.turno_id === turnoId);
    };

    test('un turno de hoy con diagnóstico y repuestos', async () => {
        const hoy = new Date(Date.now() - 3 * 3600e3 + 3600e3).toISOString().slice(0, 16);   // hoy (hora local) + 1 h
        const r = await post('/api/turnos', { fecha_hora: hoy, cliente: `TABLERO ${s}`, patente: `TB${s}`, unidad: 'Tector 170E28', motivo: 'Ruido', horas_estimadas: 2, requiere_diagnostico: true }, { token });
        expect(r.status).toBeLessThan(300);
        turnoId = r.data.id;
        const c = await tarjetaDe();
        expect(c).toBeTruthy();
        expect(['hoy', 'diagnostico']).toContain(c.etapa);
        expect(c.requiere_dx).toBe(true);
        tarjeta = c.id;

        const rep = await post(`/api/tablero/turnos/${turnoId}/repuestos`, { items: [{ descripcion: 'Filtro de aceite', cantidad: 1 }, { descripcion: 'Pastillas de freno', cantidad: 2 }] }, { token });
        expect(rep.status).toBe(200);
        expect(rep.data.correo.enviado).toBe(false);          // el correo viene desactivado
        expect((await tarjetaDe()).etapa).toBe('repuestos');
    });

    test('la vista de repuestos lista el turno con sus renglones y el check; admite búsqueda', async () => {
        const v = (await get(`/api/tablero/repuestos?q=${encodeURIComponent('pastillas')}`, { token })).data;
        const f = v.find(x => x.turno_id === turnoId);
        expect(f.items).toHaveLength(2);
        expect(f.pendientes).toBe(2);
        expect(f.items.every(i => i.confirmado === false)).toBe(true);
        expect((await get(`/api/tablero/repuestos?q=zzzzno`, { token })).data.some(x => x.turno_id === turnoId)).toBe(false);
    });

    test('repuestos tilda el check: con todo confirmado la tarjeta sale de "repuestos"', async () => {
        const f = (await get('/api/tablero/repuestos', { token })).data.find(x => x.turno_id === turnoId);
        expect((await post(`/api/tablero/repuestos/${f.items[0].id}/confirmar`, { confirmado: true }, { token })).status).toBe(200);
        expect((await tarjetaDe()).etapa).toBe('repuestos');          // falta uno
        expect((await post(`/api/tablero/repuestos/${f.items[1].id}/confirmar`, { confirmado: true }, { token })).status).toBe(200);
        expect((await tarjetaDe()).etapa).toBe('diagnostico');         // hoy y falta el diagnóstico
        const q = await del(`/api/tablero/repuestos/${f.items[0].id}`, { token });
        expect(q.status).toBe(409);                                    // confirmado: no se quita
    });

    test('marcar el diagnóstico como hecho; la OT nace en "en espera"', async () => {
        expect((await post(`/api/tablero/turnos/${turnoId}/diagnostico`, { nota: 'Rulemán de masa' }, { token })).status).toBe(200);
        expect((await tarjetaDe()).etapa).toBe('hoy');
        otNro = `6${s}01`;
        const g = await post(`/api/turnos/${turnoId}/generar-ot`, { ot: otNro, kilometraje: '1000', asesor_legajo: 'ADMIN' }, { token });
        expect(g.status).toBe(200);
        await new Promise(r => setTimeout(r, 700));                   // el tablero se pone al día solo tras el cambio
        const c = await tarjetaDe();
        expect(c.etapa).toBe('en_espera');
        expect(c.ot).toBe(otNro);
    });

    test('el historial guarda cada paso con fecha, hora y quién; no se puede modificar ni borrar', async () => {
        const h = (await get(`/api/tablero/tarjetas/${tarjeta}/historial`, { token })).data;
        const pasos = h.movimientos.map(m => m.etapa_a);
        expect(pasos[0]).not.toBe(undefined);
        expect(pasos).toEqual(expect.arrayContaining(['repuestos', 'diagnostico', 'en_espera']));
        for (const m of h.movimientos) { expect(m.ts).toBeTruthy(); expect(m.usuario).toBeTruthy(); }
        expect(h.movimientos.some(m => m.origen === 'manual' && /Administrador|admin/i.test(m.usuario))).toBe(true);
    });

    test('la base rechaza modificar o borrar un movimiento del historial', () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-'));
        const script = `
            const { get, run } = require('./config/database');
            (async () => {
                for (let i = 0; i < 100; i++) { try { await get('SELECT 1 FROM tablero_movimientos LIMIT 1'); break; } catch (_) { await new Promise(r => setTimeout(r, 100)); } }
                await run("INSERT INTO tablero_tarjetas (clave, etapa) VALUES ('X:1', 'hoy')");
                await run("INSERT INTO tablero_movimientos (tarjeta_id, etapa_a, usuario) VALUES (1, 'hoy', 'u')");
                const out = {};
                try { await run("UPDATE tablero_movimientos SET usuario = 'otro' WHERE id = 1"); out.update = 'permitido'; } catch (e) { out.update = 'rechazado'; }
                try { await run("DELETE FROM tablero_movimientos WHERE id = 1"); out.delete = 'permitido'; } catch (e) { out.delete = 'rechazado'; }
                console.log('RESULTADO:' + JSON.stringify(out));
                process.exit(0);
            })();`;
        const out = execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), env: { ...process.env, APPDATA: tmp, JWT_SECRET: 'x'.repeat(40) }, encoding: 'utf8', timeout: 15000 });
        expect(JSON.parse(out.split('RESULTADO:')[1].trim())).toEqual({ update: 'rechazado', delete: 'rechazado' });
    });

    test('controlada → a facturar (con alerta); con cuenta corriente → listo para entregar sin factura; la factura se carga después', async () => {
        expect((await post(`/api/tablero/facturas/${otNro}`, { factura_nro: 'A-0001-123' }, { token })).status).toBe(409);   // sin controlar
        expect((await post(`/api/ordenes/${otNro}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
        await new Promise(r => setTimeout(r, 700));
        let c = await tarjetaDe();
        expect(c.etapa).toBe('a_facturar');
        expect(c.avisos).toEqual(expect.arrayContaining(['Sin factura no se puede entregar']));

        const lista = (await get(`/api/tablero/facturas?q=${otNro}`, { token })).data;
        expect(lista).toHaveLength(1);
        expect(lista[0]).toMatchObject({ ot: otNro, cliente: `TABLERO ${s}`, facturada: false, cuenta_corriente: false, controlada: true, etapa: 'a_facturar', alerta: true });
        expect((await get('/api/tablero/facturas/resumen', { token })).data.urgentes).toBeGreaterThanOrEqual(1);
        // Sin cuenta corriente y sin factura no se entrega.
        expect((await post(`/api/tablero/tarjetas/${tarjeta}/entregar`, {}, { token })).status).toBe(409);
        expect((await post(`/api/tablero/facturas/${otNro}/entregar`, {}, { token })).status).toBe(409);

        // El cliente pasa a cuenta corriente: la OT queda lista para entregar, sin alerta, y se factura después.
        expect((await put(`/api/tablero/clientes/${lista[0].cliente_id}/cuenta-corriente`, { cuenta_corriente: true }, { token })).status).toBe(200);
        c = await tarjetaDe();
        expect(c.etapa).toBe('listo');
        const fila = (await get(`/api/tablero/facturas/${otNro}`, { token })).data;
        expect(fila).toMatchObject({ cuenta_corriente: true, etapa: 'listo', alerta: false, entregada: false });

        expect((await post(`/api/tablero/facturas/${otNro}`, { factura_nro: '' }, { token })).status).toBe(400);
        expect((await post(`/api/tablero/tarjetas/${tarjeta}/entregar`, {}, { token })).status).toBe(200);
        expect(await tarjetaDe()).toBeUndefined();
        // Entregada pero sin factura: sigue en Facturación hasta que se facture.
        const despues = (await get(`/api/tablero/facturas?estado=pendientes&q=${otNro}`, { token })).data;
        expect(despues).toHaveLength(1);
        expect(despues[0]).toMatchObject({ entregada: true, facturada: false, alerta: false });
        expect((await post(`/api/tablero/facturas/${otNro}`, { factura_nro: 'A-0001-123' }, { token })).status).toBe(200);
        expect((await get(`/api/tablero/facturas?estado=pendientes&q=${otNro}`, { token })).data).toHaveLength(0);
        const h = (await get(`/api/tablero/tarjetas/${tarjeta}/historial`, { token })).data;
        expect(h.movimientos[h.movimientos.length - 1]).toMatchObject({ etapa_a: 'cerrada', subestado: 'Entregada' });
    });

    test('sin cuenta corriente: factura → listo → se entrega desde la OT; lo sin controlar también aparece en Facturación', async () => {
        const ot = `6${s}07`;
        expect((await post('/api/ordenes', { ot, cliente: `SINCC ${s}`, patente: `SC${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', monto_mano_obra: 100 }, { token })).status).toBe(200);
        // Todavía no está finalizada: no figura.
        expect((await get(`/api/tablero/facturas?q=${ot}`, { token })).data).toHaveLength(0);
        expect((await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token })).status).toBe(200);
        await new Promise(r => setTimeout(r, 700));
        const f = (await get(`/api/tablero/facturas/${ot}`, { token })).data;
        expect(f).toMatchObject({ etapa: 'a_facturar', alerta: true, cuenta_corriente: false });
        expect((await post(`/api/tablero/facturas/${ot}/entregar`, {}, { token })).status).toBe(409);
        expect((await post(`/api/tablero/facturas/${ot}`, { factura_nro: 'B-0001-77' }, { token })).status).toBe(200);
        expect((await get(`/api/tablero/facturas/${ot}`, { token })).data).toMatchObject({ etapa: 'listo', alerta: false, facturada: true });
        expect((await post(`/api/tablero/facturas/${ot}/entregar`, {}, { token })).status).toBe(200);
        expect((await get(`/api/tablero/facturas/${ot}`, { token })).data.entregada).toBe(true);
        expect((await get('/api/tablero/facturas/99999999', { token })).status).toBe(404);
    });

    test('los importes de una OT finalizada ya no se tocan desde la edición de la OT (solo desde Facturación)', async () => {
        const ot = `6${s}08`;
        await post('/api/ordenes', { ot, cliente: `SINCC ${s}`, patente: `SC${s}`, unidad: 'Daily', asesor_legajo: 'ADMIN', monto_mano_obra: 100 }, { token });
        const antes = (await get(`/api/ordenes/${ot}`, { token })).data;
        // En curso: se puede editar el importe
        expect((await put(`/api/ordenes/${ot}`, { monto_mano_obra: 250 }, { token })).status).toBe(200);
        expect((await get(`/api/ordenes/${ot}`, { token })).data.monto_mano_obra).toBe(250);
        await post(`/api/ordenes/${ot}/controlar`, { jefe_legajo: 'ADMIN' }, { token });
        // Finalizada: el importe que llegue se ignora
        expect((await put(`/api/ordenes/${ot}`, { monto_mano_obra: 999, monto_repuestos: 999, kilometraje: '123' }, { token })).status).toBe(200);
        const d = (await get(`/api/ordenes/${ot}`, { token })).data;
        expect(d.monto_mano_obra).toBe(250);
        expect(d.monto_repuestos).toBe(antes.monto_repuestos);
        expect(d.kilometraje).toBe('123');            // lo demás sí se edita
    });

    test('una OT anulada sale del tablero', async () => {
        const hoy = new Date(Date.now() - 3 * 3600e3 + 3600e3).toISOString().slice(0, 16);
        const t = (await post('/api/turnos', { fecha_hora: hoy, cliente: `TABLERO ${s}`, patente: `TC${s}`, unidad: 'Tector', motivo: 'x', horas_estimadas: 1 }, { token })).data;
        const ot = `6${s}02`;
        expect((await post(`/api/turnos/${t.id}/generar-ot`, { ot, kilometraje: '10', asesor_legajo: 'ADMIN' }, { token })).status).toBe(200);
        let b = (await get('/api/tablero', { token })).data;
        expect(b.tarjetas.find(c => c.ot === ot).etapa).toBe('en_espera');
        expect((await post(`/api/ordenes/${ot}/anular`, { motivo: 'Cargada por error' }, { token })).status).toBe(200);
        b = (await get('/api/tablero', { token })).data;
        expect(b.tarjetas.find(c => c.ot === ot)).toBeUndefined();
    });
});

test('el correo del pedido se configura sin exponer la clave', async () => {
    const r = await put('/api/tablero/correo', { activo: false, destinatario: 'repuestos@taller.com', smtp_host: 'smtp.taller.com', smtp_usuario: 'u', smtp_clave: 'secreta-123' }, { token });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.data)).not.toContain('secreta-123');
    expect(r.data.smtp_clave_guardada).toBe(true);
    const g = (await get('/api/tablero/correo', { token })).data;
    expect(JSON.stringify(g)).not.toContain('secreta-123');
    expect((await put('/api/tablero/correo', { destinatario: 'no-es-un-mail' }, { token })).status).toBe(400);
    const pub = (await get('/api/configuracion')).data;
    expect(JSON.stringify(pub)).not.toContain('secreta-123');
});
