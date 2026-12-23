// Impresión de etiquetas de repuestos / ubicaciones: PDF (se abre para imprimir o se guarda) o ZPL (archivo para la térmica).
// El formato (tamaño, dpi, campos) se guarda en el servidor, así lo comparten todas las PCs.
import { ref } from 'vue'
import { useApi } from './useApi'
import { useToast, errMsg } from './useToast'
import { usePdfOutput } from './usePdfOutput'
import { CONFIG_DEFECTO, unirConfig, pdfEtiquetas, zplEtiquetas } from '../utils/etiquetas'
import { nombreArchivo } from '../utils/exportar'

const config = ref(unirConfig(CONFIG_DEFECTO))
let cargada = false

export function useEtiquetas() {
  const { fetchJSON } = useApi()
  const toast = useToast()
  const { previsualizarPDF, descargarPDF, isTauri } = usePdfOutput()

  const cargarConfig = async (forzar = false) => {
    if (cargada && !forzar) return config.value
    try { config.value = unirConfig(await fetchJSON('/repuestos/config-etiquetas')); cargada = true } catch (e) { /* queda el formato por defecto */ }
    return config.value
  }
  const guardarConfig = async (nueva) => {
    config.value = unirConfig(await fetchJSON('/repuestos/config-etiquetas', { method: 'PUT', body: JSON.stringify(nueva) }))
    cargada = true
    return config.value
  }

  // Guarda un archivo de texto (ZPL). En el navegador baja directo; en la app de escritorio pide dónde guardarlo.
  const descargarTexto = async (texto, nombre, extension, etiquetaFiltro) => {
    const blob = new Blob([texto], { type: 'text/plain;charset=utf-8' })
    if (isTauri()) {
      try {
        const { save } = await import('@tauri-apps/plugin-dialog')
        const { writeFile } = await import('@tauri-apps/plugin-fs')
        const destino = await save({ defaultPath: nombre, filters: [{ name: etiquetaFiltro, extensions: [extension] }] })
        if (!destino) return
        await writeFile(destino, new Uint8Array(await blob.arrayBuffer()))
        toast.success('Archivo guardado.')
      } catch (e) { toast.error('No se pudo guardar el archivo: ' + errMsg(e)) }
      return
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = nombre
    document.body.appendChild(a); a.click(); document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  // salida: 'pdf' (se abre para imprimir) | 'pdf-descargar' | 'zpl'
  const imprimir = async (items, cfg = config.value, salida = cfg.salida) => {
    const nombre = nombreArchivo('etiquetas')
    try {
      if (salida === 'zpl') return await descargarTexto(zplEtiquetas(items, cfg), `${nombre}.zpl`, 'zpl', 'ZPL')
      const blob = await pdfEtiquetas(items, cfg)
      if (salida === 'pdf-descargar') return await descargarPDF(blob, `${nombre}.pdf`)
      return await previsualizarPDF(blob, `${nombre}.pdf`)
    } catch (e) { toast.error(errMsg(e)) }
  }

  return { config, cargarConfig, guardarConfig, imprimir }
}
