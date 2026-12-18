'use strict';
// ─── CLIENTES QUE DEJARON DE VENIR ───────────────────────────────────────────────
// Un cliente "inactivo" es el que venía seguido y dejó de venir:
//   · su última visita fue hace más de N meses (por defecto 12), y
//   · en los 12 meses anteriores a esa última visita vino al menos M veces (por defecto 3).
// Se mide por unidad de negocio:
//   · taller    → cada OT es una visita.
//   · repuestos → cada OT con repuestos facturados es una compra (cuando exista venta de mostrador se suma acá).
// Los que ya tienen un turno o una OT abierta no cuentan: están volviendo.
const { run, all, get } = require('../../config/database');
const configModulos = require('../../services/config-modulos');
const seg = require('./seguimientos.service');
const f = require('./fechas');

const NEGOCIOS = ['taller', 'repuestos'];
const CONDICION = { taller: '1 = 1', repuestos: '(COALESCE(o.monto_repuestos,0) + COALESCE(o.monto_repuestos_garantia,0)) > 0' };
const RECIENTE_MESES = 3;      // para el calendario solo entran los que cruzaron el umbral hace poco; el resto queda en la lista
const MAX_NUEVOS = 50;         // tope de llamadas nuevas por corrida
let ultimaGeneracion = 0;

async function umbrales() {
    const c = await get(`SELECT crm_inactivo_meses AS meses, crm_inactivo_visitas AS visitas FROM configuracion WHERE id = 1`).catch(() => null);
    const ent = (v, d) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);
    return { meses: ent(c && c.meses, 12), visitas: ent(c && c.visitas, 3) };
}

async function listar({ negocio = 'taller', q = '', limite = 300 } = {}) {
    if (!NEGOCIOS.includes(negocio)) throw f.falla(400, 'Unidad de negocio inválida (taller o repuestos).');
    const { meses, visitas } = await umbrales();
    const hoy = f.hoy(), corte = f.sumarMeses(hoy, -meses);
    const filas = await all(
        `SELECT u.cliente_id, date(o.fecha_apertura, 'localtime') AS dia, COALESCE(o.monto_mano_obra,0) + COALESCE(o.monto_repuestos,0) + COALESCE(o.monto_mano_obra_garantia,0) + COALESCE(o.monto_repuestos_garantia,0) AS monto
         FROM ordenes o JOIN unidades u ON u.patente = o.patente
         WHERE o.ot != '0000' AND COALESCE(o.anulada,0) = 0 AND u.patente != 'INT000' AND ${CONDICION[negocio]}
           AND u.cliente_id IN (SELECT u2.cliente_id FROM unidades u2 JOIN ordenes oo ON oo.patente = u2.patente WHERE ${CONDICION[negocio].replace(/\bo\./g, 'oo.')} AND oo.ot != '0000' AND COALESCE(oo.anulada,0) = 0
                                  GROUP BY u2.cliente_id HAVING date(MAX(oo.fecha_apertura), 'localtime') < ?)`, [corte]);
    const porCliente = new Map();
    for (const r of filas) {
        if (!porCliente.has(r.cliente_id)) porCliente.set(r.cliente_id, []);
        porCliente.get(r.cliente_id).push(r);
    }
    // Los que están volviendo (turno u OT abierta) se descartan.
    const volviendo = new Set((await all(`SELECT DISTINCT u.cliente_id FROM unidades u JOIN turnos t ON t.patente = u.patente WHERE t.estado IN ('sin_confirmar','confirmado','reprogramar') AND date(t.fecha_hora) >= ?`, [hoy])).map(r => r.cliente_id));
    for (const r of await all(`SELECT DISTINCT u.cliente_id FROM unidades u JOIN ordenes o ON o.patente = u.patente WHERE o.estado_actual != 'Finalizada' AND COALESCE(o.anulada,0) = 0`)) volviendo.add(r.cliente_id);

    const salida = [];
    for (const [id, vs] of porCliente) {
        if (volviendo.has(id)) continue;
        const ultima = vs.reduce((m, v) => (v.dia > m ? v.dia : m), '');
        if (!ultima || ultima >= corte) continue;
        const desde = f.sumarMeses(ultima, -12);
        const previas = vs.filter(v => v.dia > desde && v.dia <= ultima).length;
        if (previas < visitas) continue;
        const facturado = vs.reduce((a, v) => a + v.monto, 0);
        salida.push({ cliente_id: id, ultima_visita: ultima, meses_sin_venir: Math.floor(f.diasEntre(ultima, hoy) / 30.44), visitas_previas: previas, visitas_total: vs.length, facturado: Math.round(facturado), ticket_promedio: Math.round(facturado / vs.length) });
    }
    if (!salida.length) return { negocio, meses, visitas, total: 0, facturado_perdido: 0, clientes: [] };

    const ids = salida.map(s => s.cliente_id);
    const datos = await all(
        `SELECT c.id, c.nombre, c.telefono, (SELECT COUNT(*) FROM unidades u WHERE u.cliente_id = c.id) AS unidades,
                (SELECT u.telefono FROM unidades u WHERE u.cliente_id = c.id AND u.telefono != '' ORDER BY u.id DESC LIMIT 1) AS tel_unidad
         FROM clientes c WHERE c.id IN (${ids.map(() => '?').join(',')})`, ids);
    const porId = new Map(datos.map(d => [d.id, d]));
    const abiertos = new Map((await all(`SELECT id, cliente_id, estado FROM seguimientos WHERE tipo = 'inactivo' AND estado IN ('pendiente','agendado')`)).map(s => [s.cliente_id, s]));
    const needle = String(q || '').trim().toLowerCase();
    let lista = salida.map(s => {
        const d = porId.get(s.cliente_id) || {};
        return { ...s, cliente: d.nombre || '', telefono: d.tel_unidad || d.telefono || '', unidades: d.unidades || 0, seguimiento_id: (abiertos.get(s.cliente_id) || {}).id || null };
    });
    if (needle) lista = lista.filter(c => c.cliente.toLowerCase().includes(needle));
    lista.sort((a, b) => b.facturado - a.facturado);
    return { negocio, meses, visitas, total: lista.length, facturado_perdido: lista.reduce((a, c) => a + c.facturado, 0), clientes: lista.slice(0, limite) };
}

// Crea (o devuelve) la llamada de recupero de un cliente inactivo.
async function crearSeguimiento(clienteId) {
    const l = await listar({ negocio: 'taller', limite: 100000 });
    let c = l.clientes.find(x => x.cliente_id === clienteId);
    if (!c) c = (await listar({ negocio: 'repuestos', limite: 100000 })).clientes.find(x => x.cliente_id === clienteId);
    if (!c) throw f.falla(404, 'El cliente no figura entre los inactivos.');
    const clave = `inactivo:${clienteId}:${c.ultima_visita}`;
    await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, fecha_objetivo, datos) VALUES ('inactivo', ?, ?, ?, ?)`,
        [clave, clienteId, f.hoy(), JSON.stringify({ ultima_visita: c.ultima_visita, meses_sin_venir: c.meses_sin_venir, visitas_previas: c.visitas_previas, facturado: c.facturado })]);
    const s = await get(`SELECT id FROM seguimientos WHERE clave = ?`, [clave]);
    return seg.obtener(s.id);
}

// Enganche del motor de seguimientos: cierra los que volvieron y agenda a los que acaban de cruzar el umbral.
async function generar(cfg, hoy) {
    await run(`UPDATE seguimientos SET estado = 'cerrado', resultado = 'Volvió a venir', cerrado_en = CURRENT_TIMESTAMP, cerrado_por = 'sistema'
               WHERE tipo = 'inactivo' AND estado IN ('pendiente','agendado')
                 AND EXISTS (SELECT 1 FROM ordenes o JOIN unidades u ON u.patente = o.patente WHERE u.cliente_id = seguimientos.cliente_id AND date(o.fecha_apertura, 'localtime') > substr(seguimientos.clave, -10))`);
    if (Date.now() - ultimaGeneracion < 3600000) return;     // es una consulta pesada: una vez por hora alcanza
    ultimaGeneracion = Date.now();
    const { meses } = await umbrales();
    const recientes = f.sumarMeses(hoy, -(meses + RECIENTE_MESES));
    const l = await listar({ negocio: 'taller', limite: 100000 });
    let n = 0;
    for (const c of l.clientes) {
        if (c.ultima_visita < recientes || n >= MAX_NUEVOS) continue;
        const r = await run(`INSERT OR IGNORE INTO seguimientos (tipo, clave, cliente_id, fecha_objetivo, datos) VALUES ('inactivo', ?, ?, ?, ?)`,
            [`inactivo:${c.cliente_id}:${c.ultima_visita}`, c.cliente_id, hoy, JSON.stringify({ ultima_visita: c.ultima_visita, meses_sin_venir: c.meses_sin_venir, visitas_previas: c.visitas_previas, facturado: c.facturado })]);
        if (r.changes) n++;
    }
}
seg.registrarGenerador(generar);

module.exports = { listar, crearSeguimiento, umbrales, generar };
