// Recibo interno de cobranza (no fiscal). jsPDF se carga recién al generar.
import { plata, fechaCorta, MEDIO_TXT } from './finanzasFmt'

export async function generarReciboPdf(c, { emisor = {} } = {}) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth(); const M = 14; let y = 16
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16)
  doc.text(emisor.razon_social || 'Recibo', W / 2, y, { align: 'center' }); y += 8
  doc.setFontSize(13); doc.text('RECIBO DE COBRANZA', W / 2, y, { align: 'center' })
  doc.setFontSize(11); doc.text(`N° ${c.numero_mostrar}`, W - M, y, { align: 'right' }); y += 3
  doc.setLineWidth(0.4); doc.line(M, y, W - M, y); y += 6
  doc.setFontSize(10); doc.setFont('helvetica', 'normal')
  doc.text('Documento interno, no válido como factura.', M, y); y += 6
  doc.setFont('helvetica', 'bold'); doc.text(`Recibimos de: ${c.cliente_nombre}`, M, y)
  doc.text(`Fecha: ${fechaCorta(c.fecha)}`, W - M, y, { align: 'right' }); y += 5.5
  doc.setFont('helvetica', 'normal')
  doc.text(`Medio: ${MEDIO_TXT[c.medio] || c.medio}${c.referencia ? ` · ${c.referencia}` : ''}`, M, y); y += 6
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(`Importe: ${plata(c.importe)}`, M, y); y += 7
  doc.setFontSize(10)
  const filas = (c.imputaciones || []).filter((i) => !i.anulada).map((i) => [
    `${i.tipo} ${i.numero_texto || (i.numero ? `${String(i.pto_vta).padStart(4, '0')}-${String(i.numero).padStart(8, '0')}` : '')}`.trim(), fechaCorta(i.fecha), plata(i.importe)])
  if (filas.length) autoTable(doc, { startY: y, head: [['Comprobante cancelado', 'Fecha', 'Importe']], body: filas, theme: 'grid', styles: { fontSize: 9 }, columnStyles: { 2: { halign: 'right' } }, margin: { left: M, right: M } })
  y = (doc.lastAutoTable?.finalY || y) + 6
  if (c.a_cuenta > 0) { doc.setFont('helvetica', 'normal'); doc.text(`Queda a cuenta (saldo a favor): ${plata(c.a_cuenta)}`, M, y); y += 6 }
  if (c.observaciones) { doc.text(doc.splitTextToSize(`Observaciones: ${c.observaciones}`, W - 2 * M), M, y) }
  doc.save(`Recibo_${c.numero_mostrar}.pdf`)
}
