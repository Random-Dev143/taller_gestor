// Arma el PDF del presupuesto con el formato del taller (encabezado, datos del cliente y la unidad,
// renglones, nota, total sin IVA y validez). jsPDF se carga recién al generar (chunk aparte).
export const NOTA_POR_DEFECTO = 'CUALQUIER ANOMALÍA QUE SURJA DURANTE LA REPARACIÓN SERÁ COTIZADA POR SEPARADO.'

export const peso = (n) => '$' + new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0)
export const fechaAr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : '' }
const cant = (n) => String(Number(n)).replace('.', ',')

export async function generarPresupuestoPdf(p, { taller = '' } = {}) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth(), M = 14
  let y = 16

  doc.setFont('helvetica', 'bold'); doc.setFontSize(16)
  doc.text(taller || 'Presupuesto', W / 2, y, { align: 'center' })
  y += 9
  doc.setFontSize(13); doc.text('PRESUPUESTO', W / 2, y, { align: 'center' })
  doc.setFontSize(11); doc.text(`N° ${p.codigo}`, W - M, y, { align: 'right' })
  y += 3
  doc.setLineWidth(0.4); doc.line(M, y, W - M, y)
  y += 6

  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text(`${p.cliente}${p.cuit ? ` - CUIT: ${p.cuit}` : ''}`, M, y)
  doc.text(`Fecha: ${fechaAr(p.fecha)}`, W - M, y, { align: 'right' })
  y += 5.5
  doc.setFont('helvetica', 'normal')
  const l2 = [p.domicilio && `Domicilio: ${p.domicilio}`, p.contacto_nombre && `Contacto: ${p.contacto_nombre}`, p.telefono && `Tel: ${p.telefono}`,
    p.unidad && `Unidad: ${p.unidad}`, p.chasis && `Chasis: ${p.chasis}`].filter(Boolean).join(' - ')
  const lineas = doc.splitTextToSize(l2, W - 2 * M)
  doc.text(lineas, M, y); y += lineas.length * 4.8
  if (p.patente) { doc.text(`Dominio: ${p.patente}`, M, y); y += 5 }
  if (p.descripcion) {
    const d = doc.splitTextToSize(`Descripción: ${p.descripcion}`, W - 2 * M)
    doc.text(d, M, y); y += d.length * 4.8
  }
  doc.text(`Cond. de Vta.:   Contado ${p.cond_venta === 'contado' ? '[X]' : '[  ]'}     Cta.Cte. ${p.cond_venta === 'cta_cte' ? '[X]' : '[  ]'}     Ing. Brutos: ${p.ing_brutos || ''}`, M, y)
  y += 3

  autoTable(doc, {
    startY: y,
    head: [['CANTIDAD', 'DETALLE', 'P.UNIT.', 'IMPORTE']],
    body: p.items.map(i => [cant(i.cantidad), i.detalle, peso(i.precio_unitario), peso(i.importe)]),
    theme: 'plain',
    styles: { fontSize: 9.5, cellPadding: 1.6 },
    headStyles: { fontStyle: 'bold', lineWidth: { top: 0.3, bottom: 0.3 } },
    columnStyles: { 0: { halign: 'center', cellWidth: 24 }, 2: { halign: 'right', cellWidth: 32 }, 3: { halign: 'right', cellWidth: 34 } },
    margin: { left: M, right: M }
  })
  y = doc.lastAutoTable.finalY + 8
  if (y > 255) { doc.addPage(); y = 20 }

  doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
  const nota = doc.splitTextToSize(`NOTA: ${p.nota || NOTA_POR_DEFECTO}`, W - 2 * M)
  doc.text(nota, M, y); y += nota.length * 4.4
  doc.text('LOS PRECIOS REPRESENTADOS NO INCLUYEN IMPUESTOS.', M, y); y += 7
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11)
  doc.text('IMPORTE TOTAL', M, y); doc.text(peso(p.monto_total), W - M, y, { align: 'right' }); y += 6
  doc.setFontSize(9.5)
  if (p.valido_hasta) { doc.text('ESTE PRESUPUESTO ES VÁLIDO HASTA', M, y); doc.text(fechaAr(p.valido_hasta), W - M, y, { align: 'right' }) }
  return doc.output('blob')
}
