// Estado de facturación y entrega de una OT finalizada (funciones puras). Los colores siguen la tabla del tablero de procesos:
// azul = falta un paso del taller (controlar / facturar), verde = lista para entregar, rojo = urgente (sin factura no se entrega).
//
// Reglas del flujo: el mecánico termina → se controla → ¿el cliente tiene cuenta corriente (C/C)?
//   · Sí: queda lista para entregar y se factura después.
//   · No: pasa a "A facturar" con alerta: sin factura no se permite la entrega.
// `f` es una fila de GET /tablero/facturas (ver tablero.service.js → vistaFacturas).

export const puedeEntregar = (f) => !!f && !!f.controlada && !f.entregada && !!(f.facturada || f.cuenta_corriente || f.reclamable)
export const puedeFacturarOt = (f) => !!f && f.controlada

export function estadoFacturacion(f) {
  if (!f) return { clave: '', texto: '', clase: '' }
  if (f.entregada && f.facturada) return { clave: 'cerrada', texto: 'Entregada y facturada', clase: 'est--gris' }
  if (f.entregada) return { clave: 'entregada_sin_factura', texto: 'Entregada · falta facturar', clase: 'est--ambar' }
  if (!f.controlada) return { clave: 'a_controlar', texto: 'Falta controlar', clase: 'est--azul' }
  // PDI / garantía sin trabajos a cargo del cliente: no se factura, se reclama a la marca.
  if (f.reclamable) return f.reclamado
    ? { clave: 'reclamada', texto: 'Reclamada a la marca', clase: 'est--verde' }
    : f.entregada
      ? { clave: 'a_reclamar', texto: 'Entregada · falta reclamar', clase: 'est--ambar' }
      : { clave: 'listo_reclamo', texto: 'Lista para entregar (se reclama a la marca)', clase: 'est--verde' }
  if (f.alerta) return { clave: 'alerta', texto: 'Facturar ya: sin factura no se entrega', clase: 'est--rojo' }
  if (f.facturada) return { clave: 'listo', texto: 'Facturada · lista para entregar', clase: 'est--verde' }
  if (f.cuenta_corriente) return { clave: 'listo_cc', texto: 'C/C · se factura después', clase: 'est--verde' }
  return { clave: 'a_facturar', texto: 'A facturar', clase: 'est--azul' }
}

// Total por facturar y facturado (sin IVA) de una lista.
export function totales(filas) {
  const suma = (arr) => Math.round(arr.reduce((t, f) => t + (Number(f.monto_total) || 0), 0) * 100) / 100
  return { por_facturar: suma((filas || []).filter((f) => !f.facturada && f.controlada)), facturado: suma((filas || []).filter((f) => f.facturada)) }
}

// Paso que sigue para una OT en la vista del taller: controlar (verde) → facturar (violeta) o entregar (azul).
// PDI / garantía sin trabajos fuera de garantía: controlar → entregar (azul) → Reclamado (amarillo, ya en Finalizadas).
//   · Sin controlar: Controlar.  · Controlada sin factura y sin C/C: Facturar.  · Con C/C o ya facturada: Entregar.
//   · Entregada con C/C y sin factura: Facturar (queda pendiente, se hace desde Finalizadas).  · Entregada y facturada (o sin C/C): no hay más pasos.
// `ot` trae controlada, cuenta_corriente, factura_nro y entregada_en (GET /ordenes). `can` dice si el usuario tiene un permiso.
// Si falta el permiso del paso, `habilitado` es false: el botón se muestra gris pero conserva el color del paso para saber en qué estado está.
export function etapaOt(ot, can, esJefe = true) {
  if (ot && ot.arrastre) return null   // facturación de arrastre: se importa más adelante, no hay paso pendiente
  if (!ot || ot.anulada) return null
  const facturada = !!ot.factura_nro, cc = !!ot.cuenta_corriente, entregada = !!ot.entregada_en
  const permiso = (lista) => lista.some((p) => can(p))
  if (!ot.controlada) return { clave: 'controlar', texto: 'Controlar', color: 'verde', habilitado: !!esJefe && can('ot_controlar'), permisos: ['ot_controlar'] }
  // PDI / garantía sin trabajos fuera de garantía: no se factura. Se entrega la unidad y después se reclama a la marca (paga hasta 30 días
  // más tarde): controlada → Entregar (azul) → en Finalizadas queda «Reclamado» (amarillo) hasta marcarlo.
  if (ot.reclamable && !facturada) {
    if (!entregada) return { clave: 'entregar', texto: 'Entregar', color: 'azul', habilitado: permiso(['tablero_gestionar', 'factura_cargar']), permisos: ['tablero_gestionar', 'factura_cargar'] }
    if (ot.reclamado) return null
    return { clave: 'reclamar', texto: 'Reclamado', color: 'amarillo', habilitado: permiso(['factura_cargar', 'ot_editar']), permisos: ['factura_cargar', 'ot_editar'] }
  }
  // Garantía con una parte facturada al cliente: terminado lo del cliente, falta marcar el reclamo a la marca.
  if (entregada && ot.lleva_reclamo && !ot.reclamado && !ot.reclamo_hecho && (facturada || !cc)) return { clave: 'reclamar', texto: 'Reclamado', color: 'amarillo', habilitado: permiso(['factura_cargar', 'ot_editar']), permisos: ['factura_cargar', 'ot_editar'] }
  if (entregada) return facturada || !cc ? null : { clave: 'facturar', texto: 'Facturar', color: 'violeta', habilitado: can('factura_cargar'), permisos: ['factura_cargar'] }
  if (facturada || cc) return { clave: 'entregar', texto: 'Entregar', color: 'azul', habilitado: permiso(['tablero_gestionar', 'factura_cargar']), permisos: ['tablero_gestionar', 'factura_cargar'] }
  return { clave: 'facturar', texto: 'Facturar', color: 'violeta', habilitado: can('factura_cargar'), permisos: ['factura_cargar'] }
}
