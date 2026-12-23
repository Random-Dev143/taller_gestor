// Estado de facturación y entrega de una OT finalizada (funciones puras). Los colores siguen la tabla del tablero de procesos:
// azul = falta un paso del taller (controlar / facturar), verde = lista para entregar, rojo = urgente (sin factura no se entrega).
//
// Reglas del flujo: el mecánico termina → se controla → ¿el cliente tiene cuenta corriente (C/C)?
//   · Sí: queda lista para entregar y se factura después.
//   · No: pasa a "A facturar" con alerta: sin factura no se permite la entrega.
// `f` es una fila de GET /tablero/facturas (ver tablero.service.js → vistaFacturas).

export const puedeEntregar = (f) => !!f && f.controlada && !f.entregada && (f.facturada || f.cuenta_corriente)
export const puedeFacturarOt = (f) => !!f && f.controlada

export function estadoFacturacion(f) {
  if (!f) return { clave: '', texto: '', clase: '' }
  if (f.entregada && f.facturada) return { clave: 'cerrada', texto: 'Entregada y facturada', clase: 'est--gris' }
  if (f.entregada) return { clave: 'entregada_sin_factura', texto: 'Entregada · falta facturar', clase: 'est--ambar' }
  if (!f.controlada) return { clave: 'a_controlar', texto: 'Falta controlar', clase: 'est--azul' }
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
