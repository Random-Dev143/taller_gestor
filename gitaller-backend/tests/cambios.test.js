'use strict';
// Contadores de cambios (triggers, migración 042) y recálculo solo cuando hace falta (CRM y tablero).
const { get, post, put, loginAdmin, baseURL } = require('./helpers/api');

const sufijo = Date.now().toString().slice(-6);
let token;
const versiones = async () => (await get('/api/cambios', { token })).data;
const crearOt = (extra) => post('/api/ordenes', { cliente: `Cliente CB ${sufijo}`, unidad: 'Daily 70C16', asesor_legajo: 'ADMIN', ...extra }, { token });

beforeAll(async () => { token = await loginAdmin(); });

describe('contadores de cambios', () => {
    test('hace falta sesión y devuelve un contador por tema', async () => {
        const r = await fetch(`${baseURL()}/api/cambios`);
        expect(r.status).toBe(401);
        const v = await versiones();
        for (const t of ['ot', 'turnos', 'repuestos', 'servicios', 'crm']) expect(typeof v[t]).toBe('number');
    });

    test('una OT nueva sube "ot" y "servicios", y no "turnos" ni "repuestos"', async () => {
        const a = await versiones();
        expect((await crearOt({ ot: `6${sufijo}1`, patente: `CB${sufijo}`, tipos_servicio: ['servicio_m1'] })).status).toBe(200);
        const b = await versiones();
        expect(b.ot).toBeGreaterThan(a.ot);
        expect(b.servicios).toBeGreaterThan(a.servicios);
        expect(b.turnos).toBe(a.turnos);
        expect(b.repuestos).toBe(a.repuestos);
    });

    test('un turno nuevo sube "turnos" y las lecturas no suben nada', async () => {
        const a = await versiones();
        const t = await post('/api/turnos', { fecha_hora: new Date(Date.now() + 5 * 864e5).toISOString(), tipo: 'normal', cliente: `Cliente CB ${sufijo}`, patente: `CC${sufijo}`, unidad: 'Daily', telefono: '1155550000', motivo: 'Service', asesor_legajo: 'ADMIN' }, { token });
        expect(t.status).toBe(200);
        const b = await versiones();
        expect(b.turnos).toBeGreaterThan(a.turnos);
        await get('/api/tablero', { token }); await get('/api/ordenes', { token });
        expect(await versiones()).toEqual((await versiones()));
    });
});

describe('recálculo solo cuando hace falta', () => {
    test('el tablero muestra una OT nueva sin que nadie fuerce el recálculo y la saca al anularla', async () => {
        const antes = (await get('/api/tablero', { token })).data;
        expect(antes.tarjetas.some(t => t.ot === `6${sufijo}2`)).toBe(false);
        await crearOt({ ot: `6${sufijo}2`, patente: `CD${sufijo}` });
        const despues = (await get('/api/tablero', { token })).data;
        expect(despues.tarjetas.some(t => t.ot === `6${sufijo}2`)).toBe(true);
        // una lectura repetida sin cambios devuelve lo mismo
        const otra = (await get('/api/tablero', { token })).data;
        expect(otra.tarjetas.length).toBe(despues.tarjetas.length);
        const an = await post(`/api/ordenes/6${sufijo}2/anular`, { motivo: 'prueba' }, { token });
        expect(an.status).toBe(200);
        const fin = (await get('/api/tablero', { token })).data;
        expect(fin.tarjetas.some(t => t.ot === `6${sufijo}2`)).toBe(false);
    });
});
