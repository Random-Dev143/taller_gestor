'use strict';
// Buscador de turnos: en todas las fechas, por cliente, patente, contacto, teléfono, motivo, OT o código.
const { get, post, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-5);
const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(12, 0, 0, 0); return d.toISOString(); };
let token;
const crearTurno = async (extra) => {
    const r = await post('/api/turnos', { fecha_hora: enDias(40), cliente: `Cliente Buscable ${s}`, patente: `BU${s}A`, unidad: 'Daily', contacto_nombre: 'Marta Gómez', telefono: '3815550000', motivo: 'Cambio de aceite', horas_estimadas: 1, ...extra }, { token });
    expect(r.status).toBeLessThan(300);
    return r.data;
};
const buscar = async (q) => (await get(`/api/turnos/buscar?q=${encodeURIComponent(q)}`, { token })).data;

beforeAll(async () => { token = await loginAdmin(); });

test('encuentra turnos de cualquier fecha por cliente, patente, contacto, teléfono, motivo o código; todas las palabras cuentan', async () => {
    const a = await crearTurno({});
    const b = await crearTurno({ fecha_hora: enDias(9), patente: `BU${s}B`, cliente: `Otro Cliente ${s}`, contacto_nombre: 'Pedro Díaz', telefono: '3815551111', motivo: 'Frenos' });
    const ids = (r) => r.map(x => x.id);
    expect(ids(await buscar(`buscable ${s}`))).toContain(a.id);
    expect(ids(await buscar(`BU${s}B`))).toEqual([b.id]);                       // por patente, sin importar la fecha ni mayúsculas
    expect(ids(await buscar('pedro diaz'.replace('i', 'í')))).toContain(b.id);    // por contacto
    expect(ids(await buscar('3815551111'))).toContain(b.id);                     // por teléfono
    expect(ids(await buscar(`frenos otro`))).toContain(b.id);                    // motivo + cliente, en cualquier orden
    expect(ids(await buscar(`frenos buscable ${s}`))).not.toContain(b.id);       // todas las palabras tienen que estar
    const codigo = (await get(`/api/turnos/${a.id}`, { token })).data.codigo;
    expect(ids(await buscar(codigo))).toEqual([a.id]);                         // por código del turno
    const orden = await buscar(`${s}`);
    expect(orden[0].fecha_hora >= orden[orden.length - 1].fecha_hora).toBe(true); // más recientes primero
});

test('sin texto o con una letra no busca nada; los comodines no coinciden con todo', async () => {
    expect(await buscar('')).toEqual([]);
    expect(await buscar('a')).toEqual([]);
    expect((await buscar('%%')).length).toBe(0);
});

test('sin sesión no se puede buscar', async () => {
    const r = await fetch(`${require('./helpers/api').baseURL()}/api/turnos/buscar?q=daily`);
    expect(r.status).toBe(401);
});
