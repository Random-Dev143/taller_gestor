// Detector de lectores de código de barras USB (los que "escriben" el código como un teclado y terminan con Enter).
// Un lector manda los caracteres con muy pocos milisegundos entre sí; una persona tipea bastante más lento. Se considera una
// lectura cuando llegan al menos `minLargo` caracteres seguidos, cada uno a menos de `maxMs` del anterior, y después un Enter
// (o Tab). Lógica pura, sin DOM: el composable useEscaner la conecta al teclado.
export const OPCIONES = { minLargo: 4, maxMs: 60 }

export function crearDetector(opciones = {}) {
  const { minLargo, maxMs } = { ...OPCIONES, ...opciones }
  let buffer = ''
  let ultimo = 0
  const reiniciar = () => { buffer = ''; ultimo = 0 }
  return {
    // Procesa una tecla. Devuelve { escaneo: 'CODIGO' } cuando la ráfaga termina en Enter/Tab y parece un lector;
    // { parte: true } si la tecla podría ser parte de una lectura en curso; o null.
    tecla(key, ahora) {
      if (key === 'Enter' || key === 'Tab') {
        const ok = buffer.length >= minLargo
        const codigo = buffer
        reiniciar()
        return ok ? { escaneo: codigo } : null
      }
      if (typeof key !== 'string' || key.length !== 1) return null            // Shift, flechas, etc.: no cortan la ráfaga
      if (buffer && ahora - ultimo > maxMs) buffer = ''                       // pausa larga: era una persona
      buffer += key
      ultimo = ahora
      return { parte: true }
    },
    reiniciar,
    get buffer() { return buffer }
  }
}

// Si la lectura cayó dentro de un campo de texto, ya escribió el código ahí: lo saca (y avisa al v-model).
export function sacarDeCampo(el, codigo) {
  if (!el || !('value' in el) || typeof el.value !== 'string') return false
  if (!el.value.endsWith(codigo)) return false
  el.value = el.value.slice(0, el.value.length - codigo.length)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}
