// Lectura de los PDF "Tiempo de reparación estándar" (lista de operaciones SRT del fabricante).
// Cada operación es: código de 4 grupos ("50 60 10 100") + descripción (puede seguir en la línea de abajo)
// + columnas de tiempos, donde los "()" son celdas vacías y el número suelto es el tiempo en UT.
// Los títulos de grupo tienen solo 2 o 3 grupos de código ("50 60 10 RADIADOR") y sirven de "grupo".

const RE_OP = /^(\d{2})\s+(\d{2})\s+(\d{2})\s+(\d{3})\s+(.*)$/
const RE_TITULO = /^(\d{2})\s+(\d{2})(?:\s+(\d{2}))?\s+(?!\d{3}\b)(\D.*)$/
const RE_NUM = /^\d+(?:[.,]\d+)?$/

// Los PDF traen íconos de una fuente especial (caracteres privados) entre las columnas: se descartan.
const limpiar = (s) => String(s || '').replace(/[\uE000-\uF8FF]/g, ' ').replace(/\s+/g, ' ').trim()

// Arma las líneas de texto a partir de los trozos que entrega pdf.js (cada uno con su posición).
export function lineasDeTrozos(trozos) {
  const filas = []
  for (const t of trozos) {
    const txt = t.str
    if (!txt || !txt.trim()) continue
    const y = t.y
    let fila = filas.find(f => Math.abs(f.y - y) <= 3)
    if (!fila) { fila = { y, partes: [] }; filas.push(fila) }
    fila.partes.push({ x: t.x, txt })
  }
  filas.sort((a, b) => b.y - a.y)
  return filas.map(f => f.partes.sort((a, b) => a.x - b.x).map(p => p.txt).join(' '))
}

// El tiempo es el número que está entre dos celdas vacías: "() 25 ()". Los números de la descripción
// ("D-M 1 SOPORTE") no cumplen eso. El resto del texto, sin los "()", es la descripción (incluida la condición de abajo).
const RE_TIEMPO = /\(\)\s+(\d+(?:[.,]\d+)?)\s+\(\)/

function cerrar(op, filas, errores) {
  const texto = limpiar(op.texto)
  const m = RE_TIEMPO.exec(texto)
  if (!m) return errores.push({ linea: op.linea, error: `${op.codigo}: no se pudo leer el tiempo (UT).` })
  const desc = limpiar((texto.slice(0, m.index) + ' () ' + texto.slice(m.index + m[0].length)).replace(/\(\)/g, ' '))
  if (!desc) return errores.push({ linea: op.linea, error: `${op.codigo}: sin descripción.` })
  filas.push({ codigo: op.codigo, descripcion: desc, ut: Number(m[1].replace(',', '.')), ...(op.grupo ? { grupo: op.grupo } : {}) })
}

// Recibe las líneas de texto del PDF y devuelve { filas: [{codigo, descripcion, ut, grupo}], errores: [{linea, error}] }.
export function parsearPdfSrt(lineas) {
  const filas = []; const errores = []
  let titulos = {}
  let actual = null
  const grupoActual = () => [titulos[2], titulos[3]].filter(Boolean).join(' › ')
  const terminar = () => { if (actual) { cerrar(actual, filas, errores); actual = null } }
  lineas.forEach((cruda, n) => {
    const l = limpiar(cruda)
    if (!l) return
    const op = RE_OP.exec(l)
    if (op) {
      terminar()
      actual = { codigo: `${op[1]} ${op[2]} ${op[3]} ${op[4]}`, texto: op[5], linea: n + 1, grupo: grupoActual() }
      return
    }
    const tit = RE_TITULO.exec(l)
    if (tit) {
      terminar()
      const nombre = limpiar(tit[4].split('()')[0])
      if (tit[3]) titulos[3] = nombre; else titulos = { 2: nombre }
      return
    }
    if (actual) actual.texto += ' ' + l
  })
  terminar()
  return { filas, errores }
}

// Lee un PDF en el navegador (pdf.js se carga recién cuando se usa) y devuelve las líneas de texto.
export async function leerLineasPdf(archivo) {
  const pdfjs = await import('pdfjs-dist/build/pdf.min.mjs')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) }).promise
  const lineas = []
  for (let p = 1; p <= doc.numPages; p++) {
    const pagina = await doc.getPage(p)
    const contenido = await pagina.getTextContent()
    lineas.push(...lineasDeTrozos(contenido.items.map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5] }))))
  }
  return lineas
}
