'use strict';
// Al elegir una unidad ya registrada (al crear un turno) tienen que venir chasis y contacto completos.
const { get, post, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
let token;
beforeAll(async () => { token = await loginAdmin(); });

test('la lista de vehículos del cliente trae chasis y contacto; el del cliente sirve de respaldo', async () => {
    const cliente = `CLIENTE DATOS ${s}`;
    const alta = await post('/api/unidades', { patente: `DC${s}`, cliente, unidad: 'Mercedes Benz MEDIANOS, ATEGO 1720', telefono: '+54 9 351 5921725', correo: 'emanuel@test.com',
        contacto_nombre: 'Emanuel', contacto_apellido: 'Curi', chasis: `9BM${s}CHASIS` }, { token });
    expect(alta.status).toBeLessThan(300);
    const sin = await post('/api/unidades', { patente: `DD${s}`, cliente, unidad: 'Iveco DAILY 70C16' }, { token }); // sin contacto propio
    expect(sin.status).toBeLessThan(300);

    const cli = (await get(`/api/unidades/clientes/buscar?q=${encodeURIComponent(cliente)}`, { token })).data.find((c) => c.nombre === cliente);
    const lista = (await get(`/api/unidades/cliente/${cli.id}`, { token })).data;
    const u = lista.find((x) => x.patente === `DC${s}`);
    expect(u).toMatchObject({ chasis: `9BM${s}CHASIS`, telefono: '+54 9 351 5921725', correo: 'emanuel@test.com', contacto_nombre: 'Emanuel', contacto_apellido: 'Curi' });
    const otra = lista.find((x) => x.patente === `DD${s}`);
    expect(otra).toHaveProperty('cliente_telefono');
    expect(otra.chasis).toBe('');

    const porPatente = (await get(`/api/unidades/DC${s}`, { token })).data;
    expect(porPatente.chasis).toBe(`9BM${s}CHASIS`);
    expect(porPatente).toHaveProperty('cliente_correo');
});
