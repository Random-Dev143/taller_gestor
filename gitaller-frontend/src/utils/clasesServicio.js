// Clases de servicio de una tarea (se elige al crearla y se aprende en el SRT).
export const CLASES_SERVICIO = [
  { valor: 'ligero', texto: 'Ligeros' },
  { valor: 'regular', texto: 'Regular' },
  { valor: 'pesado', texto: 'Pesado' },
  { valor: 'electrico', texto: 'Reparación eléctrica' }
]
export const textoClase = (v) => (CLASES_SERVICIO.find(c => c.valor === v) || {}).texto || ''
