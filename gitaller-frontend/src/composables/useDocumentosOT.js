import { useApi } from './useApi'
import { useToast, errMsg } from './useToast'
import { usePdfOutput } from './usePdfOutput'
import { armarDocumentoPDF } from '../utils/pdfDocumentosOT'
import { parseUtc } from '../utils/fechas'

// Fase 2: OT de ingreso (con dorso), Orden de Cierre y Anexo de garantía. Cada impresión queda registrada en el servidor (copia n.° y sello).
export function useDocumentosOT() {
  const { fetchJSON } = useApi()
  const toast = useToast()
  const { previsualizarPDF } = usePdfOutput()

  // vista = true: se ve el documento sin sumar una copia impresa. firma: la firma del cliente para dibujarla en el recuadro.
  const armar = async (ot, tipo, { vista = false, firma = null } = {}) => {
    const datos = await fetchJSON(`/cumplimiento/os/${encodeURIComponent(ot)}/documento/${tipo}${vista ? '?vista=1' : ''}`)
    if (vista) datos.impresion.codigo_qr = `GIT|${ot}|${tipo}|${String(datos.impresion.hash).slice(0, 12)}`
    if (firma) datos.firma = firma
    return armarDocumentoPDF(datos)
  }
  const firmaDe = async (ot, tipo) => {
    const f = await fetchJSON(`/firmas/ot/${encodeURIComponent(ot)}/${tipo}/firma`)
    const d = parseUtc(f.fecha)
    return { ...f, fecha: d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) : '' }
  }
  const ver = async (ot, tipo, { firmado = false } = {}) => {
    try {
      const { blob, nombre } = await armar(ot, tipo, { vista: true, firma: firmado ? await firmaDe(ot, tipo) : null })
      await previsualizarPDF(blob, firmado ? nombre.replace('.pdf', ' (firmado).pdf') : nombre)
      return true
    } catch (e) { toast.error(`No se pudo generar el documento: ${errMsg(e)}`); return false }
  }
  const imprimir = async (ot, tipo) => {
    try { const { blob, nombre } = await armar(ot, tipo); await previsualizarPDF(blob, nombre); return true }
    catch (e) { toast.error(`No se pudo generar el documento: ${errMsg(e)}`); return false }
  }
  return { armar, imprimir, ver, firmaDe }
}
