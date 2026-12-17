// Lógica pura del legajo de la unidad (sin Vue), para poder probarla.
import { parseUtc } from './fechas.js'

export const TIPOS_EVENTO = [
  { clave: 'turno', texto: 'Turnos', icono: 'calendar' },
  { clave: 'ot', texto: 'OT', icono: 'clipboard' },
  { clave: 'tarea', texto: 'Tareas', icono: 'wrench' },
  { clave: 'documento', texto: 'Documentos', icono: 'file' },
  { clave: 'repuesto', texto: 'Repuestos', icono: 'box' },
  { clave: 'estado', texto: 'Esperas', icono: 'clock' }
]

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// Deja solo los eventos de los tipos pedidos (lista vacía = todos). No cambia el orden.
export function filtrarEventos(eventos, tipos) {
  if (!tipos || !tipos.length) return eventos
  return eventos.filter(e => tipos.includes(e.tipo))
}

// Agrupa una cronología (ya ordenada) por mes: [{ clave: '2026-10', titulo: 'octubre 2026', eventos: [...] }]
export function agruparPorMes(eventos) {
  const grupos = []
  for (const e of eventos) {
    const d = parseUtc(e.fecha)
    const clave = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : 'sin-fecha'
    let g = grupos[grupos.length - 1]
    if (!g || g.clave !== clave) {
      g = { clave, titulo: d ? `${MESES[d.getMonth()]} ${d.getFullYear()}` : 'Sin fecha', eventos: [] }
      grupos.push(g)
    }
    g.eventos.push(e)
  }
  return grupos
}

// Cuántos eventos hay de cada tipo (para los chips de filtro).
export function contarPorTipo(eventos) {
  return eventos.reduce((m, e) => { m[e.tipo] = (m[e.tipo] || 0) + 1; return m }, {})
}
