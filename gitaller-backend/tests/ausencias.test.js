'use strict';
// Ausencias programadas (vacaciones, licencias): descuentan capacidad del mecánico, se listan y se pueden cancelar.
const { get, post, del, loginAdmin } = require('./helpers/api');

const sufijo = Date.now().toString().slice(-6);
const M1 = `AV1${sufijo}`, M2 = `AV2${sufijo}`, ASESOR = `AVA${sufijo}`;
let token;

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const lunesDesde = (n) => { const d = new Date(); d.setDate(d.getDate() + n); while (d.getDay() !== 1) d.setDate(d.getDate() + 1); return d; };
const sumar = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const LUNES = lunesDesde(70);
const DESDE = iso(LUNES), HASTA = iso(sumar(LUNES, 11));            // lunes → viernes de la semana siguiente (cruza un fin de semana)
const cap = async (dia) => (await get(`/api/turnos/capacidad?desde=${dia}&hasta=${dia}`, { token })).data.dias[0].por_persona;
const horas = (lista, legajo) => lista.find((p) => p.legajo === legajo);

beforeAll(async () => {
    token = await loginAdmin();
    await post('/api/legajos', { legajo: M1, nombre: 'Mecánico Vacaciones', rol: 'mecanico' }, { token });
    await post('/api/legajos', { legajo: M2, nombre: 'Mecánico Presente', rol: 'mecanico' }, { token });
    await post('/api/legajos', { legajo: ASESOR, nombre: 'Asesor', rol: 'asesor' }, { token });
});

describe('ausencias programadas', () => {
    test('valida: solo mecánicos y jefes, fechas, motivo y período con días de trabajo', async () => {
        expect((await post(`/api/legajos/${ASESOR}/ausencias`, { desde: DESDE, hasta: HASTA, motivo: 'Vacaciones' }, { token })).status).toBe(400);
        expect((await post(`/api/legajos/NOEXISTE/ausencias`, { desde: DESDE, hasta: HASTA, motivo: 'Vacaciones' }, { token })).status).toBe(404);
        expect((await post(`/api/legajos/${M1}/ausencias`, { desde: HASTA, hasta: DESDE, motivo: 'Vacaciones' }, { token })).status).toBe(400);
        expect((await post(`/api/legajos/${M1}/ausencias`, { desde: DESDE, hasta: HASTA, motivo: 'Cualquiera' }, { token })).status).toBe(400);
        expect((await post(`/api/legajos/${M1}/ausencias`, { desde: DESDE, hasta: 'x', motivo: 'Vacaciones' }, { token })).status).toBe(400);
    });

    test('cargar vacaciones: saltea fines de semana, deja al mecánico sin horas y no toca a los demás', async () => {
        const antes = horas(await cap(DESDE), M1);
        const libre = horas(await cap(DESDE), M2);
        const r = await post(`/api/legajos/${M1}/ausencias`, { desde: DESDE, hasta: HASTA, motivo: 'Vacaciones' }, { token });
        expect(r.status).toBe(200);
        expect(r.data.dias_cargados).toBeGreaterThanOrEqual(1);
        expect(r.data.dias_cargados).toBeLessThanOrEqual(11);       // 10 días hábiles + el sábado si se trabaja; nunca el domingo
        const exc = (await get(`/api/legajos/${M1}/excepciones`, { token })).data;
        expect(exc.some((e) => new Date(`${e.fecha}T12:00:00`).getDay() === 0)).toBe(false);
        expect(exc.every((e) => e.horas_descontadas === 10 && e.motivo === 'Vacaciones')).toBe(true);
        expect(libre.capacidad).toBeGreaterThan(0);                   // el lunes elegido es un día de trabajo
        {
            expect(antes.capacidad).toBeGreaterThan(0);
            expect(horas(await cap(DESDE), M1).capacidad).toBe(0);
            expect(horas(await cap(DESDE), M2).capacidad).toBe(libre.capacidad);
        }
        // La semana del taller muestra quién está ausente y por qué
        {
            const dia = (await get(`/api/turnos/capacidad?desde=${DESDE}&hasta=${DESDE}`, { token })).data.dias[0];
            expect(dia.por_persona.find(p => p.legajo === M1).ausencia).toBe('Vacaciones');
            expect(dia.por_persona.find(p => p.legajo === M2).ausencia).toBeNull();
            expect(dia.ausentes.some(a => a.legajo === M1 && a.motivo === 'Vacaciones')).toBe(true);
        }
        // Volver a cargar el mismo período no duplica nada
        const otra = await post(`/api/legajos/${M1}/ausencias`, { desde: DESDE, hasta: HASTA, motivo: 'Vacaciones' }, { token });
        expect(otra.data.dias_cargados).toBe(0);
        expect(otra.data.dias_que_ya_tenian_excepcion).toBe(r.data.dias_cargados);
    });

    test('se lista como un solo período (aunque cruce un fin de semana) y marca si está vigente', async () => {
        const l = await get(`/api/legajos/ausencias?legajo=${M1}`, { token });
        expect(l.status).toBe(200);
        expect(l.data).toHaveLength(1);
        expect(l.data[0]).toMatchObject({ legajo: M1, motivo: 'Vacaciones', vigente: false });
        expect(l.data[0].dias).toBeGreaterThanOrEqual(1);
        expect(l.data[0].desde >= DESDE && l.data[0].hasta <= HASTA).toBe(true);
    });

    test('cancelar devuelve la capacidad', async () => {
        const antesLibre = horas(await cap(DESDE), M2).capacidad;
        expect((await del(`/api/legajos/${M1}/ausencias?desde=${DESDE}&hasta=${HASTA}`, { token })).status).toBe(200);
        expect((await get(`/api/legajos/ausencias?legajo=${M1}`, { token })).data).toHaveLength(0);
        expect(antesLibre).toBeGreaterThan(0);
        expect(horas(await cap(DESDE), M1).capacidad).toBe(antesLibre);
    });
});
