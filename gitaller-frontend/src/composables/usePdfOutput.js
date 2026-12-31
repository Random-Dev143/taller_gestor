// Composable central para "mostrar" y "descargar" un PDF ya generado
// (como Blob), abstrayendo la diferencia entre navegador y la app de
// escritorio Tauri.
//
// Por qué hace falta:
// - En el navegador, `window.open(blobUrl, '_blank')` abre una pestaña
//   nueva con el PDF, y `<a download>` dispara la descarga nativa.
// - El webview de Tauri NO soporta pestañas nuevas (no hay multi-window
//   por defecto) y bloquea/ignora la navegación a blob: URLs y el flujo
//   de descarga del navegador. Ahí hay que escribir el archivo a disco
//   con el plugin de fs y abrirlo con el lector de PDF del sistema
//   (plugin opener), o dejar elegir dónde guardarlo (plugin dialog).
import { useToast, errMsg } from './useToast'
import { abrirVisor } from './visorPdf'

const isTauri = () =>
  typeof window !== 'undefined' && window.__TAURI_INTERNALS__ !== undefined

async function blobToUint8Array(blob) {
  const buffer = await blob.arrayBuffer()
  return new Uint8Array(buffer)
}

// Sanitiza el nombre de archivo: sin espacios raros ni caracteres que
// puedan romper una ruta de Windows.
function nombreSeguro(filename) {
  return (filename || 'documento.pdf').replace(/[\\/:*?"<>|]/g, '_')
}

export function usePdfOutput() {
  const toast = useToast()

  // Abrir con el programa de PDF del sistema: escribe un archivo temporal en la carpeta de caché de la app.
  const abrirConSistema = async (blob, filename = 'documento.pdf') => {
    const nombre = nombreSeguro(filename)
    {
      try {
        const { writeFile, mkdir, BaseDirectory } = await import('@tauri-apps/plugin-fs')
        const { openPath } = await import('@tauri-apps/plugin-opener')
        const { appCacheDir, join } = await import('@tauri-apps/api/path')

        await mkdir('pdf-preview', { baseDir: BaseDirectory.AppCache, recursive: true }).catch(() => {})

        const bytes = await blobToUint8Array(blob)
        await writeFile(`pdf-preview/${nombre}`, bytes, { baseDir: BaseDirectory.AppCache })

        const rutaCompleta = await join(await appCacheDir(), 'pdf-preview', nombre)
        await openPath(rutaCompleta)
      } catch (err) {
        toast.error('No se pudo abrir la previsualización: ' + errMsg(err))
      }
    }
  }

  // Previsualizar: en la app de escritorio se ve dentro de la propia app (visor integrado);
  // en el navegador (versión web) se abre en una pestaña nueva y, si el navegador la bloquea, se descarga.
  const previsualizarPDF = async (blob, filename = 'documento.pdf') => {
    const nombre = nombreSeguro(filename)
    if (isTauri()) { abrirVisor(blob, nombre); return }

    const blobUrl = URL.createObjectURL(blob)
    const ventana = window.open(blobUrl, '_blank')
    if (!ventana) {
      const a = document.createElement('a')
      a.href = blobUrl; a.download = nombre
      document.body.appendChild(a); a.click(); a.remove()
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
  }

  // Descargar: en navegador dispara la descarga estándar. En Tauri abre
  // el diálogo nativo "Guardar como" y escribe el archivo ahí.
  const descargarPDF = async (blob, filename = 'documento.pdf', filtros = [{ name: 'PDF', extensions: ['pdf'] }]) => {
    const nombre = nombreSeguro(filename)

    if (isTauri()) {
      try {
        const { save } = await import('@tauri-apps/plugin-dialog')
        const { writeFile } = await import('@tauri-apps/plugin-fs')

        const destino = await save({
          defaultPath: nombre,
          filters: filtros
        })
        if (!destino) return // el usuario canceló el diálogo

        const bytes = await blobToUint8Array(blob)
        await writeFile(destino, bytes)
        toast.success('Archivo guardado correctamente.')
      } catch (err) {
        toast.error('No se pudo guardar el archivo: ' + errMsg(err))
      }
      return
    }

    // Navegador: link temporal con atributo download.
    const blobUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = nombre
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000)
  }

  return { previsualizarPDF, descargarPDF, abrirConSistema, isTauri }
}
