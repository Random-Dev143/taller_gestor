// Lectura de números tal como los escribe una persona o vienen en un comprobante. Cada proveedor usa su formato:
//   «1.234,56» (punto de miles, coma decimal) o «1,234.56» (al revés). Un mal reconocimiento de la coma o el punto
//   puede multiplicar un precio por mil: por eso se puede forzar el formato del proveedor y, en automático, se avisa
//   cuando el número es ambiguo («1.234» puede ser mil doscientos treinta y cuatro o uno con 234 milésimas).
//
// formato: 'auto' | 'coma' (coma decimal) | 'punto' (punto decimal).
// Devuelve { valor, ambiguo }: valor es NaN si no es un número.
export function analizarNumero(texto, formato = 'auto') {
  let s = String(texto ?? '').trim()
  if (s === '') return { valor: NaN, ambiguo: false }
  let signo = 1
  if (/^\(.*\)$/.test(s)) { signo = -1; s = s.slice(1, -1) }
  s = s.replace(/\b(ARS|USD|U\$S|AR\$)\b/gi, '').replace(/[$\s\u00a0]/g, '')
  if (s.startsWith('-')) { signo = -signo; s = s.slice(1) } else if (s.startsWith('+')) s = s.slice(1)
  if (s.endsWith('-')) { signo = -signo; s = s.slice(0, -1) }
  if (!/^[0-9.,]+$/.test(s) || !/\d/.test(s)) return { valor: NaN, ambiguo: false }

  const comas = (s.match(/,/g) || []).length
  const puntos = (s.match(/\./g) || []).length
  let decimal = null                       // el carácter que hace de separador decimal (o null)
  let ambiguo = false

  if (formato === 'coma') decimal = ','
  else if (formato === 'punto') decimal = '.'
  else if (comas && puntos) decimal = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.'
  else if (comas > 1) decimal = null       // «1,234,567»: solo miles
  else if (puntos > 1) decimal = null
  else if (comas === 1 || puntos === 1) {
    const sep = comas ? ',' : '.'
    const [ent, dec] = s.split(sep)
    // Un punto con grupos de 3 («1.234») se toma como miles y se avisa; una coma sola es siempre decimal («1,234» = uno con 234 milésimas),
    // porque en el taller la coma se usa para decimales y los miles se separan con punto.
    if (sep === '.' && dec.length === 3 && ent.length >= 1 && ent.length <= 3 && ent !== '0') { decimal = null; ambiguo = true }
    else decimal = sep
  }

  let ent = s, dec = ''
  if (decimal && s.includes(decimal)) {
    const i = s.lastIndexOf(decimal)
    ent = s.slice(0, i); dec = s.slice(i + 1)
    if (dec.includes(',') || dec.includes('.')) return { valor: NaN, ambiguo: false }
  }
  // La parte entera, si lleva separadores, tiene que ser de miles bien armados: 1.234.567 (un solo tipo, grupos de 3).
  if (/[.,]/.test(ent) && !/^\d{1,3}([.,]\d{3})+$/.test(ent)) return { valor: NaN, ambiguo: false }
  if (/\./.test(ent) && /,/.test(ent)) return { valor: NaN, ambiguo: false }
  ent = ent.replace(/[.,]/g, '')
  if (ent === '' && dec === '') return { valor: NaN, ambiguo: false }
  const n = Number(`${ent || '0'}${dec ? '.' + dec : ''}`)
  return { valor: Number.isFinite(n) ? signo * n : NaN, ambiguo }
}

export const parseNumero = (texto, formato = 'auto') => analizarNumero(texto, formato).valor
