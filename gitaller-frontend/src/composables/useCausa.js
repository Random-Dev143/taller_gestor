import { reactive } from 'vue'

// Pedido de causa (Fase 1): cuando el servidor responde 428 porque la OT ya fue controlada,
// se muestra un cuadro para escribir por qué se modifica y el pedido se repite con esa causa.
const estado = reactive({ abierto: false, mensaje: '', ot: '', resolver: null })

// Una misma modificación suele ser varios pedidos seguidos (p. ej. el informe del mecánico: causa de la OT, aporte y cierre de su parte).
// La causa escrita vale para esa OT durante unos minutos, así que se pregunta una sola vez.
const VIGENCIA_MS = 2 * 60 * 1000
const recientes = new Map()
export const causaReciente = (ot, ahora = Date.now()) => {
  const c = recientes.get(String(ot || ''))
  if (c && ahora - c.en < VIGENCIA_MS) return c.causa
  recientes.delete(String(ot || ''))
  return null
}
export const recordarCausa = (ot, causa, ahora = Date.now()) => { if (ot && causa) recientes.set(String(ot), { causa, en: ahora }) }
export const olvidarCausas = () => recientes.clear()

// Los pedidos que llegan con un cuadro abierto esperan su turno (antes se cancelaban sin avisar).
const espera = []
const abrirSiguiente = () => {
  while (!estado.abierto && espera.length) {
    const { mensaje, ot, resolve } = espera.shift()
    const ya = causaReciente(ot)   // mientras esperaba, otro pedido de la misma OT pudo haberla escrito
    if (ya) { resolve(ya); continue }
    estado.mensaje = mensaje
    estado.ot = ot
    estado.resolver = (valor) => { recordarCausa(ot, valor); resolve(valor) }
    estado.abierto = true
  }
}
export function pedirCausa(mensaje = '', ot = '') {
  const reciente = causaReciente(ot)
  if (reciente) return Promise.resolve(reciente)
  return new Promise((resolve) => { espera.push({ mensaje, ot, resolve }); abrirSiguiente() })
}

export function cerrarCausa(valor) {
  const r = estado.resolver
  estado.abierto = false
  estado.resolver = null
  if (r) r(valor)
  abrirSiguiente()
}

export const useCausa = () => estado

// Los encabezados HTTP no admiten cualquier carácter: se codifica y el servidor lo decodifica.
export const codificarCausa = (t) => encodeURIComponent(String(t || '').trim())
