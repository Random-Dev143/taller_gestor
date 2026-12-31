// Descarga de listas e informes en Excel o PDF. El Excel lo arma el servidor (exceljs) y el PDF
// se arma acá con jsPDF + autoTable; ambos se guardan igual que el resto de la app (navegador o Tauri).
import { useApi } from './useApi'
import { useToast, errMsg } from './useToast'
import { useXlsxOutput } from './useXlsxOutput'
import { usePdfOutput } from './usePdfOutput'
import { useConfigStore } from '../stores/useConfigStore'
import { hojaAExcel, hojaAPdf, nombreArchivo, orientacionPara } from '../utils/exportar'

export function useExportar() {
  const { API_BASE, getToken } = useApi()
  const toast = useToast()
  const { descargarXLSX } = useXlsxOutput()
  const { descargarPDF } = usePdfOutput()
  const configStore = useConfigStore()

  const exportarExcel = async ({ titulo, subtitulo, nombre, archivo, hojas }) => {
    const sinDatos = hojas.every(h => !h.filas.length)
    if (sinDatos) { toast.error('No hay filas para exportar.'); return false }
    const res = await fetch(`${API_BASE}/exportar/xlsx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ titulo, subtitulo, nombre: archivo || nombreArchivo(nombre || titulo), hojas: hojas.map(hojaAExcel) })
    })
    if (!res.ok) {
      let msg = 'No se pudo armar la planilla.'
      try { msg = (await res.json()).error || msg } catch (_) { /* respuesta sin cuerpo */ }
      throw new Error(msg)
    }
    return descargarXLSX(await res.blob(), `${archivo || nombreArchivo(nombre || titulo)}.xlsx`)
  }

  const exportarPdf = async ({ titulo, subtitulo, nombre, archivo, hojas }) => {
    if (hojas.every(h => !h.filas.length)) { toast.error('No hay filas para exportar.'); return false }
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
    const doc = new jsPDF({ orientation: orientacionPara(hojas), unit: 'mm', format: 'a4' })
    const ancho = doc.internal.pageSize.getWidth()
    const taller = configStore.config?.nombre_taller || 'GITaller'
    const generado = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' })

    doc.setFontSize(15); doc.setFont('helvetica', 'bold'); doc.text(String(titulo || 'Informe'), 12, 16)
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(90)
    doc.text(`${taller} · Generado el ${generado}`, 12, 22)
    let y = 22
    if (subtitulo) { doc.text(String(subtitulo), 12, 27); y = 27 }
    doc.setTextColor(0)

    hojas.map(hojaAPdf).forEach((h, i) => {
      let inicio = y + 5
      if (hojas.length > 1 || i > 0) {
        if (i > 0) inicio = (doc.lastAutoTable?.finalY || y) + 10
        doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.text(h.nombre || `Tabla ${i + 1}`, 12, inicio); inicio += 2
      }
      autoTable(doc, {
        head: [h.cabecera], body: h.cuerpo, startY: inicio, margin: { left: 12, right: 12, bottom: 14 },
        styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' },
        headStyles: { fillColor: [30, 58, 95], textColor: 255 },
        alternateRowStyles: { fillColor: [244, 246, 249] },
        columnStyles: Object.fromEntries(h.alineacion.map((a, j) => [j, { halign: a }])),
        didDrawPage: () => {
          doc.setFontSize(8); doc.setTextColor(120)
          doc.text(`Página ${doc.getNumberOfPages()}`, ancho - 12, doc.internal.pageSize.getHeight() - 6, { align: 'right' })
          doc.setTextColor(0)
        }
      })
    })
    return descargarPDF(doc.output('blob'), `${archivo || nombreArchivo(nombre || titulo)}.pdf`)
  }

  const exportar = async (formato, datos) => {
    try { return formato === 'pdf' ? await exportarPdf(datos) : await exportarExcel(datos) }
    catch (err) { toast.error(errMsg(err)); return false }
  }

  // Para listas paginadas: trae todas las páginas con los mismos filtros (el servidor da como máximo 100 por página).
  const todasLasPaginas = async (fetchJSON, ruta, params, { porPagina = 100, maxPaginas = 100 } = {}) => {
    const filas = []
    for (let page = 1; page <= maxPaginas; page++) {
      const q = new URLSearchParams(params); q.set('page', page); q.set('limit', porPagina)
      const r = await fetchJSON(`${ruta}?${q.toString()}`)
      filas.push(...(r.data || []))
      if (page >= (r.totalPages || 1)) break
    }
    return filas
  }

  return { exportar, exportarExcel, exportarPdf, todasLasPaginas }
}
