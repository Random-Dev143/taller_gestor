// ¿Hay algo nuevo? Un único consultor compartido por todas las pantallas. Camino principal: una conexión de avisos en vivo (SSE,
// GET /api/cambios/stream): el servidor manda los contadores cuando cambian y la pantalla pide datos recién ahí; sin reloj de por medio.
// Respaldo: si el stream no se puede abrir o se corta, pregunta cada 10 s (GET /api/cambios, ~100 bytes) y reintenta el stream
// espaciado. Con la pestaña oculta no hay stream ni consultas; al volver a verla consulta enseguida y reabre.
// Temas: ot, turnos, repuestos, servicios, crm (los mantiene la base con triggers: migración 042).
import { onMounted, onBeforeUnmount } from 'vue'
import { useApi } from './useApi'
import { leerSSE } from '../utils/sse'

const CADA_MS = 10000          // cada cuánto se pregunta (el servidor limita a 100 pedidos por minuto por IP)
const MAX_ESPERA_MS = 60000    // con errores de red se espacia hasta este tope
const oyentes = new Set()
let versiones = null
let timer = null
let espera = CADA_MS
let consultando = false
// Avisos en vivo
let abortStream = null          // AbortController de la conexión abierta (null = no hay)
let enVivo = false              // true mientras el stream está conectado
let timerReintento = null
let esperaReintento = 15000
const MAX_REINTENTO_MS = 5 * 60 * 1000
const RESPALDO_VIVO_MS = 30000  // con el stream abierto solo se revisan los respaldos por hora

const oculta = () => typeof document !== 'undefined' && document.hidden

// Compara con lo último conocido y avisa a quien le interesa el tema que cambió.
function procesar(nuevas) {
  const cambiados = new Set()
  if (versiones) for (const t of Object.keys(nuevas)) if (nuevas[t] !== versiones[t]) cambiados.add(t)
  versiones = nuevas
  const ahora = Date.now()
  for (const o of [...oyentes]) {
    const hayCambio = o.temas.some(t => cambiados.has(t))
    // Red de seguridad: si por algo no se enteró, igual se actualiza de tanto en tanto.
    if (hayCambio || (o.respaldoMs && ahora - o.ultima >= o.respaldoMs)) { o.ultima = ahora; Promise.resolve(o.fn()).catch(() => {}) }
  }
}

async function consultar() {
  if (consultando) return
  consultando = true
  try {
    const nuevas = await useApi().fetchJSON('/cambios')
    espera = CADA_MS
    procesar(nuevas)
  } catch (e) {
    espera = Math.min(espera * 2, MAX_ESPERA_MS)   // sin conexión o sesión vencida: se espacia
  } finally { consultando = false }
}

function cerrarStream() {
  clearTimeout(timerReintento); timerReintento = null
  if (abortStream) { const a = abortStream; abortStream = null; enVivo = false; a.abort() }
}

async function abrirStream() {
  if (abortStream || oculta() || !oyentes.size) return
  const { API_BASE, getToken } = useApi()
  const token = getToken()
  if (!token) return
  const ctl = new AbortController()
  abortStream = ctl
  try {
    await leerSSE(`${API_BASE}/cambios/stream`, {
      headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal,
      onAbrir: () => { enVivo = true; esperaReintento = 15000; clearTimeout(timer); timer = null; programar() },
      onEvento: (nombre, datos) => { if (nombre === 'cambios') procesar(datos) }
    })
  } catch { /* corte o sin soporte: se sigue con las consultas */ }
  if (abortStream !== ctl) return          // lo cerramos nosotros (pestaña oculta o sin pantallas): no hay nada que reintentar
  abortStream = null; enVivo = false
  if (oyentes.size && !oculta()) {
    consultar().finally(programar)          // mientras tanto, a la vieja usanza
    timerReintento = setTimeout(abrirStream, esperaReintento)
    esperaReintento = Math.min(esperaReintento * 2, MAX_REINTENTO_MS)
  }
}

function programar() {
  clearTimeout(timer); timer = null
  if (!oyentes.size) return
  if (enVivo) { timer = setTimeout(() => { if (!oculta()) procesarRespaldos(); programar() }, RESPALDO_VIVO_MS); return }
  timer = setTimeout(async () => { if (!oculta()) await consultar(); programar() }, espera)
}

// Con el stream abierto no hace falta preguntar: solo se cumplen los respaldos por hora de cada pantalla.
function procesarRespaldos() {
  const ahora = Date.now()
  for (const o of [...oyentes]) if (o.respaldoMs && ahora - o.ultima >= o.respaldoMs) { o.ultima = ahora; Promise.resolve(o.fn()).catch(() => {}) }
}

function alVolverAVer() {
  if (!oyentes.size) return
  if (oculta()) { cerrarStream(); return }       // pestaña oculta: no se mantiene la conexión abierta
  clearTimeout(timer); consultar().finally(programar); abrirStream()
}

/**
 * Suscribe `fn` a los cambios de `temas`. Devuelve una función para cancelar.
 * `respaldoMs` (opcional): si en ese tiempo no hubo aviso, se llama igual (para cosas que dependen de la hora).
 */
export function alCambiar(temas, fn, { respaldoMs = 5 * 60 * 1000 } = {}) {
  const o = { temas, fn, respaldoMs, ultima: Date.now() }
  oyentes.add(o)
  if (oyentes.size === 1) { document.addEventListener('visibilitychange', alVolverAVer); consultar().finally(programar); abrirStream() }
  return () => {
    oyentes.delete(o)
    if (!oyentes.size) { clearTimeout(timer); timer = null; cerrarStream(); versiones = null; esperaReintento = 15000; document.removeEventListener('visibilitychange', alVolverAVer) }
  }
}

// Para usar dentro de un componente: se suscribe al montar y se cancela al desmontar.
export function useAlCambiar(temas, fn, opciones) {
  let parar = null
  onMounted(() => { parar = alCambiar(temas, fn, opciones) })
  onBeforeUnmount(() => { if (parar) parar() })
}
