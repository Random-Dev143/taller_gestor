// «Abrir ubicación»: muestra el archivo de un documento del legajo en el explorador de la PC (solo app de escritorio,
// y solo tiene sentido en la PC donde está la carpeta de documentos).
import { useApi } from './useApi'
import { useToast, errMsg } from './useToast'
import { usePdfOutput } from './usePdfOutput'

// «Abrir ubicación» solo en la app de escritorio de la PC que hace de servidor (ahí está la carpeta de documentos).
export const esEscritorio = () => typeof window !== 'undefined' && window.__TAURI_INTERNALS__ !== undefined && localStorage.getItem('app_modo') === 'servidor'

export function useUbicacionDocumento() {
  const { fetchJSON, API_BASE, getToken } = useApi()
  const { descargarPDF } = usePdfOutput()
  const toast = useToast()
  const abrirUbicacion = async (d) => {
    try {
      const { ruta } = await fetchJSON(`/ot-documentos/item/${d.id}/ubicacion`)
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener')
      await revealItemInDir(ruta)
    } catch (e) { toast.error('No se pudo abrir la ubicación: ' + errMsg(e)) }
  }
  // Legajo completo (.zip) de una OT o de una unidad: sirve en cualquier PC.
  const descargarLegajo = async (ruta) => {
    try {
      const res = await fetch(`${API_BASE}${ruta}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo armar el legajo')
      const nombre = decodeURIComponent((res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'legajo.zip')
      await descargarPDF(await res.blob(), nombre, [{ name: 'Legajo (ZIP)', extensions: ['zip'] }])
    } catch (e) { toast.error(errMsg(e)) }
  }
  return { abrirUbicacion, descargarLegajo, esEscritorio }
}
