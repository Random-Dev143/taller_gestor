import { reactive } from 'vue'

// Pedido de causa (Fase 1): cuando el servidor responde 428 porque la OT ya fue controlada,
// se muestra un cuadro para escribir por qué se modifica y el pedido se repite con esa causa.
const estado = reactive({ abierto: false, mensaje: '', ot: '', resolver: null })

export function pedirCausa(mensaje = '', ot = '') {
  return new Promise((resolve) => {
    // Si ya hay un pedido abierto, el nuevo espera su turno resolviendo null (se cancela).
    if (estado.abierto) return resolve(null)
    estado.mensaje = mensaje
    estado.ot = ot
    estado.resolver = resolve
    estado.abierto = true
  })
}

export function cerrarCausa(valor) {
  const r = estado.resolver
  estado.abierto = false
  estado.resolver = null
  if (r) r(valor)
}

export const useCausa = () => estado

// Los encabezados HTTP no admiten cualquier carácter: se codifica y el servidor lo decodifica.
export const codificarCausa = (t) => encodeURIComponent(String(t || '').trim())
