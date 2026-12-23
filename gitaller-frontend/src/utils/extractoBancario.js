// Lee el extracto del banco pegado o cargado como texto (CSV de la home banking, separado por «;», coma o tabulación).
// Reconoce la columna de fecha, la descripción y el importe (una sola columna con signo, o «débito» y «crédito» separados).
import { analizarNumero } from './numeros.js'

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

export function fechaIso(texto) {
  const s = String(texto ?? '').trim()
  let m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})/.exec(s)
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : ''
}

// Parte una línea respetando las comillas
function partir(linea, sep) {
  const out = []; let cur = ''; let q = false
  for (const ch of linea) {
    if (ch === '"') q = !q
    else if (ch === sep && !q) { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out.map((x) => x.trim())
}

export function parsearExtracto(texto) {
  const lineas = String(texto ?? '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!lineas.length) return { filas: [], errores: ['No hay nada para leer.'] }
  const cuenta = (c) => lineas[0].split(c).length
  const sep = [';', '\t', ','].sort((a, b) => cuenta(b) - cuenta(a))[0]
  let cols = { fecha: 0, descripcion: 1, importe: 2, debito: -1, credito: -1, referencia: -1 }
  let inicio = 0
  const cab = partir(lineas[0], sep).map(norm)
  if (cab.some((c) => /fecha|concepto|descripcion|importe|debito|credito/.test(c)) && !fechaIso(cab[0])) {
    inicio = 1
    const idx = (re) => cab.findIndex((c) => re.test(c))
    cols = { fecha: idx(/fecha/), descripcion: idx(/descripcion|concepto|detalle|movimiento/), importe: idx(/^importe|monto/), debito: idx(/debito|debe|egreso/), credito: idx(/credito|haber|ingreso/), referencia: idx(/referencia|comprobante|nro|numero/) }
    if (cols.fecha < 0) cols.fecha = 0
  }
  const filas = []; const errores = []
  for (let i = inicio; i < lineas.length; i++) {
    const c = partir(lineas[i], sep)
    const fecha = fechaIso(c[cols.fecha])
    if (!fecha) { errores.push(`Línea ${i + 1}: la fecha «${c[cols.fecha] ?? ''}» no se entiende.`); continue }
    let importe = NaN
    if (cols.importe >= 0) importe = analizarNumero(c[cols.importe], 'auto').valor
    else {
      const d = cols.debito >= 0 && c[cols.debito] ? Math.abs(analizarNumero(c[cols.debito], 'auto').valor) : 0
      const h = cols.credito >= 0 && c[cols.credito] ? Math.abs(analizarNumero(c[cols.credito], 'auto').valor) : 0
      importe = (Number.isFinite(h) ? h : 0) - (Number.isFinite(d) ? d : 0)
      if (!d && !h) importe = NaN
    }
    if (!Number.isFinite(importe) || importe === 0) { errores.push(`Línea ${i + 1}: el importe no se entiende.`); continue }
    filas.push({ fecha, descripcion: (c[cols.descripcion] ?? '').slice(0, 200), referencia: cols.referencia >= 0 ? (c[cols.referencia] ?? '').slice(0, 80) : '', importe: Math.round(importe * 100) / 100 })
  }
  return { filas, errores }
}
