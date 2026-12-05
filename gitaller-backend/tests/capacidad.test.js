'use strict';
const { get, post, put, loginAdmin } = require('./helpers/api');

const sufijo = Date.now().toString().slice(-6);
const M1 = `CM1${sufijo}`, M2 = `CM2${sufijo}`, JEFE = `CJ${sufijo}`, ASESOR = `CA${sufijo}`;
let token;

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Primer martes a jueves a partir de hoy + N días (día hábil lejano, sin sábados ni domingos)
const diaHabil = (desdeHoy) => { const d = new Date(); d.setDate(d.getDate() + desdeHoy); while (![2, 3, 4].includes(d.getDay())) d.setDate(d.getDate() + 1); return iso(d); };
const aTurno = (fecha, h = 10) => new Date(`${fecha}T${pad(h)}:00:00`).toISOString();
const DIA = diaHabil(30), DIA2 = diaHabil(45), DIA3 = diaHabil(60);

const turno = (fecha, extra = {}) => ({
    fecha_hora: aTurno(fecha), cliente: `Cliente C${sufijo}`, patente: `CP${sufijo}`, unidad: 'Iveco PESADOS, CURSOR 450E33', horas_estimadas: 2, ...extra
});
const cap = async (desde, hasta = desde) => (await get(`/api/turnos/capacidad?desde=${desde}&hasta=${hasta}`, { token })).data;
const persona = (d, legajo) => d.dias[0].por_persona.find(p => p.legajo === legajo);

beforeAll(async () => {
    token = await loginAdmin();
    await post('/api/legajos', { legajo: M1, nombre: 'Mecánico Uno', rol: 'mecanico' }, { token });
    await post('/api/legajos', { legajo: M2, nombre: 'Mecánico Dos', rol: 'mecanico' }, { token });
    await post('/api/legajos', { legajo: ASESOR, nombre: 'Un Asesor', rol: 'asesor' }, { token });
});

describe('capacidad: personas × horas productivas', () => {
    test('cada mecánico aporta sus horas productivas; el asesor no cuenta', async () => {
        const d = await cap(DIA);
        const m1 = persona(d, M1);
        expect(m1).toBeDefined();
        expect(m1.capacidad).toBeGreaterThan(0);
        expect(m1.capacidad).toBeLessThanOrEqual(d.horas_productivas);
        expect(persona(d, ASESOR)).toBeUndefined();
        // La capacidad del día es la suma de la de cada persona
        expect(d.dias[0].horas_disponibles).toBeCloseTo(d.dias[0].por_persona.reduce((s, p) => s + p.capacidad, 0), 1);
    });

    test('el jefe de taller también suma capacidad', async () => {
        const antes = await cap(DIA);
        await post('/api/legajos', { legajo: JEFE, nombre: 'Jefe de Taller', rol: 'jefe' }, { token });
        const despues = await cap(DIA);
        const j = persona(despues, JEFE);
        expect(j).toBeDefined();
        expect(j.capacidad).toBe(persona(despues, M1).capacidad);
        expect(despues.dias[0].horas_disponibles).toBeCloseTo(antes.dias[0].horas_disponibles + j.capacidad, 1);
        expect(despues.mecanicos).toBe(antes.mecanicos + 1);
    });

    test('dos turnos asignados a un mecánico le restan sus horas del día', async () => {
        const antes = persona(await cap(DIA), M1);
        const h = antes.capacidad / 2;
        const a = await post('/api/turnos', turno(DIA, { mecanico_legajo: M1, horas_estimadas: h, patente: `C1${sufijo}` }), { token });
        const b = await post('/api/turnos', turno(DIA, { mecanico_legajo: M1, horas_estimadas: h, patente: `C2${sufijo}` }), { token });
        expect(a.status).toBe(200); expect(b.status).toBe(200);
        const despues = await cap(DIA);
        const m1 = persona(despues, M1);
        expect(m1.turnos).toBeCloseTo(antes.capacidad, 1);
        expect(m1.libres).toBeCloseTo(0, 1);
        // El día entero refleja esas horas como ocupadas
        expect(despues.dias[0].horas_turnos).toBeGreaterThanOrEqual(antes.capacidad - 0.1);
        // Otro mecánico no pierde horas
        expect(persona(despues, M2).libres).toBe(persona(despues, M2).capacidad);
    });

    test('lo que se asigna a otro día no afecta a éste', async () => {
        const d = await cap(DIA2);
        expect(persona(d, M1).turnos).toBe(0);
    });

    test('un turno sin mecánico consume lugar de quien más tenga', async () => {
        const antes = (await cap(DIA2)).dias[0];
        await post('/api/turnos', turno(DIA2, { horas_estimadas: 3, patente: `C3${sufijo}` }), { token });
        const despues = (await cap(DIA2)).dias[0];
        expect(despues.horas_turnos).toBeCloseTo(antes.horas_turnos + 3, 1);
        expect(despues.horas_libres).toBeCloseTo(antes.horas_libres - 3, 1);
    });

    test('un mecánico inexistente o que no es mecánico ni jefe se rechaza', async () => {
        const r1 = await post('/api/turnos', turno(DIA3, { mecanico_legajo: 'NO-EXISTE', patente: `C4${sufijo}` }), { token });
        expect(r1.status).toBe(400);
        const r2 = await post('/api/turnos', turno(DIA3, { mecanico_legajo: ASESOR, patente: `C5${sufijo}` }), { token });
        expect(r2.status).toBe(400);
    });

    test('las horas productivas por día se configuran', async () => {
        const { data: cfg } = await get('/api/configuracion');
        const base = (await cap(DIA3)).horas_productivas;
        const guardar = (valor) => put('/api/configuracion', { ...cfg, horas_productivas_dia: valor }, { token });
        try {
            expect((await guardar(6)).status).toBe(200);
            const d = await cap(DIA3);
            expect(d.horas_productivas).toBe(6);
            expect(persona(d, M1).capacidad).toBeLessThanOrEqual(6);
        } finally { await guardar(base); }
        expect((await cap(DIA3)).horas_productivas).toBe(base);
    });
});

describe('capacidad: cruce con las OT que ya están en el taller', () => {
    const OT = `7${Date.now().toString().slice(-7)}`;

    test('una OT con tarea asignada ocupa al mecánico día tras día y tiene fecha tentativa de fin', async () => {
        // Turno de 20 h asignado a M2; al generar la OT queda la tarea asignada a él.
        const t = await post('/api/turnos', turno(iso(new Date()), { mecanico_legajo: M2, horas_estimadas: 20, motivo: 'Reparación de motor', patente: `C6${sufijo}`, fecha_hora: new Date().toISOString() }), { token });
        expect(t.status).toBe(200);
        const ot = await post(`/api/turnos/${t.data.id}/generar-ot`, { ot: OT, kilometraje: '90000', asesor_legajo: 'ADMIN' }, { token });
        expect(ot.status).toBe(200);
        expect(ot.data.tarea.creada).toBe(true);
        expect(ot.data.tarea.legajo).toBe(M2);

        const hoy = iso(new Date());
        const fin = new Date(); fin.setDate(fin.getDate() + 20);
        const data = (await get(`/api/turnos/capacidad?desde=${hoy}&hasta=${iso(fin)}`, { token })).data;

        const horasOt = data.dias.reduce((s, d) => s + (d.ots.find(o => o.ot === OT)?.horas || 0), 0);
        expect(horasOt).toBeCloseTo(20, 0);                       // las 20 h se reparten en los días que siguen
        const eta = data.ots_eta.find(e => e.ot === OT);
        expect(eta).toBeDefined();
        expect(eta.fecha_estimada >= hoy).toBe(true);
        expect(eta.horas_sin_ubicar).toBe(0);
        // Con 20 h pendientes, la OT ocupa a M2 en más de un día
        const diasConOt = data.dias.filter(d => d.ots.some(o => o.ot === OT));
        expect(diasConOt.length).toBeGreaterThanOrEqual(2);
        for (const d of diasConOt) {
            const m2 = d.por_persona.find(p => p.legajo === M2);
            expect(m2.ocupado_con.some(o => o.ot === OT)).toBe(true);
            expect(m2.ot).toBeGreaterThan(0);
        }
    });

    test('esas horas dejan de estar disponibles para turnos nuevos de ese mecánico', async () => {
        const hoy = iso(new Date());
        const hasta = new Date(); hasta.setDate(hasta.getDate() + 20);
        const data = (await get(`/api/turnos/capacidad?desde=${hoy}&hasta=${iso(hasta)}`, { token })).data;
        const dia = data.dias.find(d => d.ots.some(o => o.ot === OT) && d.fecha > hoy);
        if (!dia) return; // si hoy absorbió todo no hay día posterior que revisar
        const m2 = dia.por_persona.find(p => p.legajo === M2);
        const m1 = dia.por_persona.find(p => p.legajo === M1);
        expect(m2.libres).toBeLessThan(m2.capacidad);
        expect(m1.libres).toBeGreaterThanOrEqual(m2.libres);       // M1 tiene más lugar que M2 ese día
    });
});

describe('disponibilidad para dar un turno', () => {
    test('informa quién tiene lugar ese día y el primer día con hueco', async () => {
        const { status, data } = await get(`/api/turnos/disponibilidad?fecha=${DIA}&horas=4&mecanico=${M1}`, { token });
        expect(status).toBe(200);
        expect(data.personas.find(p => p.legajo === M1)).toBeDefined();
        expect(data.primer_dia_con_lugar).not.toBeNull();
        expect(data.primer_dia_del_mecanico).not.toBeNull();
        // M1 está completo ese día (dos turnos de media jornada): el primer día con lugar para él es otro
        expect(data.primer_dia_del_mecanico.fecha > DIA || data.personas.find(p => p.legajo === M1).libres >= 4).toBe(true);
    });

    test('al modificar un turno no se cuenta a sí mismo', async () => {
        const turnos = (await get(`/api/turnos?desde=${DIA}&hasta=${DIA}`, { token })).data;
        const propio = turnos.find(t => t.mecanico_legajo === M1);
        expect(propio).toBeDefined();
        const con = (await get(`/api/turnos/disponibilidad?fecha=${DIA}&horas=2`, { token })).data;
        const sin = (await get(`/api/turnos/disponibilidad?fecha=${DIA}&horas=2&excluirTurno=${propio.id}`, { token })).data;
        expect(sin.horas_libres).toBeGreaterThan(con.horas_libres);
        expect(sin.horas_libres - con.horas_libres).toBeCloseTo(propio.horas_estimadas, 1);
    });

    test('el listado de turnos trae el nombre del mecánico previsto', async () => {
        const turnos = (await get(`/api/turnos?desde=${DIA}&hasta=${DIA}`, { token })).data;
        const propio = turnos.find(t => t.mecanico_legajo === M1);
        expect(propio.mecanico_nombre).toBe('Mecánico Uno');
        const cambio = await put(`/api/turnos/${propio.id}`, { mecanico_legajo: M2 }, { token });
        expect(cambio.status).toBe(200);
        expect((await get(`/api/turnos/${propio.id}`, { token })).data.mecanico_nombre).toBe('Mecánico Dos');
    });
});
