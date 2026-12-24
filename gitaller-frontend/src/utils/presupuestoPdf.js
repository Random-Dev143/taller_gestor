// PDF del presupuesto: réplica exacta del modelo en Excel del taller (hoja MODELO): mismo encabezado, mismas líneas, colores,
// letras y proporciones. La hoja se imprime en A4 vertical, centrada, con márgenes de 0,7" a los costados y 0,75" arriba y abajo,
// ajustada al ancho: por eso todo se escala 0,902 respecto de las medidas de Excel (columnas A–E 93 px, F 78 px, G y H 94 px;
// filas de 15,75 pt; letra Calibri 12). Los renglones vacíos hasta completar los 22 del modelo se dibujan igual, en blanco.
// jsPDF se carga recién al generar (chunk aparte).
export const NOTA_POR_DEFECTO = 'CUALQUIER ANOMALÍA QUE SURJA DURANTE LA REPARACIÓN SERÁ COTIZADA POR SEPARADO.'

export const peso = (n) => '$' + new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0)
export const fechaAr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : '' }
const cant = (n) => String(Number(n)).replace('.', ',')

// ── Medidas del modelo ──
const PAGINA = { ancho: 595.28, alto: 841.89 }
const MARGEN_LADO = 0.7 * 72, MARGEN_ARRIBA = 0.75 * 72
const COLS_PX = [93, 93, 93, 93, 93, 78, 94, 94]                       // A..H
const ANCHO_UTIL = PAGINA.ancho - 2 * MARGEN_LADO
const SX = ANCHO_UTIL / COLS_PX.reduce((a, b) => a + b, 0)               // px de Excel -> pt del PDF
const K = ANCHO_UTIL / (COLS_PX.reduce((a, b) => a + b, 0) * 0.75)       // escala de letra y alto de filas (≈ 0,902)
const X0 = MARGEN_LADO
const XC = COLS_PX.reduce((acc, w) => { acc.push(acc[acc.length - 1] + w * SX); return acc }, [X0])   // XC[i] = inicio de la columna i
const FILA = 15.75 * K, LINEA = 15 * K, TRAZO = 0.4        // línea fina de 1 punto de Excel (la hoja la dibuja de 1 px)
const CELESTE = [204, 255, 255], AZUL_TOTAL = [220, 230, 241], AZUL_TITULO = [0, 51, 102]
const TAM = 12 * K
const RENGLONES = 22
const AJUSTE_PARRAFO = -0.4

export async function generarPresupuestoPdf(p, { taller = '', localidad = '' } = {}) {
  const [lib, fuentes] = await Promise.all([import('jspdf'), import('./fuentePresupuesto.js')])
  const jsPDF = lib.jsPDF || lib.default
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.addFileToVFS('Carlito-Regular.ttf', fuentes.carlitoRegular); doc.addFont('Carlito-Regular.ttf', 'Calibri', 'normal')
  doc.addFileToVFS('Carlito-Bold.ttf', fuentes.carlitoBold); doc.addFont('Carlito-Bold.ttf', 'Calibri', 'bold')
  doc.setLineWidth(TRAZO)

  const letra = (fam, estilo, tam) => { doc.setFont(fam, estilo); doc.setFontSize(tam) }
  const ancho = (c0, c1) => XC[c1 + 1] - XC[c0]
  const medir = (t) => doc.getTextWidth(t)
  const lineasDe = (t, w) => doc.splitTextToSize(String(t ?? ''), w)
  // Una celda (o combinada de la columna c0 a la c1): relleno opcional y borde fino en los cuatro lados.
  const caja = (c0, c1, y, h, relleno) => {
    const x = XC[c0], w = ancho(c0, c1)
    if (relleno) { doc.setFillColor(...relleno); doc.rect(x, y, w, h, 'F') }
    doc.setDrawColor(0, 0, 0); doc.rect(x, y, w, h, 'S')
  }
  // Texto dentro de una celda: alineación horizontal y vertical como en Excel (sin vertical definida = abajo).
  const texto = (t, c0, c1, y, h, { align = 'left', valign = 'bottom', color = [0, 0, 0] } = {}) => {
    if (t === '' || t == null) return
    const x = XC[c0], w = ancho(c0, c1), pad = 2.2 * K, tam = doc.getFontSize()
    const base = valign === 'center' ? y + h / 2 + tam * 0.32 : valign === 'top' ? y + tam * 0.9 : y + h - tam * 0.27
    doc.setTextColor(...color)
    const px = align === 'center' ? x + w / 2 : align === 'right' ? x + w - pad : x + pad
    doc.text(String(t), px, base, { align })
  }
  const parrafo = (lineas, c0, c1, y, { align = 'left', valign = 'top' } = {}) => {
    const w = ancho(c0, c1), alto = lineas.length * LINEA
    lineas.forEach((l, i) => {
      const base = y + (valign === 'top' ? 0 : 0) + i * LINEA + doc.getFontSize() * 0.95 + 0.4
      const px = align === 'center' ? XC[c0] + w / 2 : XC[c0] + 2.2 * K
      doc.setTextColor(0, 0, 0); doc.text(l, px, base, { align })
    })
    return alto
  }

  let y = MARGEN_ARRIBA
  const fondo = PAGINA.alto - MARGEN_ARRIBA

  // 1 · Nombre de la empresa
  const h1 = 81.75 * K
  caja(0, 7, y, h1)
  letra('times', 'bold', 30 * K)
  texto(taller || 'Presupuesto', 0, 7, y, h1, { align: 'center', valign: 'center', color: AZUL_TITULO })
  y += h1

  // 2 · Localidad
  caja(0, 7, y, FILA); letra('Calibri', 'bold', TAM); texto(localidad, 0, 7, y, FILA, { align: 'center' }); y += FILA

  // 3 · Título y número
  caja(0, 5, y, FILA, CELESTE); caja(6, 7, y, FILA, CELESTE)       // «N°» y el número: un solo cuadro
  letra('Calibri', 'bold', TAM)
  texto('PRESUPUESTO', 0, 5, y, FILA, { align: 'center' }); texto('N°', 6, 6, y, FILA, { align: 'right' }); texto(p.codigo || '', 7, 7, y, FILA, { valign: 'center' })
  y += FILA

  // 4 · Cliente y fecha
  caja(0, 5, y, FILA); caja(6, 7, y, FILA)       // el cliente en un solo cuadro; «Fecha:» y la fecha, otro solo
  let cli = `${p.cliente || ''} - CUIT: ${p.cuit || ''}`
  letra('Calibri', 'bold', TAM)
  const maxCli = ancho(0, 5) - 4 * K
  if (medir(cli) > maxCli) letra('Calibri', 'bold', Math.max(7, TAM * maxCli / medir(cli)))
  texto(cli, 0, 5, y, FILA)
  letra('Calibri', 'bold', TAM)
  texto('Fecha:', 6, 6, y, FILA, { align: 'right' }); texto(fechaAr(p.fecha), 7, 7, y, FILA, { align: 'right', valign: 'center' })
  y += FILA

  // 5 · Domicilio, contacto, teléfono, unidad, chasis y dominio (todo en un párrafo, como el modelo)
  const datos = `Domicilio: ${p.domicilio || ''} -Contacto: ${p.contacto_nombre || ''}  - Tel: ${p.telefono || ''} - Unidad: ${p.unidad || ''} - Chasis: ${p.chasis || ''} - Dominio: ${p.patente || ''}`
  letra('Calibri', 'bold', TAM)
  doc.setCharSpace(AJUSTE_PARRAFO)       // Excel corta los párrafos largos un poco más tarde que la métrica pura de la letra
  const l5 = lineasDe(datos, ancho(0, 7) - 1.5 * K)
  const h5 = Math.max(30 * K, l5.length * LINEA)
  caja(0, 7, y, h5); parrafo(l5, 0, 7, y); doc.setCharSpace(0); y += h5

  // 6 · Descripción del trabajo
  letra('Calibri', 'normal', TAM)
  const l6 = lineasDe(p.descripcion || '', ancho(1, 7) - 4.4 * K)
  const h6 = Math.max(FILA, l6.length * LINEA)
  caja(0, 0, y, h6); caja(1, 7, y, h6)
  letra('Calibri', 'bold', TAM); texto('Descripción:', 0, 0, y, h6, { valign: 'center' })
  letra('Calibri', 'normal', TAM); parrafo(l6, 1, 7, y)
  y += h6

  // 7 · Condición de venta e Ingresos Brutos
  caja(0, 1, y, FILA); caja(2, 2, y, FILA); caja(3, 3, y, FILA); caja(4, 4, y, FILA); caja(5, 7, y, FILA)
  letra('Calibri', 'bold', TAM)
  texto('Cond. de Vta.: Contado', 0, 1, y, FILA); texto(p.cond_venta === 'contado' ? 'X' : '', 2, 2, y, FILA)
  texto('Cta.Cte.', 3, 3, y, FILA)
  letra('times', 'normal', TAM); texto(p.cond_venta === 'cta_cte' ? 'X' : '', 4, 4, y, FILA)
  letra('Calibri', 'bold', TAM); texto(`Ing. Brutos: ${p.ing_brutos || ''}`, 5, 7, y, FILA)
  y += FILA

  // 8 · Encabezado de los renglones
  const encabezado = () => {
    caja(0, 0, y, FILA, CELESTE); caja(1, 5, y, FILA, CELESTE); caja(6, 6, y, FILA, CELESTE); caja(7, 7, y, FILA, CELESTE)
    letra('Calibri', 'bold', TAM)
    texto('CANTIDAD', 0, 0, y, FILA, { align: 'center' }); texto('DETALLE', 1, 5, y, FILA, { align: 'center' })
    texto('P.UNIT.', 6, 6, y, FILA, { align: 'center' }); texto('IMPORTE', 7, 7, y, FILA, { align: 'center', valign: 'center' })
    y += FILA
  }
  encabezado()

  // Renglones: los reales y, hasta completar los 22 del modelo, los renglones vacíos (con sus líneas).
  const items = p.items || []
  const total = Math.max(RENGLONES, items.length)
  const reservaPie = 3 * FILA + LINEA          // nota (2 líneas) + total + validez
  for (let i = 0; i < total; i++) {
    const it = items[i]
    letra('Calibri', 'bold', TAM)
    const lin = it ? lineasDe(it.detalle || '', ancho(1, 5) - 4.4 * K) : ['']
    const h = Math.max(FILA, lin.length * LINEA)
    if (y + h + reservaPie > fondo && i >= RENGLONES) { doc.addPage(); doc.setLineWidth(TRAZO); y = MARGEN_ARRIBA; encabezado(); letra('Calibri', 'bold', TAM) }
    caja(0, 0, y, h); caja(1, 5, y, h); caja(6, 6, y, h); caja(7, 7, y, h)
    if (it) {
      texto(cant(it.cantidad), 0, 0, y, h, { align: 'center', valign: 'center' })
      const base = y + (h - lin.length * LINEA) / 2
      parrafo(lin, 1, 5, base)
      texto(peso(it.precio_unitario), 6, 6, y, h, { align: 'right', valign: 'center' })
      texto(peso(it.importe), 7, 7, y, h, { align: 'right', valign: 'center' })
    }
    y += h
  }

  // Nota (con "NOTA:" subrayado) y aviso de impuestos
  if (y + reservaPie > fondo) { doc.addPage(); doc.setLineWidth(TRAZO); y = MARGEN_ARRIBA }
  letra('Calibri', 'bold', TAM)
  const notaTxt = (p.nota && p.nota.trim()) || NOTA_POR_DEFECTO
  const anchoNota = ancho(0, 7) - 4.4 * K, anchoNotaTit = medir('NOTA: ')
  const resto = doc.splitTextToSize(notaTxt, anchoNota - anchoNotaTit)
  const lNota = [resto[0] || '', ...doc.splitTextToSize(resto.slice(1).join(' '), anchoNota)].filter((l, i) => i === 0 || l)
  const h31 = (lNota.length + 1) * LINEA
  caja(0, 7, y, h31)
  doc.setTextColor(0, 0, 0)
  const xNota = XC[0] + 2.2 * K, b0 = y + doc.getFontSize() * 0.95 + 0.4
  doc.text('NOTA:', xNota, b0)
  doc.setLineWidth(0.5); doc.line(xNota, b0 + 1.2, xNota + medir('NOTA:'), b0 + 1.2); doc.setLineWidth(TRAZO)
  lNota.forEach((l, i) => doc.text(l, i === 0 ? xNota + anchoNotaTit : xNota, b0 + i * LINEA))
  doc.text('LOS PRECIOS REPRESENTADOS NO INCLUYEN IMPUESTOS.', XC[0] + ancho(0, 7) / 2, b0 + lNota.length * LINEA, { align: 'center' })
  y += h31

  // Importe total
  caja(0, 6, y, FILA, AZUL_TOTAL); caja(7, 7, y, FILA, AZUL_TOTAL)
  letra('helvetica', 'bold', TAM); texto('IMPORTE TOTAL + IMPUESTOS', 0, 6, y, FILA, { valign: 'center' })
  letra('Calibri', 'normal', TAM); texto(peso(p.monto_total), 7, 7, y, FILA, { align: 'center', valign: 'center' })
  y += FILA

  // Validez
  caja(0, 5, y, FILA); caja(6, 6, y, FILA); caja(7, 7, y, FILA)
  letra('helvetica', 'normal', 11 * K); texto('ESTE PRESUPUESTO ES VÁLIDO HASTA', 0, 5, y, FILA, { valign: 'center' })
  texto(fechaAr(p.valido_hasta), 7, 7, y, FILA, { align: 'right', valign: 'center' })

  return doc.output('blob')
}
