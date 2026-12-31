// Estado compartido del visor de PDF integrado de la app de escritorio (lo dibuja components/common/VisorPdf.vue).
import { reactive } from 'vue'

export const visorPdf = reactive({ abierto: false, url: '', nombre: '', blob: null })

export function abrirVisor(blob, nombre) {
  cerrarVisor()
  visorPdf.url = URL.createObjectURL(blob)
  visorPdf.nombre = nombre
  visorPdf.blob = blob
  visorPdf.abierto = true
}

export function cerrarVisor() {
  if (visorPdf.url) URL.revokeObjectURL(visorPdf.url)
  visorPdf.abierto = false
  visorPdf.url = ''
  visorPdf.nombre = ''
  visorPdf.blob = null
}
