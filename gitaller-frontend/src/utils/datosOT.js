import { parseNumero } from './numeros.js'
// Datos extendidos de la OT (Fase 2): del servidor al formulario y del formulario al cuerpo del PUT. Puro, sin Vue.
const num = (v) => { const t = String(v ?? '').trim(); return t === '' ? null : parseNumero(t) }
const utNum = (v) => { const t = String(v ?? '').trim().replace(',', '.'); return t === '' ? 0 : Number(t) }
const aLocalInput = (s) => (s ? String(s).slice(0, 16).replace(' ', 'T') : '')

export function formularioDesde(v) {
  const d = v.datos || {}
  return {
    datos: {
      preorden: d.preorden || '', kilometraje: v.orden.kilometraje ?? '', horas_motor: v.orden.horas_motor ?? '', km_salida: d.km_salida ?? '',
      hora_prometida: aLocalInput(d.hora_prometida), hora_reprogramada: aLocalInput(d.hora_reprogramada),
      retorno: !!d.retorno, contrato_mantenimiento: !!d.contrato_mantenimiento, prueba_ruta: !!d.prueba_ruta,
      falla_cliente: d.falla_cliente || '', fecha_falla: d.fecha_falla || '', pmp_verificado: d.pmp_verificado ?? null, pmp_referencia: d.pmp_referencia || '',
      costo_estimado_modo: d.costo_estimado_modo || 'a_presupuestar', costo_estimado_monto: d.costo_estimado_monto ?? '', presupuesto_nro: d.presupuesto_nro || ''
    },
    unidad: { chasis: v.unidad.chasis || '', motor: v.unidad.motor || '', van: v.unidad.van || '', concesionario_vendedor: v.unidad.concesionario_vendedor || '',
      anio_tipo: v.unidad.anio_tipo || '', fecha_entrega: v.unidad.fecha_entrega || '', fin_garantia: v.unidad.fin_garantia || '' },
    garantia: { cuenta: '', codigo_averia: '', codigo_inconveniente: '', autorizacion_nro: '', autorizacion_monto: '', autorizacion_estado: '', causa: '', correccion: '',
      fecha_reparacion: '', fecha_pago: '', envio_scrap: '', pieza_enviada: '', pieza_descartada: '', ...Object.fromEntries(Object.entries(v.garantia || {}).map(([k, x]) => [k, x ?? ''])) },
    operaciones: (v.operaciones || []).map(o => ({ ...o })),
    piezas: (v.piezas || []).map(p => ({ ...p, es_causante: !!p.es_causante }))
  }
}

export function cuerpoGuardado({ datos, unidad, garantia, operaciones, piezas, lleva_reclamo }) {
  const d = { ...datos }
  const cuerpo = {
    datos: {
      preorden: d.preorden, kilometraje: num(d.kilometraje), horas_motor: num(d.horas_motor), km_salida: num(d.km_salida),
      hora_prometida: d.hora_prometida || null, hora_reprogramada: d.hora_reprogramada || null,
      retorno: !!d.retorno, contrato_mantenimiento: !!d.contrato_mantenimiento, prueba_ruta: !!d.prueba_ruta,
      falla_cliente: d.falla_cliente, fecha_falla: d.fecha_falla || null, pmp_verificado: d.pmp_verificado === null || d.pmp_verificado === '' ? null : !!Number(d.pmp_verificado), pmp_referencia: d.pmp_referencia,
      costo_estimado_modo: d.costo_estimado_modo, costo_estimado_monto: d.costo_estimado_modo === 'monto' ? num(d.costo_estimado_monto) : null, presupuesto_nro: d.presupuesto_nro
    },
    unidad: { ...unidad, fecha_entrega: unidad.fecha_entrega || null, fin_garantia: unidad.fin_garantia || null },
    operaciones: operaciones.map(o => (o.baja && o.id ? { id: o.id, baja: true, baja_motivo: o.baja_motivo } : { ...(o.id ? { id: o.id } : {}), requerimiento: o.requerimiento, diagnostico: o.diagnostico, srt: o.srt, descripcion: o.descripcion, ut: utNum(o.ut), cargo: o.cargo })),
    piezas: piezas.map(p => ({ ot_cargo_id: p.ot_cargo_id, es_causante: !!p.es_causante, retirada_etiqueta: p.retirada_etiqueta, retirada_ubicacion: p.retirada_ubicacion }))
  }
  if (lleva_reclamo) {
    const g = { ...garantia }
    cuerpo.garantia = { ...g, autorizacion_monto: num(g.autorizacion_monto) }
    for (const k of ['fecha_reparacion', 'fecha_pago', 'envio_scrap', 'pieza_enviada', 'pieza_descartada']) cuerpo.garantia[k] = g[k] || null
    for (const k of ['ot', 'actualizado_en', 'actualizado_por', 'fecha_limite_reclamo', 'conservar_hasta']) delete cuerpo.garantia[k]   // los dos últimos los calcula el servidor
  }
  return cuerpo
}

// Filas de operación a partir de las tareas de la OT que tienen SRT y todavía no figuran en la ficha.
export function filasDesdeTareas(tareas, llevaReclamo) {
  return (tareas || []).map(t => ({ requerimiento: '', diagnostico: '', srt: t.srt, descripcion: t.descripcion || '', ut: t.ut, cargo: llevaReclamo ? 'G' : 'C', actividad_id: t.actividad_id }))
}
