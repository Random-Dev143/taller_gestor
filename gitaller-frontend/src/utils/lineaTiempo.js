// ─── VISTA GENERAL DEL TALLER: arma las filas de la línea de tiempo (funciones puras) ───────────
// Entrada: la respuesta de /turnos/capacidad (días × personas, con el trabajo de cada OT por día).
// Salida: una fila por persona, con "carriles" de barras que se extienden sobre los días consecutivos
// en que la persona trabaja esa OT, más el trabajo de turnos y las horas libres de cada día.

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const pad = (n) => String(n).padStart(2, '0')
const aIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const sumarDias = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return aIso(d) }
// Lunes de la semana de una fecha AAAA-MM-DD.
export const lunesDe = (iso) => { const d = new Date(`${iso}T12:00:00`); const dow = (d.getDay() + 6) % 7; return sumarDias(iso, -dow) }
export const etiquetaDia = (iso) => { const d = new Date(`${iso}T12:00:00`); return { dia: DIAS_CORTOS[d.getDay()], num: `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` } }

// Color estable por OT (mismo color siempre, en cualquier vista): tono según el número de OT.
export const colorOt = (ot) => {
  const txt = String(ot)
  const n = /^\d+$/.test(txt) ? Number(txt) : [...txt].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100000, 7)
  return `hsl(${Math.round((n * 137.508) % 360)} 50% 36%)`   // ángulo áureo: números seguidos quedan bien separados
}

// Agrupa índices de día en tramos consecutivos: [0,1,2,4] -> [[0,2],[4,4]]
function tramos(indices) {
  const out = []
  for (const i of indices) {
    const ult = out[out.length - 1]
    if (ult && i === ult[1] + 1) ult[1] = i; else out.push([i, i])
  }
  return out
}

// Reparte los segmentos en carriles sin superposición (los que no se pisan comparten carril).
function enCarriles(segmentos) {
  const carriles = []
  for (const s of [...segmentos].sort((a, b) => a.ini - b.ini || b.fin - a.fin)) {
    const c = carriles.find(l => l[l.length - 1].fin < s.ini)
    if (c) c.push(s); else carriles.push([s])
  }
  return carriles
}

export function armarLineaTiempo(cap) {
  const dias = (cap && cap.dias) || []
  const filas = ((cap && cap.personas) || []).map(p => {
    const porOt = new Map()
    const diasTurno = []
    const libres = []
    dias.forEach((d, i) => {
      const x = (d.por_persona || []).find(q => q.legajo === p.legajo) || { capacidad: 0, libres: 0, turnos: 0, trabajo: [] }
      libres.push({ capacidad: x.capacidad, libres: x.libres, ot: x.ot || 0, turnos: x.turnos || 0 })
      for (const t of (x.trabajo || [])) { if (!porOt.has(t.ot)) porOt.set(t.ot, []); porOt.get(t.ot).push({ i, horas: t.horas }) }
      if (x.turnos > 0) diasTurno.push({ i, horas: x.turnos })
    })
    const segmentos = []
    for (const [ot, lista] of porOt) {
      for (const [ini, fin] of tramos(lista.map(l => l.i))) {
        const horas = lista.filter(l => l.i >= ini && l.i <= fin).reduce((s, l) => s + l.horas, 0)
        segmentos.push({ tipo: 'ot', ot, ini, fin, horas: Math.round(horas * 10) / 10 })
      }
    }
    const seg = []
    for (const [ini, fin] of tramos(diasTurno.map(l => l.i))) {
      const horas = diasTurno.filter(l => l.i >= ini && l.i <= fin).reduce((s, l) => s + l.horas, 0)
      seg.push({ tipo: 'turno', ini, fin, horas: Math.round(horas * 10) / 10 })
    }
    return { legajo: p.legajo, nombre: p.nombre, rol: p.rol, carriles: enCarriles(segmentos), turnos: seg, libres }
  })
  return { dias, filas, esperas: (cap && cap.esperas) || [] }
}
