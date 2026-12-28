import { useApi } from './useApi'
import { useToast, errMsg } from './useToast'
import { usePdfOutput } from './usePdfOutput'
import { armarDocumentoPDF } from '../utils/pdfDocumentosOT'

// Fase 2: OT de ingreso (con dorso), Orden de Cierre y Anexo de garantía. Cada impresión queda registrada en el servidor (copia n.° y sello).
export function useDocumentosOT() {
  const { fetchJSON } = useApi()
  const toast = useToast()
  const { previsualizarPDF } = usePdfOutput()

  const armar = async (ot, tipo) => {
    const datos = await fetchJSON(`/cumplimiento/os/${encodeURIComponent(ot)}/documento/${tipo}`)
    return armarDocumentoPDF(datos)
  }
  const imprimir = async (ot, tipo) => {
    try { const { blob, nombre } = await armar(ot, tipo); await previsualizarPDF(blob, nombre); return true }
    catch (e) { toast.error(`No se pudo generar el documento: ${errMsg(e)}`); return false }
  }
  return { armar, imprimir }
}
