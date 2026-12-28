// Las listas recargan sus filas después de guardar algo (una factura, un control, una entrega…) y el navegador suele mandar la
// página arriba o a otro lado: había que volver a buscar dónde se estaba mirando. Esto lo evita en TODAS las listas: cuando se
// hace un cambio (POST/PUT/PATCH/DELETE) se recuerda la posición del scroll y, mientras la pantalla se vuelve a dibujar con los
// datos nuevos, se la mantiene. Si la persona mueve el scroll a mano, o cambia de pantalla, se deja de intervenir.
const VENTANA_MS = 2000      // cuánto se vigila después de la respuesta (cubre la recarga de la lista)
const PASO_MS = 60
const TOLERANCIA = 24         // px de diferencia que se consideran "se movió solo"

let vigilia = null            // { y, ruta, hasta, timer }
let tocoElUsuario = false

const marcarUsuario = () => { tocoElUsuario = true; detener() }
const detener = () => { if (vigilia) { clearTimeout(vigilia.timer); vigilia = null } }

if (typeof window !== 'undefined') {
  for (const ev of ['wheel', 'touchmove', 'keydown']) window.addEventListener(ev, marcarUsuario, { passive: true })
  // arrastrar la barra de scroll: el mousedown cae en el documento, no en un elemento de la página
  window.addEventListener('mousedown', (e) => { if (e.clientX >= document.documentElement.clientWidth) marcarUsuario() }, { passive: true })
}

export const posicionActual = () => (typeof window === 'undefined' ? 0 : window.scrollY || document.documentElement.scrollTop || 0)

// `y` = posición al empezar el pedido de cambio. Se llama al terminar el pedido con éxito.
export const conservarScroll = (y) => {
  if (typeof window === 'undefined' || !(y > TOLERANCIA)) return
  detener()
  tocoElUsuario = false
  vigilia = { y, ruta: location.pathname + location.search.replace(/[?&]?(ot|q)=[^&]*/g, ''), hasta: Date.now() + VENTANA_MS, timer: null }
  const paso = () => {
    if (!vigilia) return
    if (tocoElUsuario || Date.now() > vigilia.hasta || location.pathname !== vigilia.ruta.split('?')[0]) return detener()
    if (posicionActual() < vigilia.y - TOLERANCIA) window.scrollTo({ top: vigilia.y, behavior: 'instant' })
    vigilia.timer = setTimeout(paso, PASO_MS)
  }
  vigilia.timer = setTimeout(paso, PASO_MS)
}
