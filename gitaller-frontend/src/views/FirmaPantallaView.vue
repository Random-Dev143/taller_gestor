<script setup>
// Pantalla donde firma el cliente (PC o tablet del mostrador, en /firmar). Espera el pedido del asesor, muestra el documento y toma la firma.
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useApi } from '../composables/useApi'
import { useAuthStore } from '../stores/useAuthStore'
import { armarDocumentoPDF } from '../utils/pdfDocumentosOT'

const { fetchJSON, API_BASE, getToken } = useApi()
const auth = useAuthStore()
// Esta pantalla se identifica por nombre: viene en la dirección (?pantalla=Mostrador) o se elige la primera vez y queda recordada en el equipo.
const desdeUrl = new URLSearchParams(location.search).get('pantalla')
if (desdeUrl) localStorage.setItem('firma_pantalla_nombre', desdeUrl)
const pantalla = ref(localStorage.getItem('firma_pantalla_nombre') || '')
const lista = ref([])
const elegida = ref('')
const necesitaNombre = computed(() => !pantalla.value && lista.value.length >= 2)
const fijarNombre = () => { if (elegida.value) { pantalla.value = elegida.value; localStorage.setItem('firma_pantalla_nombre', elegida.value) } }
const cambiarNombre = () => { localStorage.removeItem('firma_pantalla_nombre'); pantalla.value = ''; elegida.value = '' }

const fase = ref('espera') // espera | firmando | enviando | gracias
const error = ref('')
const pedido = ref(null)
const cliente = ref('')
const urlPdf = ref('')
const aceptado = ref(false)
const nombre = ref('')
const dni = ref('')
const relacion = ref('titular')
const lienzo = ref(null)
const trazos = ref([])
let trazoActual = null
let timerPedido = null, timerToken = null, timerGracias = null

const tituloDoc = computed(() => (pedido.value && pedido.value.tipo === 'ingreso' ? 'Orden de trabajo de apertura' : 'Orden de cierre'))
const hayFirma = computed(() => trazos.value.reduce((a, t) => a + t.length, 0) >= 8)
const puedeEnviar = computed(() => aceptado.value && nombre.value.trim().length >= 3 && dni.value.replace(/\D/g, '').length >= 6 && hayFirma.value && fase.value === 'firmando')

const liberarPdf = () => { if (urlPdf.value) { URL.revokeObjectURL(urlPdf.value); urlPdf.value = '' } }
const limpiarTodo = () => { liberarPdf(); pedido.value = null; aceptado.value = false; nombre.value = ''; dni.value = ''; relacion.value = 'titular'; trazos.value = []; error.value = '' }

const buscarPedido = async () => {
  if (fase.value !== 'espera') return
  try {
    if (!lista.value.length) lista.value = (await fetchJSON('/firmas/config')).pantallas || []
    if (necesitaNombre.value) return
    const r = await fetchJSON(`/firmas/pantalla/pendiente?pantalla=${encodeURIComponent(pantalla.value)}`)
    if (!r.solicitud) return
    const d = await fetchJSON(`/firmas/pantalla/${r.solicitud.id}`)
    d.documento.impresion.codigo_qr = `GIT|${d.documento.ot}|${d.documento.tipo}|${d.documento.impresion.hash.slice(0, 12)}`
    const { blob } = await armarDocumentoPDF(d.documento)
    limpiarTodo()
    pedido.value = { ...d.solicitud, documento: d.documento }
    cliente.value = d.cliente
    urlPdf.value = URL.createObjectURL(blob) + '#toolbar=0&navpanes=0'
    fase.value = 'firmando'
    await nextTick(); prepararLienzo()
  } catch (e) { /* sin pedido o sin conexión: se vuelve a probar en unos segundos */ }
}

// ── Lienzo de firma ──
const prepararLienzo = () => {
  const c = lienzo.value; if (!c) return
  const r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1
  c.width = Math.round(r.width * k); c.height = Math.round(r.height * k)
  const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111'
  g.clearRect(0, 0, r.width, r.height)
}
const punto = (e) => { const r = lienzo.value.getBoundingClientRect(); return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top), t: Math.round(performance.now()) } }
const empezar = (e) => { e.preventDefault(); lienzo.value.setPointerCapture(e.pointerId); trazos.value.push([punto(e)]); trazoActual = trazos.value[trazos.value.length - 1] }
const seguir = (e) => {
  if (!trazoActual) return
  const g = lienzo.value.getContext('2d'), a = trazoActual[trazoActual.length - 1], b = punto(e)
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); trazoActual.push(b)
}
const terminar = () => { trazoActual = null }
const borrar = () => { trazos.value = []; prepararLienzo() }

const mensajeError = (e) => (e && e.message) || 'No se pudo guardar la firma. Probá de nuevo.'
const enviar = async () => {
  if (!puedeEnviar.value) return
  fase.value = 'enviando'; error.value = ''
  try {
    const png = lienzo.value.toDataURL('image/png')
    const r = await fetchJSON(`/firmas/pantalla/${pedido.value.id}/firmar`, { method: 'POST', body: JSON.stringify({
      acepto: true, nombre: nombre.value.trim(), dni: dni.value.trim(), relacion: relacion.value, png, trazo: trazos.value }) })
    // El PDF firmado va al legajo de la OT. Si la carpeta de documentos no está configurada, la firma igual queda guardada.
    try {
      const d = pedido.value.documento
      const { blob } = await armarDocumentoPDF({ ...d, firma: { png, nombre: nombre.value.trim(), dni: dni.value.trim(), relacion: relacion.value, hash_firma: r.hash_firma, fecha: new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) } })
      const fd = new FormData()
      fd.append('archivo', blob, `${d.tipo === 'ingreso' ? 'OT de apertura' : 'Orden de cierre'} firmada - OT ${d.ot}.pdf`)
      await fetch(`${API_BASE}/firmas/pantalla/firma/${r.firma_id}/pdf`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd })
    } catch (_) { /* la firma ya está guardada */ }
    fase.value = 'gracias'
    timerGracias = setTimeout(() => { limpiarTodo(); fase.value = 'espera' }, 6000)
  } catch (e) { error.value = mensajeError(e); fase.value = 'firmando' }
}

onMounted(() => {
  timerPedido = setInterval(buscarPedido, 3500); buscarPedido()
  timerToken = setInterval(() => { auth.refrescarToken().catch(() => {}) }, 4 * 3600 * 1000) // la pantalla queda prendida todo el día
})
onBeforeUnmount(() => { clearInterval(timerPedido); clearInterval(timerToken); clearTimeout(timerGracias); liberarPdf() })
</script>

<template>
  <main class="fp">
    <section v-if="fase === 'espera' && necesitaNombre" class="fp__centro">
      <h1>¿Qué pantalla es esta?</h1>
      <p><select v-model="elegida" class="fp__sel"><option value="" disabled>Elegí el nombre…</option><option v-for="p in lista" :key="p" :value="p">{{ p }}</option></select></p>
      <button class="fp__btn fp__btn--ok" :disabled="!elegida" @click="fijarNombre">Usar este nombre</button>
    </section>

    <section v-else-if="fase === 'espera'" class="fp__centro">
      <h1>Bienvenido</h1>
      <p>Cuando el asesor le pida su firma, el documento va a aparecer acá.</p>
      <button v-if="pantalla" class="fp__chico" @click="cambiarNombre">Pantalla: {{ pantalla }} · cambiar</button>
    </section>

    <section v-else-if="fase === 'gracias'" class="fp__centro">
      <h1>¡Gracias!</h1>
      <p>Su firma quedó registrada.</p>
    </section>

    <section v-else class="fp__firmar">
      <header class="fp__titulo"><strong>{{ tituloDoc }} · OT {{ pedido.ot }}</strong><span v-if="cliente">{{ cliente }}</span></header>
      <iframe class="fp__doc" :src="urlPdf" :title="tituloDoc"></iframe>
      <form class="fp__form" @submit.prevent="enviar">
        <label class="fp__acepto"><input type="checkbox" v-model="aceptado" /> Leí el documento y estoy de acuerdo.</label>
        <div class="fp__fila">
          <input v-model="nombre" placeholder="Nombre y apellido" autocomplete="off" />
          <input v-model="dni" inputmode="numeric" placeholder="DNI" autocomplete="off" />
          <select v-model="relacion"><option value="titular">Soy el titular</option><option value="autorizado">Persona autorizada</option></select>
        </div>
        <div class="fp__lienzo-caja">
          <canvas ref="lienzo" class="fp__lienzo" @pointerdown="empezar" @pointermove="seguir" @pointerup="terminar" @pointercancel="terminar" @pointerleave="terminar"></canvas>
          <span v-if="!hayFirma" class="fp__guia">Firme acá con el dedo</span>
        </div>
        <p v-if="error" class="fp__error">{{ error }}</p>
        <div class="fp__acciones">
          <button type="button" class="fp__btn" @click="borrar" :disabled="fase === 'enviando'">Borrar firma</button>
          <button class="fp__btn fp__btn--ok" :disabled="!puedeEnviar">{{ fase === 'enviando' ? 'Guardando…' : 'Confirmar y firmar' }}</button>
        </div>
      </form>
    </section>
  </main>
</template>

<style scoped>
.fp { position: fixed; inset: 0; background: var(--surface, #fff); color: var(--text, #111); display: flex; flex-direction: column; touch-action: manipulation; user-select: none; }
.fp__centro { margin: auto; text-align: center; padding: 24px; }
.fp__centro h1 { font-size: 2.6rem; margin: 0 0 12px; }
.fp__centro p { font-size: 1.4rem; color: var(--muted, #555); }
.fp__firmar { display: grid; grid-template-rows: auto 1fr auto; height: 100%; min-height: 0; }
.fp__titulo { display: flex; justify-content: space-between; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border-soft, #ddd); font-size: 1.1rem; }
.fp__doc { width: 100%; height: 100%; border: 0; background: #fff; min-height: 0; }
.fp__form { padding: 10px 16px 14px; border-top: 1px solid var(--border-soft, #ddd); display: flex; flex-direction: column; gap: 8px; }
.fp__acepto { font-size: 1.15rem; display: flex; gap: 10px; align-items: center; }
.fp__acepto input { width: 26px; height: 26px; }
.fp__fila { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 8px; }
.fp__fila input, .fp__fila select { font-size: 1.15rem; padding: 10px; border: 1px solid var(--border, #bbb); border-radius: 8px; background: var(--surface, #fff); color: inherit; user-select: text; }
.fp__lienzo-caja { position: relative; height: 150px; border: 2px dashed var(--border, #999); border-radius: 10px; background: #fff; }
.fp__lienzo { width: 100%; height: 100%; touch-action: none; cursor: crosshair; }
.fp__guia { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #aaa; font-size: 1.3rem; pointer-events: none; }
.fp__sel { font-size: 1.3rem; padding: 10px 14px; border-radius: 8px; }
.fp__chico { margin-top: 24px; background: none; border: none; color: var(--muted, #777); font-size: .95rem; }
.fp__error { color: #b42318; margin: 0; font-size: 1.05rem; }
.fp__acciones { display: flex; gap: 10px; justify-content: flex-end; }
.fp__btn { font-size: 1.15rem; padding: 12px 22px; border-radius: 10px; border: 1px solid var(--border, #aaa); background: var(--surface-raised, #f3f3f3); color: inherit; }
.fp__btn--ok { background: #1a7f37; border-color: #1a7f37; color: #fff; }
.fp__btn:disabled { opacity: .45; }
@media (max-width: 700px) { .fp__fila { grid-template-columns: 1fr; } }
</style>
