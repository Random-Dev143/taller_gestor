'use strict';
// Legajo de la unidad: todo lo que le pasó a un vehículo en el taller, en un solo lugar.
// Cronología, OT con su detalle (tareas, repuestos, documentos, turno), repuestos usados y documentos.
// Solo lee; no modifica nada. No expone costos internos de las piezas, solo lo cobrado.
const { all, get } = require('../config/database');

const ts = (s) => {
    if (!s) return 0;
    const t = String(s);
    const v = Date.parse(t.includes('T') ? t : t.replace(' ', 'T') + 'Z');
    return Number.isFinite(v) ? v : 0;
};
const num = (v) => Number(v) || 0;
const r2 = (v) => Math.round(num(v) * 100) / 100;

async function obtener(patente) {
    const u = await get(
        `SELECT u.id, u.patente, u.unidad, u.chasis, u.telefono, u.correo, u.contacto_nombre, u.contacto_apellido,
                c.id AS cliente_id, c.nombre AS cliente, c.cuit AS cliente_cuit, c.telefono AS cliente_telefono, c.correo AS cliente_correo
         FROM unidades u JOIN clientes c ON u.cliente_id = c.id WHERE u.patente = ?`, [patente]);
    if (!u) { const e = new Error('Unidad no encontrada'); e.status = 404; throw e; }

    const ots = await all(
        `SELECT o.ot, o.kilometraje, o.fecha_apertura, o.fecha_cierre, o.estado_actual, o.es_garantia, o.es_retrabajo,
                o.ot_retrabajo_origen, o.anulada, o.anulada_motivo, o.anulada_en, o.tiempo_asignado_horas, o.tiempo_empleado_horas,
                o.tiempo_facturado_horas, o.monto_repuestos, o.monto_mano_obra, o.monto_repuestos_garantia, o.monto_mano_obra_garantia,
                o.monto_descuento, l.nombre AS asesor, e.causa
         FROM ordenes o LEFT JOIN legajos l ON l.legajo = o.asesor_legajo LEFT JOIN explicaciones e ON e.ot = o.ot
         WHERE o.patente = ? ORDER BY CAST(o.ot AS INTEGER) DESC, o.ot DESC`, [patente]);
    const lista = ots.map(o => o.ot);
    const marcas = lista.map(() => '?').join(',');

    const porOt = (filas) => filas.reduce((m, f) => { (m[f.ot] = m[f.ot] || []).push(f); return m; }, {});
    const actividades = lista.length ? porOt(await all(
        `SELECT a.id, a.ot, a.descripcion, a.tiempo_estimado, a.tiempo_real, a.estado, a.fecha_inicio, a.fecha_fin, l.nombre AS mecanico
         FROM actividades a LEFT JOIN legajos l ON l.legajo = a.legajo_mecanico WHERE a.ot IN (${marcas}) ORDER BY a.id`, lista)) : {};
    const cargos = lista.length ? porOt(await all(
        `SELECT c.id, c.ot, c.tipo_cargo, c.np_referencia, c.descripcion_cargo, c.cantidad, c.cantidad_entregada, c.estado, c.venta_total,
                c.es_garantia, c.fecha_cargo, c.solicitado_por, c.confirmado_por, c.confirmado_en, cat.np AS np, cat.descripcion AS pieza
         FROM ot_cargos c LEFT JOIN catalogo_repuestos cat ON cat.id = c.catalogo_id
         WHERE c.ot IN (${marcas}) AND c.estado <> 'anulado' ORDER BY c.id`, lista)) : {};
    const documentos = lista.length ? await all(
        `SELECT id, ot, tipo, version, es_revision, revision_motivo, nombre_original, monto, estado_presupuesto, subido_por, subido_en
         FROM ot_documentos WHERE ot IN (${marcas}) AND borrado_en IS NULL ORDER BY subido_en, id`, lista) : [];
    const docsPorOt = porOt(documentos);
    const turnos = await all(
        `SELECT id, fecha_hora, tipo, estado, motivo, ot, creado_en, cancelado_motivo FROM turnos WHERE patente = ? ORDER BY fecha_hora`, [patente]);
    const turnoPorOt = turnos.reduce((m, t) => { if (t.ot) m[t.ot] = t; return m; }, {});
    const turnoEventos = turnos.length ? await all(
        `SELECT turno_id, tipo, detalle, usuario, ts FROM turno_eventos WHERE turno_id IN (${turnos.map(() => '?').join(',')}) ORDER BY ts, id`, turnos.map(t => t.id)) : [];
    const asignaciones = lista.length ? await all(
        `SELECT a.ot, a.fecha_asignacion, l.nombre FROM asignaciones a LEFT JOIN legajos l ON l.legajo = a.legajo_mecanico WHERE a.ot IN (${marcas}) ORDER BY a.fecha_asignacion, a.id`, lista) : [];
    const estados = lista.length ? await all(
        `SELECT ot, estado, ts_desde FROM estados_historial WHERE ot IN (${marcas}) ORDER BY ts_desde, id`, lista) : [];

    const ordenes = ots.map(o => ({
        ...o,
        es_garantia: !!o.es_garantia, es_retrabajo: !!o.es_retrabajo, anulada: !!o.anulada,
        facturado: r2(num(o.monto_repuestos) + num(o.monto_mano_obra) - num(o.monto_descuento)),
        actividades: actividades[o.ot] || [],
        repuestos: (cargos[o.ot] || []).map(c => ({
            id: c.id, tipo_cargo: c.tipo_cargo, np: c.np || c.np_referencia || '', descripcion: c.pieza || c.descripcion_cargo || '',
            cantidad: c.cantidad_entregada || c.cantidad, estado: c.estado, venta_total: r2(c.venta_total), es_garantia: !!c.es_garantia,
            fecha: c.confirmado_en || c.fecha_cargo, registrado_por: c.confirmado_por || c.solicitado_por || ''
        })),
        documentos: docsPorOt[o.ot] || [],
        turno: turnoPorOt[o.ot] || null
    }));

    // ── Repuestos usados en total (una fila por pieza) ──
    const piezas = new Map();
    for (const o of ordenes) for (const c of o.repuestos) {
        if (c.estado === 'rechazado') continue;
        const clave = c.np || `${c.tipo_cargo}:${c.descripcion}`;
        const p = piezas.get(clave) || { np: c.np, descripcion: c.descripcion, tipo_cargo: c.tipo_cargo, cantidad: 0, veces: 0, venta_total: 0, ultima_ot: o.ot, ultima_fecha: c.fecha };
        p.cantidad += num(c.cantidad); p.veces += 1; p.venta_total = r2(p.venta_total + c.venta_total);
        if (ts(c.fecha) >= ts(p.ultima_fecha)) { p.ultima_fecha = c.fecha; p.ultima_ot = o.ot; }
        piezas.set(clave, p);
    }

    // ── Cronología (más reciente primero) ──
    const ev = [];
    // hito = hecho principal de la historia (turno, cambios del turno, OT creada, asignada, iniciada, finalizada).
    // Lo demás (esperas, tareas, documentos, repuestos, llamados) es detalle y la vista lo muestra al desplegar la OT.
    const add = (fecha, tipo, titulo, detalle, ot, hito = false) => { if (fecha) ev.push({ fecha, tipo, titulo, detalle: detalle || '', ot: ot || null, hito }); };
    for (const t of turnos) {
        add(t.fecha_hora, 'turno', t.estado === 'cancelado' ? 'Turno cancelado' : 'Turno', [t.tipo, t.motivo, t.cancelado_motivo].filter(Boolean).join(' · '), t.ot, true);
    }
    // Cambios del turno: reprogramaciones, ediciones, cancelación e inasistencia (los llamados son detalle).
    const turnoDe = new Map(turnos.map(t => [t.id, t]));
    const ROTULO = { reprogramado: 'Turno reprogramado', editado: 'Turno modificado', reprogramar: 'Turno a reprogramar', cancelado: 'Turno cancelado', no_asistio: 'El cliente no asistió al turno' };
    for (const e of turnoEventos) {
        const t = turnoDe.get(e.turno_id);
        if (ROTULO[e.tipo]) add(e.ts, 'turno', ROTULO[e.tipo], [e.detalle, e.usuario].filter(Boolean).join(' · '), t && t.ot, true);
        else if (e.tipo === 'llamado') add(e.ts, 'turno', 'Llamado de confirmación', e.detalle, t && t.ot);
    }
    for (const o of ordenes) {
        add(o.fecha_apertura, 'ot', `OT ${o.ot} abierta`, [o.kilometraje ? `${o.kilometraje} km` : '', o.es_garantia ? 'Garantía' : '', o.es_retrabajo ? 'Retrabajo' : '', o.asesor ? `Asesor: ${o.asesor}` : ''].filter(Boolean).join(' · '), o.ot, true);
        if (o.fecha_cierre) add(o.fecha_cierre, 'ot', `OT ${o.ot} finalizada`, o.causa || '', o.ot, true);
        if (o.anulada) add(o.anulada_en || o.fecha_apertura, 'ot', `OT ${o.ot} anulada`, o.anulada_motivo || '', o.ot, true);
        const inicios = o.actividades.map(a => a.fecha_inicio).filter(Boolean).sort();
        if (inicios.length) add(inicios[0], 'inicio', `OT ${o.ot}: trabajo iniciado`, '', o.ot, true);
        for (const a of o.actividades) if (a.fecha_fin && /final|cerrada/i.test(a.estado)) add(a.fecha_fin, 'tarea', `Tarea terminada: ${a.descripcion}`, a.mecanico || '', o.ot);
        for (const d of o.documentos) add(d.subido_en, 'documento', `${d.tipo === 'presupuesto' ? `Presupuesto v${d.version}` : 'Documento'} cargado`, [d.nombre_original, d.monto ? `$ ${d.monto}` : '', d.tipo === 'presupuesto' ? d.estado_presupuesto : ''].filter(Boolean).join(' · '), o.ot);
        for (const c of o.repuestos) add(c.fecha, 'repuesto', `Repuesto: ${c.descripcion || c.np}`, `x${c.cantidad}${c.estado === 'solicitado' ? ' (pedido, sin confirmar)' : ''}`, o.ot);
    }
    for (const a of asignaciones) add(a.fecha_asignacion, 'asignacion', `OT ${a.ot} asignada`, a.nombre || '', a.ot, true);
    // Solo los cambios a una espera; el primer estado de cada OT es el inicial y no es un hecho nuevo.
    const vistas = new Set();
    for (const e of estados) {
        const primero = !vistas.has(e.ot); vistas.add(e.ot);
        if (!primero && /espera|tercero/i.test(e.estado)) add(e.ts_desde, 'estado', `OT ${e.ot}: ${e.estado}`, '', e.ot);
    }
    ev.sort((a, b) => ts(b.fecha) - ts(a.fecha));

    const validas = ordenes.filter(o => !o.anulada);
    const kms = validas.map(o => parseInt(String(o.kilometraje).replace(/\D/g, ''), 10)).filter(Number.isFinite);
    const resumen = {
        total_ots: validas.length,
        ots_abiertas: validas.filter(o => o.estado_actual !== 'Finalizada').length,
        garantias: validas.filter(o => o.es_garantia).length,
        retrabajos: validas.filter(o => o.es_retrabajo).length,
        primera_visita: validas.length ? validas[validas.length - 1].fecha_apertura : null,
        ultima_visita: validas.length ? validas[0].fecha_apertura : null,
        km_ultimo: kms.length ? Math.max(...kms) : null,
        horas_empleadas: r2(validas.reduce((s, o) => s + num(o.tiempo_empleado_horas), 0)),
        facturado: r2(validas.reduce((s, o) => s + o.facturado, 0)),
        piezas_distintas: piezas.size
    };

    return {
        unidad: u, resumen, ordenes, cronologia: ev, documentos: documentos.map(d => ({ ...d })),
        repuestos: [...piezas.values()].sort((a, b) => ts(b.ultima_fecha) - ts(a.ultima_fecha)),
        turnos_pendientes: turnos.filter(t => !t.ot && ['sin_confirmar', 'confirmado'].includes(t.estado))
    };
}

module.exports = { obtener };
