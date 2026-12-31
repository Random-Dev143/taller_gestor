<template>
  <div class="view-sala">
    <div class="sala-navbar">
      <span class="brand">Estado de vehículos en taller</span>
      <span class="page-indicator" v-if="totalPages > 1">Página {{ currentPage + 1 }} de {{ totalPages }}</span>
      <span class="last-update">Última actualización: {{ ultimaActualizacion }}</span>
      <router-link to="/" class="salir-link" title="Salir de la pantalla de sala de espera" aria-label="Salir"><AppIcon name="logout" /></router-link>
    </div>

    <div v-if="ots.length === 0" class="empty-state">No hay vehículos en taller en este momento.</div>

    <div v-else class="grid-container-wrapper" ref="gridWrapper">
      <transition name="fade" mode="out-in">
        <div class="grid-sala" :key="currentPage" :style="gridStyle">
          <div v-for="ot in paginatedOts" :key="ot.ot" :class="['card-sala', colorEstado(ot.estado_actual)]">
            <div class="card-top">
              <span class="ot-number">#{{ ot.ot }}</span>
              <span class="patente">{{ ot.patente }}</span>
            </div>
            <div class="unidad-name">{{ truncate($modelo(ot.unidad), 24) }}</div>
            <div class="cliente-name">{{ ot.cliente }}</div>

            <div class="card-mid">
              <div class="mecanico">Mecánico: <strong>{{ ot.mecanico || 'Pendiente' }}</strong></div>
              <div class="estado-text">{{ ot.estado_actual === 'Finalizada' ? 'LISTO PARA ENTREGAR' : ot.estado_actual.toUpperCase() }}</div>
            </div>

            <div class="card-bottom">
              <div class="eta-label">Finalización Estimada</div>
              <div class="eta-value">{{ calcularETA(ot) }}</div>
            </div>
          </div>
        </div>
      </transition>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useApi } from '../composables/useApi'
import { leerSSE } from '../utils/sse'

const { fetchJSON, API_BASE } = useApi()
const ots = ref([])
const ultimaActualizacion = ref('—')

const gridWrapper = ref(null)
const currentPage = ref(0)
const cols = ref(3)
const rows = ref(2)
let fetchInterval = null
let carouselInterval = null
let resizeObserver = null

const itemsPerPage = computed(() => cols.value * rows.value)

const gridStyle = computed(() => ({
  gridTemplateColumns: `repeat(${cols.value}, 1fr)`,
  gridTemplateRows: `repeat(${rows.value}, 1fr)`
}))

const totalPages = computed(() => Math.max(1, Math.ceil(ots.value.length / itemsPerPage.value)))

const paginatedOts = computed(() => {
  const start = currentPage.value * itemsPerPage.value
  return ots.value.slice(start, start + itemsPerPage.value)
})

// Modificado: Máximo de 3 columnas y 3 filas = máximo 9 tarjetas por página
const MAX_COLS = 3
const MAX_ROWS = 3

// Tamaño mínimo de card para que el contenido entre sin apretarse
const MIN_CARD_W = 240
const MIN_CARD_H = 280

const calcularGrilla = () => {
  if (!gridWrapper.value) return
  const w = gridWrapper.value.clientWidth
  const h = gridWrapper.value.clientHeight
  if (w === 0 || h === 0) return

  const cantidad = Math.max(1, ots.value.length)

  // Nunca elegir más columnas/filas de las que entran con un tamaño mínimo
  // legible. Si no entran todas con ese piso, se reparten en más páginas
  // en vez de achicar las cards hasta solaparse.
  const maxColsFit = Math.max(1, Math.floor(w / MIN_CARD_W))
  const maxRowsFit = Math.max(1, Math.floor(h / MIN_CARD_H))
  const maxCols = Math.min(MAX_COLS, maxColsFit)
  const maxRows = Math.min(MAX_ROWS, maxRowsFit)

  const tope = Math.min(cantidad, maxCols * maxRows)

  let mejor = { cols: 1, rows: 1, score: Infinity }
  for (let c = 1; c <= maxCols; c++) {
    const r = Math.min(maxRows, Math.ceil(tope / c))
    if (c * r < tope) continue // descarta grillas que no alcanzan a cubrir "tope" items
    const cardW = w / c
    const cardH = h / r
    const aspecto = cardW / cardH
    const penalizacionAspecto = aspecto < 1.1 ? (1.1 - aspecto) : aspecto > 2.0 ? (aspecto - 2.0) : 0
    const espacioSobrante = (c * r) - tope
    const score = penalizacionAspecto * 5 + espacioSobrante * 0.5
    if (score < mejor.score) mejor = { cols: c, rows: r, score }
  }

  if (mejor.cols !== cols.value || mejor.rows !== rows.value) {
    cols.value = mejor.cols
    rows.value = mejor.rows
    currentPage.value = 0
    iniciarCarrusel()
  }
}

const avanzarPagina = () => {
  if (totalPages.value > 1) {
    currentPage.value = (currentPage.value + 1) % totalPages.value
  }
}

const iniciarCarrusel = () => {
  clearInterval(carouselInterval)
  if (totalPages.value > 1) {
    carouselInterval = setInterval(avanzarPagina, 10000)
  }
}

const cargarSala = async () => {
  try {
    const data = await fetchJSON('/sala')
    const hoy = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })

    ots.value = data.filter(ot => {
      if (ot.estado_actual !== 'Finalizada') return true
      if (ot.fecha_cierre) {
        const cierreUTC = new Date(ot.fecha_cierre.replace(' ', 'T') + 'Z')
        return cierreUTC.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) === hoy
      }
      return false
    })

    ultimaActualizacion.value = new Date().toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' })
    calcularGrilla()
    iniciarCarrusel()
  } catch (error) { console.error('Error cargando sala:', error) }
}

const truncate = (str, len) => str.length > len ? str.substring(0, len - 3) + '...' : str

const colorEstado = (estado) => ({
  'En Proceso': 'border-progress',
  'En Espera': 'border-wait',
  'Espera de Repuestos': 'border-warn',
  'Trabajos de Terceros': 'border-warn',
  'Finalizada': 'border-done'
}[estado] || 'border-wait')

const calcularFechaFinHabil = (horasRestantes) => {
  if (horasRestantes <= 0) return 'Próximo a finalizar'
  let fecha = new Date()
  let minutosRestantes = Math.ceil(horasRestantes * 60)
  while (minutosRestantes > 0) {
    let dia = fecha.getDay()
    let hora = fecha.getHours()
    let min = fecha.getMinutes()
    if (dia === 0 || (dia === 6 && hora >= 13)) {
      fecha.setDate(fecha.getDate() + (dia === 0 ? 1 : 2))
      fecha.setHours(8, 0, 0, 0)
      continue
    }
    if (hora < 8) {
      fecha.setHours(8, 0, 0, 0)
    } else if (hora >= 13 && hora < 14) {
      fecha.setHours(14, 0, 0, 0)
    } else if (hora >= 18) {
      fecha.setDate(fecha.getDate() + 1)
      fecha.setHours(8, 0, 0, 0)
    } else {
      let proxCorte = (hora < 13) ? 13 : 18
      let minutosHastaCorte = (proxCorte * 60) - (hora * 60 + min)
      if (minutosRestantes <= minutosHastaCorte) {
        fecha.setMinutes(fecha.getMinutes() + minutosRestantes)
        minutosRestantes = 0
      } else {
        fecha.setHours(proxCorte, 0, 0, 0)
        minutosRestantes -= minutosHastaCorte
      }
    }
  }
  const diaStr = fecha.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
  const horaStr = fecha.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false })
  const hoy = new Date()
  const mañana = new Date(); mañana.setDate(mañana.getDate() + 1)
  if (fecha.toDateString() === hoy.toDateString()) return `Hoy a las ${horaStr} hs`
  if (fecha.toDateString() === mañana.toDateString()) return `Mañana a las ${horaStr} hs`
  return `${diaStr} a las ${horaStr} hs`
}

const calcularETA = (ot) => {
  if (ot.estado_actual === 'Finalizada') return 'COMPLETADO'
  if (['Trabajos de Terceros', 'Espera de Repuestos'].includes(ot.estado_actual)) {
    // Con fecha estimada de regreso se informa; si no, queda a determinar.
    const f = /^(\d{4})-(\d{2})-(\d{2})/.exec(ot.espera_fecha || '')
    return f ? `EN ESPERA · ESTIMADO ${f[3]}/${f[2]}` : 'A DETERMINAR'
  }
  
  const asignado = Math.max(0, ot.tiempo_asignado_horas || 0)
  
  if (asignado === 0) return 'A DETERMINAR'
  
  let empleado = Math.max(0, ot.tiempo_empleado_horas || 0)
  if (ot.inicio_curso) {
      const inicioUTC = new Date(ot.inicio_curso.replace(' ', 'T') + 'Z')
      const transcurrido = (new Date() - inicioUTC) / 3600000
      if (transcurrido > 0) empleado += transcurrido
  }
  const horasRestantes = asignado - empleado
  return calcularFechaFinHabil(horasRestantes > 0 ? horasRestantes : 0)
}

// Avisos en vivo: la sala abre una conexión pública que solo trae el contador de OT y recarga cuando cambia.
// Si no se puede abrir (o se corta), vuelve a consultar cada 30 s como antes; con la conexión abierta queda un respaldo de 5 min
// (la fecha estimada de salida depende de la hora).
let ctlSala = null, salaEnVivo = false, versionOT = null, reintentoSala = null, esperaSala = 15000
const abrirAvisos = async () => {
  if (ctlSala) return
  const ctl = ctlSala = new AbortController()
  try {
    await leerSSE(`${API_BASE}/sala/stream`, {
      signal: ctl.signal,
      onAbrir: () => { salaEnVivo = true; esperaSala = 15000; ponerReloj() },
      onEvento: (nombre, d) => {
        if (nombre !== 'cambios') return
        if (versionOT !== null && d.ot !== versionOT) cargarSala()
        versionOT = d.ot
      }
    })
  } catch { /* se sigue consultando por reloj */ }
  if (ctlSala !== ctl) return
  ctlSala = null; salaEnVivo = false; ponerReloj()
  reintentoSala = setTimeout(abrirAvisos, esperaSala); esperaSala = Math.min(esperaSala * 2, 300000)
}
const ponerReloj = () => {
  clearInterval(fetchInterval)
  fetchInterval = setInterval(cargarSala, salaEnVivo ? 300000 : 30000)
}

onMounted(() => {
  cargarSala()
  ponerReloj()
  abrirAvisos()

  if (gridWrapper.value) {
    resizeObserver = new ResizeObserver(calcularGrilla)
    resizeObserver.observe(gridWrapper.value)
    calcularGrilla()
  }
})

onUnmounted(() => {
  clearInterval(fetchInterval)
  clearTimeout(reintentoSala)
  if (ctlSala) { const c = ctlSala; ctlSala = null; c.abort() }
  clearInterval(carouselInterval)
  if (resizeObserver && gridWrapper.value) {
    resizeObserver.unobserve(gridWrapper.value)
  }
})
</script>

<style scoped>
.view-sala {
  display: flex; flex-direction: column;
  padding: 1.5vh 1.5vw; background: var(--s-bg); height: 100vh; color: var(--s-text); overflow: hidden;
  box-sizing: border-box;
  /* La pantalla de sala es siempre oscura (TV), sin importar el tema elegido en la PC. */
  --s-bg: #0b0f14; --s-card: #151b23; --s-card-2: #1c2430; --s-border: #252e3a;
  --s-text: #e6eaf0; --s-soft: #a8b2c0; --s-muted: #7c8696;
  --s-accent: #a9cdfb; --s-accent-bg: rgba(169, 205, 251, 0.1);
  --s-ok: #34b36f; --s-wait: #8b95a5; --s-warn: #e0a630; --s-done: #5b9df5; --s-done-bg: #14243a;
}

.sala-navbar {
  display: flex; align-items: center; flex-wrap: wrap; gap: 1vh 2vw;
  margin-bottom: 1.5vh; padding-bottom: 1vh; border-bottom: 1px solid var(--s-border);
}
.brand { font-weight: 700; font-size: clamp(1.1rem, 2.4vw, 2rem); margin-right: auto; }
.page-indicator { color: var(--s-accent); font-weight: bold; background: var(--s-accent-bg); padding: 0.4vh 1.2vw; border-radius: 20px; font-size: clamp(0.8rem, 1.1vw, 1.1rem); }
.last-update { color: var(--s-muted); font-size: clamp(0.75rem, 1vw, 1rem); }
.salir-link { color: var(--s-muted); text-decoration: none; font-size: clamp(1rem, 1.6vw, 1.4rem); padding: 0 0.3vw; }
.salir-link:hover { color: var(--s-accent); }
.empty-state { text-align: center; padding: 50px; font-size: clamp(1rem, 2vw, 1.4rem); color: var(--s-muted); }

.grid-container-wrapper {
  flex: 1;
  overflow: hidden;
  position: relative;
  container-type: size;
  container-name: sala-wrapper;
}

.grid-sala {
  display: grid;
  gap: 1.2vh 1.2vw;
  width: 100%;
  height: 100%;
}

.card-sala {
  background: var(--s-card); border: 1px solid var(--s-border); border-radius: 12px; padding: 1.6vh 1.4vw; border-left: 0.5vw solid var(--s-wait);
  display: flex; flex-direction: column; justify-content: space-between;
  gap: 8px;
    box-sizing: border-box;
  min-width: 0; min-height: 0; overflow: hidden;
  container-type: size;
  container-name: card-sala;
}

.fade-enter-active, .fade-leave-active { transition: opacity 0.5s ease, transform 0.5s ease; }
.fade-enter-from { opacity: 0; transform: translateX(20px); }
.fade-leave-to { opacity: 0; transform: translateX(-20px); position: absolute; }

.border-progress { border-left-color: var(--s-ok); }
.border-wait { border-left-color: var(--s-wait); }
.border-warn { border-left-color: var(--s-warn); }
.border-done { border-left-color: var(--s-done); background: var(--s-done-bg); }

.card-top { display: flex; justify-content: space-between; align-items: center; }
.ot-number { font-weight: bold; color: var(--s-soft); font-size: clamp(0.8rem, 3.2vw, 1.3rem); }
.patente { padding: 0.3vh 0.8vw; border-width: 1px; font-size: clamp(0.75rem, 3vw, 1.2rem); }
.unidad-name { font-weight: bold; margin-top: 0.5vh; font-size: clamp(0.85rem, 3.6vw, 1.5rem); line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.cliente-name { color: var(--s-soft); font-weight: 500; margin-top: 0.2vh; font-size: clamp(0.8rem, 3.2vw, 1.3rem); line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-transform: uppercase; }

.card-mid { background: var(--s-card-2); padding: 1vh 1vw; border-radius: 8px; margin: auto 0; }
.mecanico { margin-bottom: 0.5vh; color: var(--s-soft); font-size: clamp(0.7rem, 2.6vw, 1.05rem); }
.estado-text { font-weight: bold; letter-spacing: 0.5px; font-size: clamp(0.75rem, 2.8vw, 1.15rem); }

.card-bottom { display: flex; flex-direction: column; align-items: center; text-align: center; }
.eta-label { color: var(--s-muted); text-transform: uppercase; font-size: clamp(0.6rem, 2vw, 0.85rem); }
.eta-value { font-weight: bold; color: var(--s-accent); font-size: clamp(0.85rem, 3.4vw, 1.35rem); }

@container card-sala (min-width: 1px) {
  .ot-number { font-size: clamp(0.8rem, min(9cqw, 14cqh), 1.4rem); }
  .patente { font-size: clamp(0.75rem, min(8.5cqw, 13cqh), 1.25rem); }
  .unidad-name { font-size: clamp(0.85rem, min(10cqw, 15cqh), 1.6rem); line-height: 1.25; }
  .cliente-name { font-size: clamp(0.8rem, min(9cqw, 13cqh), 1.4rem); line-height: 1.25; }
  .mecanico { font-size: clamp(0.7rem, min(7cqw, 10cqh), 1.1rem); }
  .estado-text { font-size: clamp(0.75rem, min(7.5cqw, 11cqh), 1.2rem); }
  .eta-label { font-size: clamp(0.6rem, min(5.5cqw, 8cqh), 0.9rem); }
  .eta-value { font-size: clamp(0.85rem, min(9.5cqw, 13cqh), 1.4rem); }
}
</style>