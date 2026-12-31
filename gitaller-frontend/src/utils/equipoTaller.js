// Textos y cuentas de la vista del jefe de taller (Equipo del taller).
export const textoEstado = (e) => ({ trabajando: 'Trabajando', con_tareas: 'Con tareas', libre: 'Libre' }[e] || e)

// El servidor guarda las horas en UTC («AAAA-MM-DD HH:MM:SS» sin zona): se muestran en hora local.
const aFecha = (s) => new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z')
export const hora = (s) => (s ? aFecha(s).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false }) : '')

export const duracion = (s, ahora = Date.now()) => {
  if (!s) return ''
  const min = Math.max(0, Math.round((ahora - aFecha(s).getTime()) / 60000))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

export const horasTxt = (h) => {
  const min = Math.round((Number(h) || 0) * 60)
  if (min < 60) return `${min} min`
  const hh = Math.floor(min / 60), m = min % 60
  return m ? `${hh} h ${m} min` : `${hh} h`
}

export const contarEstados = (mecanicos) => mecanicos.reduce((c, m) => { c[m.estado] = (c[m.estado] || 0) + 1; return c }, { trabajando: 0, con_tareas: 0, libre: 0 })
