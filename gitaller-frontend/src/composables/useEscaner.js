// Escucha lecturas de un lector de códigos de barras USB mientras el componente está montado y `activo` es verdadero.
// onEscaneo(codigo) se llama una vez por lectura. El código no queda escrito en el campo donde estuviera el cursor.
import { onMounted, onBeforeUnmount, unref } from 'vue'
import { crearDetector, sacarDeCampo } from '../utils/escaner'

export function useEscaner(onEscaneo, { activo = true, opciones } = {}) {
  const detector = crearDetector(opciones)
  const alTeclear = (ev) => {
    if (!unref(activo)) { detector.reiniciar(); return }
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.isComposing) return
    const r = detector.tecla(ev.key, ev.timeStamp || performance.now())
    if (!r?.escaneo) return
    ev.preventDefault(); ev.stopPropagation()
    sacarDeCampo(document.activeElement, r.escaneo)
    onEscaneo(r.escaneo)
  }
  onMounted(() => window.addEventListener('keydown', alTeclear, true))
  onBeforeUnmount(() => window.removeEventListener('keydown', alTeclear, true))
  return { reiniciar: () => detector.reiniciar() }
}
