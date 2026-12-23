// Código de barras Code 128 (el que leen todos los escáneres USB y el que usan las etiquetas). Funciones puras, sin DOM.
// Devuelve la secuencia de "módulos": una cadena de 1 (barra) y 0 (espacio), lista para dibujar con rectángulos o para armar ZPL.
// Usa el subconjunto C (dos dígitos por símbolo, más corto) cuando el texto son solo dígitos y un número par; si no, el B (ASCII 32–126).

// Anchos (barra, espacio, barra, espacio, barra, espacio) de los 107 símbolos; el último (stop) tiene 7 elementos.
const ANCHOS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
]
const START_B = 104
const START_C = 105
const CAMBIO_C = 99
const STOP = 106

// Cadena de módulos de un símbolo (alterna barra/espacio empezando por barra).
export function modulosDe(valor) {
  const anchos = ANCHOS[valor]
  if (!anchos) throw new Error('Símbolo Code 128 inválido')
  let barra = true
  let s = ''
  for (const d of anchos) { s += (barra ? '1' : '0').repeat(Number(d)); barra = !barra }
  return s
}

// ¿Se puede codificar? (ASCII imprimible, hasta 80 caracteres)
export function codificable(texto) {
  const t = String(texto ?? '')
  return t.length > 0 && t.length <= 80 && /^[\x20-\x7e]+$/.test(t)
}

// Valores (símbolos) del código, con inicio y control, sin el stop.
export function simbolos(texto) {
  const t = String(texto ?? '')
  if (!codificable(t)) throw new Error('El texto no se puede codificar en Code 128 (solo caracteres ASCII, hasta 80).')
  const valores = []
  if (/^\d+$/.test(t) && t.length % 2 === 0) {
    valores.push(START_C)
    for (let i = 0; i < t.length; i += 2) valores.push(Number(t.slice(i, i + 2)))
  } else {
    valores.push(START_B)
    for (const ch of t) valores.push(ch.charCodeAt(0) - 32)
  }
  let suma = valores[0]
  for (let i = 1; i < valores.length; i++) suma += valores[i] * i
  valores.push(suma % 103)
  return valores
}

// Cadena de módulos completa (inicio + datos + control + stop). No incluye la zona de silencio.
export function code128(texto) {
  return [...simbolos(texto), STOP].map(modulosDe).join('')
}

// Tramos de barras: [{ x, w }] en módulos, para dibujarlas como rectángulos.
export function barras(texto) {
  const m = code128(texto)
  const out = []
  let i = 0
  while (i < m.length) {
    if (m[i] === '1') { let j = i; while (j < m.length && m[j] === '1') j++; out.push({ x: i, w: j - i }); i = j } else i++
  }
  return { barras: out, modulos: m.length }
}

// Para las pruebas: lee una cadena de módulos y devuelve el texto (o null si no es válida). Sirve para comprobar ida y vuelta.
export function decodificar(modulos) {
  const patron = new Map(ANCHOS.map((_, v) => [modulosDe(v), v]))
  const s = String(modulos)
  const valores = []
  let i = 0
  while (i + 11 <= s.length - 13 + 11) {
    const v = patron.get(s.slice(i, i + 11))
    if (v === undefined) break
    valores.push(v); i += 11
  }
  if (s.slice(i) !== modulosDe(STOP)) return null
  const control = valores.pop()
  let suma = valores[0]
  for (let k = 1; k < valores.length; k++) suma += valores[k] * k
  if (suma % 103 !== control) return null
  let texto = ''
  const modo = valores[0] === START_C ? 'C' : 'B'
  for (const v of valores.slice(1)) texto += modo === 'C' ? String(v).padStart(2, '0') : String.fromCharCode(v + 32)
  return texto
}
