// Ayudas del tablero de procesos (sin Vue, para poder probarlas).
import { parseUtc } from './fechas.js'

// Tarjetas por columna, en el orden de las etapas. Dentro de cada columna las más antiguas (más tiempo ahí) van primero.
export function agruparPorEtapa(tarjetas, etapas) {
  const cols = Object.fromEntries(etapas.map(e => [e.clave, []]))
  for (const t of tarjetas || []) if (cols[t.etapa]) cols[t.etapa].push(t)
  const clave = (t) => parseUtc(t.etapa_desde)?.getTime() ?? 0
  for (const k of Object.keys(cols)) cols[k].sort((a, b) => clave(a) - clave(b))
  return cols
}

// "hace 2 h", "hace 3 d": cuánto lleva la tarjeta en su etapa.
export function tiempoEnEtapa(desdeUtc, ahora = new Date()) {
  const d = parseUtc(desdeUtc)
  if (!d) return ''
  const min = Math.max(0, Math.round((ahora.getTime() - d.getTime()) / 60000))
  if (min < 1) return 'recién'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 48) return `${h} h`
  return `${Math.floor(h / 24)} d`
}

// Texto principal de la tarjeta: la OT si ya existe; si no, el código del turno.
export function titulo(t) {
  if (t.ot) return `OT ${t.ot}`
  return t.codigo_turno || 'Turno'
}

// Búsqueda simple sobre las tarjetas (código, OT, cliente, patente, unidad).
export function filtrarTarjetas(tarjetas, q) {
  const b = String(q || '').trim().toLowerCase()
  if (!b) return tarjetas
  return tarjetas.filter(t => [t.codigo_turno, t.ot, t.cliente, t.patente, t.unidad, t.mecanico].some(v => String(v || '').toLowerCase().includes(b)))
}

export const MOVIMIENTO_TXT = (m, etapas) => {
  const nombre = (c) => (etapas.find(e => e.clave === c) || {}).titulo || (c === 'cerrada' ? 'Sale del tablero' : c)
  const sub = m.subestado ? ` (${m.subestado})` : ''
  return m.etapa_de ? `${nombre(m.etapa_de)} → ${nombre(m.etapa_a)}${sub}` : `Entra en ${nombre(m.etapa_a)}${sub}`
}

// Horas → texto corto para los indicadores: "25 min", "3,4 h", "2,5 d".
export function formatoHoras(h) {
  if (h == null || Number.isNaN(h)) return '—'
  const n = (x) => String(Math.round(x * 10) / 10).replace('.', ',')
  if (h < 1) return `${Math.round(h * 60)} min`
  if (h < 48) return `${n(h)} h`
  return `${n(h / 24)} d`
}
