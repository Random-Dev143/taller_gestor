'use strict';
// ─── TABLEROS: GERENCIA GENERAL Y REPUESTOS ──────────────────────────────────────
// No guardan nada: juntan en una sola pantalla cifras que ya existen (informes financieros, panel de inicio, capacidad,
// turnos, presupuestos, NPS, retrabajos, CRM). Usan las mismas funciones que "Informes" para que nunca se contradigan.
const { all, get } = require('../../config/database');
const { getFinanciero } = require('../../services/informes/financiero');
const analitica = require('../analitica/analitica.service');
const turnosService = require('../turnos/turnos.service');
const encuestas = require('./encuestas.service');
const retrabajos = require('./retrabajos.service');
const reclamos = require('./reclamos.service');
const seg = require('./seguimientos.service');
const inactivos = require('./clientes-inactivos.service');
const repuestosService = require('../repuestos/repuestos.service');
const f = require('./fechas');

const redondear = (n, d = 1) => (n == null || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const variacion = (a, b) => (b > 0 ? redondear(100 * (a - b) / b) : null);

// Rango del mes pedido ("YYYY-MM", por defecto el actual): [inicio, fin) y el mismo mes del año anterior y el mes anterior.
function rangosDelMes(mes) {
    if (mes && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes))) throw f.falla(400, 'El mes tiene que ser AAAA-MM.');
    const m = mes || f.hoy().slice(0, 7);
    const [a, n] = m.split('-').map(Number);
    const dia = (y, mes0) => new Date(Date.UTC(y, mes0, 1)).toISOString().slice(0, 10);
    return { mes: m, inicio: dia(a, n - 1), fin: dia(a, n), antInicio: dia(a, n - 2), antFin: dia(a, n - 1), anioInicio: dia(a - 1, n - 1), anioFin: dia(a - 1, n) };
}

async function gerencia({ mes } = {}) {
    const r = rangosDelMes(mes);
    const fin = await getFinanciero(r.inicio, r.fin, r.antInicio, r.antFin);
    const anio = await getFinanciero(r.anioInicio, r.anioFin, r.anioInicio, r.anioFin);
    const a = fin.resumen || {}, ant = fin.resumen_anterior || {}, aa = anio.resumen || {};
    const ultimoDia = f.sumarDias(r.fin, -1);
    const panel = await analitica.panel({ puedeFinanzas: false });

    // Ocupación de la semana que viene (horas comprometidas / horas disponibles).
    const hoy = f.hoy();
    const cap = await turnosService.capacidad({ desde: hoy, hasta: f.sumarDias(hoy, 6) });
    const disp = cap.dias.reduce((s, d) => s + (d.abierto ? d.horas_disponibles : 0), 0);
    const comp = cap.dias.reduce((s, d) => s + (d.abierto ? d.horas_comprometidas : 0), 0);

    const t = await get(`SELECT COUNT(*) AS total, SUM(CASE WHEN estado = 'no_asistio' THEN 1 ELSE 0 END) AS no_asistio, SUM(CASE WHEN estado = 'ot_creada' THEN 1 ELSE 0 END) AS con_ot,
                                SUM(CASE WHEN estado = 'cancelado' THEN 1 ELSE 0 END) AS cancelados
                         FROM turnos WHERE date(fecha_hora, 'localtime') >= ? AND date(fecha_hora, 'localtime') <= ?`, [r.inicio, ultimoDia]);
    const turnosVigentes = (t.total || 0) - (t.cancelados || 0);

    const p = await get(`SELECT COUNT(*) AS subidos, COALESCE(SUM(monto), 0) AS monto,
                                SUM(CASE WHEN estado_presupuesto IN ('aprobado','aprobado_parcial') THEN 1 ELSE 0 END) AS aprobados,
                                COALESCE(SUM(CASE WHEN estado_presupuesto IN ('aprobado','aprobado_parcial') THEN monto END), 0) AS monto_aprobado
                         FROM ot_documentos WHERE tipo = 'presupuesto' AND borrado_en IS NULL AND date(subido_en, 'localtime') >= ? AND date(subido_en, 'localtime') <= ?`, [r.inicio, ultimoDia]);
    const pend = await get(`SELECT COUNT(*) AS n, COALESCE(SUM(monto), 0) AS monto FROM ot_documentos WHERE tipo = 'presupuesto' AND borrado_en IS NULL AND estado_presupuesto = 'pendiente'`);

    const nps = await encuestas.resumen({ desde: r.inicio, hasta: ultimoDia });
    const re = await retrabajos.estadisticas({ desde: r.inicio, hasta: ultimoDia });
    const perdidos = await inactivos.listar({ negocio: 'taller', limite: 1 });
    const llamadas = await seg.resumen();
    const rec = await reclamos.resumen();

    return {
        mes: r.mes, desde: r.inicio, hasta: ultimoDia,
        facturacion: {
            actual: a.total_facturado || 0, mes_anterior: ant.total_facturado || 0, mismo_mes_anio_anterior: aa.total_facturado || 0,
            var_mes_pct: variacion(a.total_facturado, ant.total_facturado), var_anio_pct: variacion(a.total_facturado, aa.total_facturado)
        },
        mix: { mano_obra: a.total_mano_obra || 0, repuestos: a.total_repuestos || 0, garantia: a.monto_garantia || 0, descuentos: a.total_descuentos || 0 },
        ordenes: {
            cerradas: a.total_ot || 0, cerradas_mes_anterior: ant.total_ot || 0, ticket_promedio: a.facturacion_promedio || 0,
            sin_montos: a.cantidad_finalizadas_sin_montos || 0, mismo_dia_pct: a.eficiencia_pct ?? null
        },
        taller: { en_taller: panel.taller.en_taller, estancadas: panel.taller.estancadas, listas_para_controlar: panel.taller.listas_para_controlar, esperas_vencidas: panel.taller.esperas_vencidas },
        ocupacion: { horas_disponibles: redondear(disp), horas_comprometidas: redondear(comp), pct: disp > 0 ? redondear(100 * comp / disp) : null },
        servicios_en_plazo: fin.servicios_en_plazo,
        retrabajos: { total: re.retrabajos, pct: re.pct },
        nps: { nps: nps.nps, objetivo: nps.objetivo, respuestas: nps.total, cobertura_pct: nps.cobertura_pct, por_pregunta: nps.por_pregunta },
        turnos: {
            total: turnosVigentes, no_asistio: t.no_asistio || 0, no_asistio_pct: turnosVigentes > 0 ? redondear(100 * (t.no_asistio || 0) / turnosVigentes) : null,
            conversion_pct: turnosVigentes > 0 ? redondear(100 * (t.con_ot || 0) / turnosVigentes) : null
        },
        presupuestos: {
            subidos: p.subidos || 0, monto: p.monto, aprobados: p.aprobados || 0, monto_aprobado: p.monto_aprobado,
            conversion_pct: p.subidos ? redondear(100 * (p.aprobados || 0) / p.subidos) : null, pendientes: pend.n, monto_pendiente: pend.monto
        },
        garantia: { monto: a.monto_garantia || 0, ots: a.total_garantia || 0, sin_facturar: a.cantidad_garantia_facturacion_pendiente || 0 },
        clientes_perdidos: { total: perdidos.total, facturado_historico: perdidos.facturado_perdido, meses: perdidos.meses },
        posventa: { llamadas_atrasadas: llamadas.vencidos, llamadas_hoy: llamadas.hoy, reclamos_abiertos: rec.abiertos, acciones_vencidas: rec.acciones_vencidas }
    };
}

async function repuestos({ mes } = {}) {
    const r = rangosDelMes(mes);
    const fin = await getFinanciero(r.inicio, r.fin, r.antInicio, r.antFin);
    const a = fin.resumen || {}, ant = fin.resumen_anterior || {};
    const total = (a.total_repuestos || 0) + (a.total_mano_obra || 0);
    const ultimoDia = f.sumarDias(r.fin, -1);

    // Repuestos facturados por mes (últimos 6, terminando en el mes elegido).
    const desde6 = new Date(Date.UTC(+r.mes.slice(0, 4), +r.mes.slice(5) - 6, 1)).toISOString().slice(0, 10);
    const serie = await all(`SELECT strftime('%Y-%m', fecha_cierre, 'localtime') AS mes, ROUND(SUM(monto_repuestos + monto_repuestos_garantia), 2) AS repuestos, COUNT(*) AS ots
                             FROM ordenes WHERE COALESCE(anulada,0) = 0 AND estado_actual = 'Finalizada' AND fecha_cierre IS NOT NULL AND fecha_cierre >= ? AND fecha_cierre < ? GROUP BY mes ORDER BY mes`, [desde6, r.fin]);

    const piezas = await all(`SELECT COALESCE(c.np, k.np_referencia, '') AS np, COALESCE(c.descripcion, k.descripcion_cargo) AS descripcion, ROUND(SUM(k.cantidad_entregada), 2) AS cantidad, ROUND(SUM(k.venta_total), 2) AS venta, COUNT(DISTINCT k.ot) AS ots
                              FROM ot_cargos k LEFT JOIN catalogo_repuestos c ON c.id = k.catalogo_id
                              WHERE k.ot NOT IN (SELECT ot FROM ordenes WHERE COALESCE(anulada,0) = 1) AND k.estado IN ('entregado','parcial') AND k.tipo_cargo != 'Servicio_Tercero' AND date(k.fecha_cargo, 'localtime') >= ? AND date(k.fecha_cargo, 'localtime') <= ?
                              GROUP BY COALESCE(k.catalogo_id, k.descripcion_cargo) ORDER BY cantidad DESC LIMIT 10`, [r.inicio, ultimoDia]);

    const ped = await get(`SELECT SUM(CASE WHEN estado IN ('solicitado','parcial') THEN 1 ELSE 0 END) AS sin_confirmar,
                                  MAX(CASE WHEN estado IN ('solicitado','parcial') THEN (julianday('now') - julianday(fecha_cargo)) * 24 END) AS horas_mas_vieja,
                                  SUM(CASE WHEN estado = 'rechazado' AND date(cerrado_en, 'localtime') >= ? AND date(cerrado_en, 'localtime') <= ? THEN 1 ELSE 0 END) AS rechazados,
                                  AVG(CASE WHEN estado IN ('entregado','parcial') AND confirmado_en IS NOT NULL AND date(confirmado_en, 'localtime') >= ? AND date(confirmado_en, 'localtime') <= ?
                                           THEN (julianday(confirmado_en) - julianday(fecha_cargo)) * 24 END) AS horas_entrega_promedio
                           FROM ot_cargos WHERE ot NOT IN (SELECT ot FROM ordenes WHERE COALESCE(anulada,0) = 1) AND tipo_cargo != 'Servicio_Tercero'`, [r.inicio, ultimoDia, r.inicio, ultimoDia]);

    const hoy = f.hoy();
    const esperando = await all(`SELECT e.ot, e.fecha_estimada, e.nota, o.patente, c.nombre AS cliente, u.unidad,
                                        CASE WHEN e.fecha_estimada IS NOT NULL AND e.fecha_estimada < ? THEN CAST(julianday(?) - julianday(e.fecha_estimada) AS INTEGER) ELSE 0 END AS dias_demora,
                                        CAST(julianday('now') - julianday(e.desde) AS INTEGER) AS dias_esperando
                                 FROM ot_esperas e JOIN ordenes o ON o.ot = e.ot JOIN unidades u ON u.patente = o.patente JOIN clientes c ON c.id = u.cliente_id
                                 WHERE COALESCE(o.anulada,0) = 0 AND e.hasta IS NULL AND e.tipo = 'repuestos' ORDER BY (e.fecha_estimada IS NULL), e.fecha_estimada LIMIT 30`, [hoy, hoy]);

    let stockBajo = 0;
    try { stockBajo = (await repuestosService.stockBajo()).length; } catch (_) { /* control de stock apagado */ }
    const perdidos = await inactivos.listar({ negocio: 'repuestos', limite: 1 });

    return {
        mes: r.mes,
        facturado: { actual: a.total_repuestos || 0, mes_anterior: ant.total_repuestos || 0, var_mes_pct: variacion(a.total_repuestos, ant.total_repuestos), porcentaje_del_total: total > 0 ? redondear(100 * (a.total_repuestos || 0) / total) : null },
        serie, piezas_mas_usadas: piezas,
        pedidos: { sin_confirmar: ped.sin_confirmar || 0, horas_mas_vieja: ped.horas_mas_vieja == null ? null : redondear(ped.horas_mas_vieja), rechazados: ped.rechazados || 0, horas_entrega_promedio: ped.horas_entrega_promedio == null ? null : redondear(ped.horas_entrega_promedio) },
        ot_esperando_repuestos: esperando, stock_bajo: stockBajo,
        clientes_perdidos: { total: perdidos.total, facturado_historico: perdidos.facturado_perdido, meses: perdidos.meses }
    };
}

module.exports = { gerencia, repuestos, rangosDelMes };
