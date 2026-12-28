'use strict';
// Agenda de llamadas: los turnos sin confirmar entran 2 días hábiles antes (48 h) como llamadas de tipo «turno»,
// con sus propios resultados (confirmó / reprogramar / canceló), separadas de las encuestas, y alimentan el punto rojo.
const { get, post, loginAdmin } = require('./helpers/api');

const s = 'TC' + Date.now().toString().slice(-5);
let token;
const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(12, 0, 0, 0); return d.toISOString(); };
const mkTurno = (patente, dias, extra = {}) => post('/api/turnos', {
    fecha_hora: enDias(dias), cliente: `Cliente ${s}`, patente, unidad: 'Daily 70C16', contacto_nombre: 'Ana', telefono: '+5491100000000', motivo: 'Service', horas_estimadas: 2, ...extra
}, { token });
const llamadas = async () => (await get('/api/crm/seguimientos?tipo=turno&estado=pendiente&forzar=1', { token })).data;
const deTurno = (lista, id) => lista.find(x => x.turno_id === id);

beforeAll(async () => { token = await loginAdmin(); });

test('un turno sin confirmar dentro de las 48 h hábiles aparece como llamada de confirmación; uno lejano no', async () => {
    const cerca = await mkTurno(`${s}A`, 2), lejos = await mkTurno(`${s}B`, 20);
    expect(cerca.data.estado).toBe('sin_confirmar');
    const lista = await llamadas();
    const it = deTurno(lista, cerca.data.id);
    expect(it).toBeTruthy();
    expect(it.tipo).toBe('turno');
    expect(it.datos.llamar_antes_del).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(it.datos.motivo).toBe('Service');
    expect(deTurno(lista, lejos.data.id)).toBeFalsy();
    // el punto rojo cuenta los que hay que confirmar
    const r = await get('/api/turnos/resumen', { token });
    expect(r.data.a_confirmar).toBeGreaterThanOrEqual(1);
    // y el panel de Inicio también
    const panel = await get('/api/analitica/panel', { token });
    if (panel.status === 200) expect(panel.data.pendientes.turnos_por_confirmar).toBeGreaterThanOrEqual(1);
});

test('«confirmó» confirma el turno, queda en su legajo y cierra la llamada', async () => {
    const t = (await mkTurno(`${s}C`, 2)).data;
    const it = deTurno(await llamadas(), t.id);
    const r = await post(`/api/crm/seguimientos/${it.id}/contacto`, { resultado: 'confirmo', nota: 'Viene a las 8' }, { token });
    expect(r.status).toBe(200);
    expect((await get(`/api/turnos/${t.id}`, { token })).data.estado).toBe('confirmado');
    expect(deTurno(await llamadas(), t.id)).toBeFalsy();
});

test('«canceló» cancela el turno; «pide reprogramar» lo marca para reprogramar', async () => {
    const a = (await mkTurno(`${s}D`, 2)).data, b = (await mkTurno(`${s}E`, 2)).data;
    const lista = await llamadas();
    expect((await post(`/api/crm/seguimientos/${deTurno(lista, a.id).id}/contacto`, { resultado: 'cancelo', nota: 'Ya no lo trae' }, { token })).status).toBe(200);
    expect((await post(`/api/crm/seguimientos/${deTurno(lista, b.id).id}/contacto`, { resultado: 'reprogramar' }, { token })).status).toBe(200);
    expect((await get(`/api/turnos/${a.id}`, { token })).data.estado).toBe('cancelado');
    expect((await get(`/api/turnos/${b.id}`, { token })).data.estado).toBe('reprogramar');
});

test('si no atiende, vuelve a la lista otro día; los resultados del turno no valen para otros tipos de llamada', async () => {
    const t = (await mkTurno(`${s}F`, 2)).data;
    const it = deTurno(await llamadas(), t.id);
    const r = await post(`/api/crm/seguimientos/${it.id}/contacto`, { resultado: 'no_atiende' }, { token });
    expect(r.status).toBe(200);
    expect(r.data.estado).toBe('pendiente');
    expect(r.data.fecha_objetivo > new Date().toISOString().slice(0, 10) || r.data.fecha_objetivo >= it.fecha_objetivo).toBe(true);
    expect((await get(`/api/turnos/${t.id}`, { token })).data.estado).toBe('sin_confirmar');
    // un seguimiento que no es de turno rechaza «confirmó»
    const otros = (await get('/api/crm/seguimientos?estado=pendiente', { token })).data.filter(x => x.tipo !== 'turno');
    if (otros.length) expect((await post(`/api/crm/seguimientos/${otros[0].id}/contacto`, { resultado: 'confirmo' }, { token })).status).toBe(400);
});

test('si el turno se confirma por otro lado, la llamada se cierra sola', async () => {
    const t = (await mkTurno(`${s}G`, 2)).data;
    expect(deTurno(await llamadas(), t.id)).toBeTruthy();
    expect((await post(`/api/turnos/${t.id}/estado`, { estado: 'confirmado', via: 'whatsapp' }, { token })).status).toBe(200);
    expect(deTurno(await llamadas(), t.id)).toBeFalsy();
    const cerrada = (await get('/api/crm/seguimientos?tipo=turno&estado=cerrado', { token })).data.find(x => x.turno_id === t.id);
    expect(cerrada).toMatchObject({ resultado: 'Turno confirmado', cerrado_por: 'sistema' });
});
