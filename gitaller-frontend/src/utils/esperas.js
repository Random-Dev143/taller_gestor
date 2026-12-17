// ─── ESPERAS DE OT CON FECHA ESTIMADA (funciones puras) ───────────────────────
// La OT puede esperar un repuesto, un trabajo de terceros o la confirmación del cliente.
// Mientras espera no ocupa a los mecánicos; al llegar la fecha se avisa y sigue sin contar hasta que alguien acepta.

export const TIPOS_ESPERA = [
  { valor: 'repuestos', texto: 'Espera de repuestos', estado: 'Espera de Repuestos', fecha: 'Fecha estimada de llegada del repuesto', aviso: 'Llegó el repuesto' },
  { valor: 'terceros', texto: 'Trabajo de terceros', estado: 'Trabajos de Terceros', fecha: 'Fecha estimada de entrega del trabajo', aviso: 'Volvió el trabajo de terceros' },
  { valor: 'cliente', texto: 'Espera confirmación de cliente', estado: 'En Espera', fecha: 'Fecha en que se espera la respuesta del cliente', aviso: 'Venció el plazo de confirmación del cliente' }
]

export const tipoEspera = (valor) => TIPOS_ESPERA.find(t => t.valor === valor) || null
export const tipoDeEstado = (estado) => (TIPOS_ESPERA.find(t => t.estado === estado && t.valor !== 'cliente') || {}).valor || null

const pad = (n) => String(n).padStart(2, '0')
export const hoyIso = (ahora = new Date()) => `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(ahora.getDate())}`

// Días de calendario entre dos fechas AAAA-MM-DD (positivo = futuro).
export function diasHasta(fecha, hoy = hoyIso()) {
  if (!fecha) return null
  const a = new Date(`${hoy}T12:00:00`), b = new Date(`${String(fecha).slice(0, 10)}T12:00:00`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  return Math.round((b - a) / 86400000)
}

export const fechaCorta = (fecha) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha || '')
  return m ? `${m[3]}/${m[2]}` : ''
}

// Texto corto y estado visual de una espera. Acepta el formato del listado (espera_*) y el del detalle.
export function resumenEspera(e, hoy = hoyIso()) {
  const tipo = tipoEspera(e && (e.tipo || e.espera_tipo))
  if (!tipo) return null
  const fecha = e.fecha_estimada || e.espera_fecha || null
  const dias = diasHasta(fecha, hoy)
  const vencida = fecha ? dias <= 0 : false
  let texto
  if (!fecha) texto = 'sin fecha estimada'
  else if (dias === 0) texto = 'se esperaba para hoy'
  else if (dias < 0) texto = `vencida hace ${-dias} ${-dias === 1 ? 'día' : 'días'}`
  else if (dias === 1) texto = `mañana (${fechaCorta(fecha)})`
  else texto = `el ${fechaCorta(fecha)} (en ${dias} días)`
  return { tipo, fecha, dias, vencida, texto, aviso: vencida ? tipo.aviso : null }
}
