// Utilidades del CRM de posventa (puras, sin Vue).
export const TIPOS_SEGUIMIENTO = {
  servicio: { texto: 'Próximo servicio', icono: 'wrench' },
  pdi: { texto: 'Primer servicio / PDI', icono: 'check' },
  presupuesto: { texto: 'Presupuesto sin respuesta', icono: 'file' },
  encuesta: { texto: 'Encuesta de satisfacción', icono: 'target' },
  inactivo: { texto: 'Cliente que dejó de venir', icono: 'user' },
  turno: { texto: 'Confirmar turno', icono: 'calendar' }
}
export const textoSeguimiento = (t) => (TIPOS_SEGUIMIENTO[t] || {}).texto || t

export const MOTIVOS_VENCIMIENTO = { tiempo: 'por tiempo', km: 'por kilometraje', horas: 'por horas de motor' }

// NPS clásico: promotores 9–10, neutros 7–8, detractores 1–6.
// Preguntas de la encuesta de satisfacción (una tarjeta por pregunta, nota de 1 a 10). El NPS interno usa solo la del concesionario;
// marca, unidad y el promedio de las tres se ven aparte en los paneles de gerencia y posventa.
export const PREGUNTAS_NPS = [
  { clave: 'marca', rotulo: 'Marca', texto: '¿Qué tan probable es que recomiende la marca?', sobre: 'la marca' },
  { clave: 'unidad', rotulo: 'Unidad', texto: '¿Qué tan probable es que recomiende la unidad?', sobre: 'la unidad' },
  { clave: 'concesionario', rotulo: 'Concesionario', texto: '¿Qué tan probable es que recomiende el concesionario?', sobre: 'el concesionario' }
]
export const promedioNps = (notas) => {
  const v = PREGUNTAS_NPS.map((p) => Number(notas && notas[p.clave]))
  if (v.some((x) => !(x >= 1 && x <= 10))) return null
  return { promedio: Math.round((10 * v.reduce((a, b) => a + b, 0)) / v.length) / 10, nps: v[2] }
}
export const categoriaNps = (nota) => (nota >= 9 ? 'promotor' : nota >= 7 ? 'neutral' : 'detractor')
export const textoCategoriaNps = (c) => ({ promotor: 'Promotor', neutral: 'Neutral', detractor: 'Detractor' }[c] || '')

// Texto relativo para el día de la llamada: "hoy", "mañana", "hace 3 días", "en 5 días".
export function textoDia(fecha, hoy) {
  const d = (Date.UTC(...fecha.split('-').map((n, i) => (i === 1 ? n - 1 : +n))) - Date.UTC(...hoy.split('-').map((n, i) => (i === 1 ? n - 1 : +n)))) / 86400000
  if (d === 0) return 'hoy'
  if (d === 1) return 'mañana'
  if (d === -1) return 'ayer'
  return d < 0 ? `hace ${-d} días` : `en ${d} días`
}

// Color del NPS contra el objetivo: verde si cumple, ámbar hasta 15 puntos por debajo, rojo más abajo.
export function estadoNps(nps, objetivo) {
  if (nps == null) return 'sin-datos'
  if (nps >= objetivo) return 'ok'
  return nps >= objetivo - 15 ? 'cerca' : 'lejos'
}

export const enlaceWhatsapp = (telefono) => {
  const d = String(telefono || '').replace(/\D/g, '')
  return d.length >= 8 ? `https://wa.me/${d.startsWith('54') ? d : '54' + d.replace(/^0+/, '')}` : ''
}
