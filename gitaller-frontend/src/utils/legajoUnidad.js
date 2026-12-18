// Lógica pura del legajo de la unidad (sin Vue), para poder probarla.
import { parseUtc } from './fechas.js'

export const TIPOS_EVENTO = [
  { clave: 'turno', texto: 'Turnos', icono: 'calendar' },
  { clave: 'ot', texto: 'OT', icono: 'clipboard' },
  { clave: 'tarea', texto: 'Tareas', icono: 'wrench' },
  { clave: 'documento', texto: 'Documentos', icono: 'file' },
  { clave: 'repuesto', texto: 'Repuestos', icono: 'box' },
  { clave: 'estado', texto: 'Esperas', icono: 'clock' },
  { clave: 'asignacion', texto: 'Asignaciones', icono: 'user' },
  { clave: 'inicio', texto: 'Inicios', icono: 'wrench' }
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

// Cronología por OT: la historia de la unidad se lee como una lista corta.
//  - Los eventos sueltos (turnos que todavía no tienen OT) van tal cual.
//  - Cada OT es UN renglón (colapsado) con inicio – fin del trabajo y una descripción; al abrirlo se ven primero los hitos
//    (turno, cambios del turno, creación, asignación, inicio, finalización) y después el resto de los movimientos.
// Entrada: la cronología plana del backend (ya ordenada, más reciente primero; hito = hecho principal) y las OT.
export function armarCronologia(eventos, ordenes) {
  const t = (e) => { const d = parseUtc(e); return d ? d.getTime() : 0 }
  const porOt = new Map()
  const sueltos = []
  for (const e of eventos || []) {
    if (!e.ot) { sueltos.push({ tipo: 'evento', fecha: e.fecha, evento: e }); continue }
    if (!porOt.has(e.ot)) porOt.set(e.ot, [])
    porOt.get(e.ot).push(e)
  }
  const grupos = []
  for (const [ot, evs] of porOt) {
    const o = (ordenes || []).find(x => x.ot === ot) || {}
    // dentro de la OT: el turno primero (su fecha es la de la cita) y después en orden de ocurrencia
    const rango = (e) => (e.tipo === 'turno' && e.titulo === 'Turno' ? 0 : 1)
    const cron = [...evs].sort((a, b) => rango(a) - rango(b) || t(a.fecha) - t(b.fecha))
    const inicios = (o.actividades || []).map(a => a.fecha_inicio).filter(Boolean).sort()
    const inicio = inicios[0] || o.fecha_apertura || (cron[0] && cron[0].fecha)
    const fin = o.fecha_cierre || null
    const primeraTarea = (o.actividades || []).find(a => a.descripcion)
    grupos.push({
      tipo: 'ot', ot, fecha: fin || (cron[cron.length - 1] && cron[cron.length - 1].fecha) || inicio,
      inicio, fin, estado: o.anulada ? 'Anulada' : (o.estado_actual || ''), garantia: !!o.es_garantia, retrabajo: !!o.es_retrabajo,
      descripcion: String(o.causa || (primeraTarea && primeraTarea.descripcion) || '').trim(),
      hitos: cron.filter(e => e.hito), otros: cron.filter(e => !e.hito)
    })
  }
  return [...grupos, ...sueltos].sort((a, b) => t(b.fecha) - t(a.fecha))
}

// Agrupa por mes los renglones de armarCronologia (cada uno tiene .fecha).
export function agruparItemsPorMes(items) {
  const grupos = agruparPorMes(items.map(i => ({ ...i, fecha: i.fecha })))
  return grupos.map(g => ({ clave: g.clave, titulo: g.titulo, items: g.eventos }))
}
