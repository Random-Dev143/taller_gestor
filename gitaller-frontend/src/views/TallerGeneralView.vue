<template>
  <div class="tg">
    <header class="tg__top">
      <div>
        <h2 class="tg__titulo">Vista general del taller</h2>
        <p class="tg__sub">Quién trabaja en qué cada día, según las horas estimadas de las tareas pendientes. Es una guía de planificación: se recalcula sola.</p>
      </div>
      <div class="tg__nav">
        <button class="btn btn-ghost btn-sm" @click="mover(-7)" aria-label="Semana anterior">←</button>
        <button class="btn btn-ghost btn-sm" @click="irAHoy">Esta semana</button>
        <button class="btn btn-ghost btn-sm" @click="mover(7)" aria-label="Semana siguiente">→</button>
        <select v-model.number="semanas" class="tg__sel" aria-label="Semanas a mostrar" @change="cargar">
          <option :value="1">1 semana</option><option :value="2">2 semanas</option>
        </select>
        <BotonExportar v-if="lt && lt.filas.length" titulo="Vista general del taller" :subtitulo="`${lt.dias[0].fecha} al ${lt.dias[lt.dias.length - 1].fecha}`" :hojas="hojasExport" />
      </div>
    </header>

    <div v-if="cargando && !lt" class="loading-state"><div class="spinner"></div>Armando la línea de tiempo...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>
    <p v-else-if="lt && !lt.filas.length" class="empty-state">No hay mecánicos ni jefe de taller cargados en Legajos.</p>

    <section v-else-if="lt" class="card tg__grilla" :style="{ '--n': lt.dias.length }">
      <!-- Cabecera de días -->
      <div class="tg__fila tg__cab">
        <div class="tg__nombre"></div>
        <div v-for="(d, i) in lt.dias" :key="d.fecha" class="tg__dia" :class="{ 'tg__dia--hoy': d.fecha === hoy, 'tg__dia--cerrado': !d.abierto, 'tg__dia--pasado': d.pasado }">
          <strong>{{ etiqueta(d.fecha).dia }}</strong><span>{{ etiqueta(d.fecha).num }}</span>
          <small v-if="d.abierto && !d.pasado" :class="{ 'tg__lleno': d.horas_libres <= 0 }">{{ d.horas_libres }} h libres</small>
          <small v-else-if="!d.abierto">cerrado</small>
        </div>
      </div>

      <!-- Trabajo que vuelve de una espera ese día (el repuesto llega, vuelve el trabajo de terceros...) -->
      <div v-if="hayVuelven" class="tg__fila tg__vuelven">
        <div class="tg__nombre"><small>Vuelve a taller</small></div>
        <div v-for="d in lt.dias" :key="d.fecha" class="tg__celda-v">
          <button v-for="v in (d.vuelven || [])" :key="v.ot" class="tg__vuelve" :style="{ '--c': colorOt(v.ot) }"
                  :title="`OT ${v.ot}: ${tipoTxt(v.tipo)}; vuelven ${v.horas} h de trabajo`" @click="otAbierta = v.ot">
            ↩ {{ v.ot }} · {{ v.horas }} h
          </button>
        </div>
      </div>

      <!-- Una fila por persona -->
      <div v-for="f in lt.filas" :key="f.legajo" class="tg__persona">
        <div class="tg__nombre">
          <strong>{{ f.nombre }}</strong><small>{{ f.rol === 'jefe' ? 'Jefe de taller' : 'Mecánico' }}</small>
        </div>
        <div class="tg__barras" :style="{ gridTemplateRows: `repeat(${Math.max(1, f.carriles.length + (f.turnos.length ? 1 : 0))}, 26px)` }">
          <div v-for="(d, i) in lt.dias" :key="'f' + i" class="tg__fondo" :class="{ 'tg__fondo--hoy': d.fecha === hoy, 'tg__fondo--cerrado': !d.abierto }"
               :style="{ gridColumn: i + 1, gridRow: '1 / -1' }"></div>
          <template v-for="(carril, ci) in f.carriles" :key="'c' + ci">
            <button v-for="s in carril" :key="s.ot + '-' + s.ini" class="tg__barra" :style="{ gridColumn: `${s.ini + 1} / ${s.fin + 2}`, gridRow: ci + 1, background: colorOt(s.ot) }"
                    :title="`OT ${s.ot} · ${s.horas} h en ${s.fin - s.ini + 1} ${s.fin === s.ini ? 'día' : 'días'}`" @click="otAbierta = s.ot">
              <b>{{ s.ot }}</b><span>{{ s.horas }} h</span>
            </button>
          </template>
          <div v-for="s in f.turnos" :key="'t' + s.ini" class="tg__barra tg__barra--turno"
               :style="{ gridColumn: `${s.ini + 1} / ${s.fin + 2}`, gridRow: f.carriles.length + 1 }" :title="`${s.horas} h de turnos programados`">
            Turnos · {{ s.horas }} h
          </div>
        </div>
        <div class="tg__libres">
          <div v-for="(l, i) in f.libres" :key="i" class="tg__libre" :class="{ 'tg__libre--cero': l.capacidad > 0 && l.libres <= 0, 'tg__libre--no': l.capacidad <= 0 }">
            <template v-if="l.capacidad > 0 && !lt.dias[i].pasado">{{ l.libres > 0 ? l.libres + ' h libres' : 'completo' }}</template>
          </div>
        </div>
      </div>

      <footer class="tg__pie">
        <router-link v-can="'turno_gestionar'" to="/turnos" class="btn btn-sm btn-primary"><AppIcon name="calendar" /> Dar un turno en un día con lugar</router-link>
        <small>Las barras de color son OT (el color de cada una no cambia). Las grises son turnos. Las OT en espera no ocupan lugar.</small>
      </footer>
    </section>

    <!-- OT que esperan algo de afuera -->
    <section v-if="lt && lt.esperas.length" class="card tg__esperas">
      <h3>En espera ({{ lt.esperas.length }})</h3>
      <p class="tg__sub">No cuentan en la agenda mientras esperan. Cuando llegue la fecha, el trabajo pendiente vuelve a ocupar lugar.</p>
      <ul>
        <li v-for="e in lt.esperas" :key="e.ot">
          <button class="tg__chipot" :style="{ '--c': colorOt(e.ot) }" @click="otAbierta = e.ot">{{ e.ot }}</button>
          <router-link class="tg__e-patente" :to="`/unidades/${encodeURIComponent(e.patente)}`" title="Abrir la ficha de la unidad">{{ e.patente }}</router-link>
          <span>{{ tipoTxt(e.tipo) }}</span>
          <span :class="{ 'tg__venc': e.vencida }">{{ e.fecha_estimada ? (e.vencida ? 'venció el ' : 'llega el ') + corta(e.fecha_estimada) : 'sin fecha estimada' }}</span>
          <span class="text-muted">{{ e.horas_pendientes }} h pendientes</span>
        </li>
      </ul>
    </section>

    <ModalDetalleOT v-if="otAbierta" :ot-id="String(otAbierta)" @close="cerrarDetalle" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useApi } from '../composables/useApi'
import { useToast, errMsg } from '../composables/useToast'
import AppIcon from '../components/common/AppIcon.vue'
import ModalDetalleOT from '../components/asesor/ModalDetalleOT.vue'
import BotonExportar from '../components/common/BotonExportar.vue'
import { armarLineaTiempo, lunesDe, sumarDias, etiquetaDia as etiqueta, colorOt } from '../utils/lineaTiempo.js'
import { hoyIso, fechaCorta as corta } from '../utils/esperas.js'

const { fetchJSON } = useApi()
const toast = useToast()
const hoy = hoyIso()
const desde = ref(lunesDe(hoy))
const semanas = ref(1)
const lt = ref(null)
// Plan de la semana: una fila por tramo de trabajo (operario, OT, desde, hasta, horas) y las OT en espera.
const hojasExport = computed(() => {
  if (!lt.value) return []
  const dias = lt.value.dias
  const tramos = lt.value.filas.flatMap(f => [
    ...f.carriles.flat().map(s => ({ persona: f.nombre || f.legajo, concepto: `OT ${s.ot}`, desde: dias[s.ini]?.fecha, hasta: dias[s.fin]?.fecha, horas: s.horas })),
    ...(f.turnos || []).map(s => ({ persona: f.nombre || f.legajo, concepto: 'Turnos programados', desde: dias[s.ini]?.fecha, hasta: dias[s.fin]?.fecha, horas: s.horas }))
  ])
  const cols = [{ t: 'Persona', v: 'persona' }, { t: 'Concepto', v: 'concepto' }, { t: 'Desde', v: 'desde', tipo: 'fecha' }, { t: 'Hasta', v: 'hasta', tipo: 'fecha' }, { t: 'Horas', v: 'horas', tipo: 'numero' }]
  const esperas = [{ t: 'OT', v: 'ot' }, { t: 'Patente', v: 'patente' }, { t: 'Espera', v: (e) => tipoTxt(e.tipo) }, { t: 'Fecha estimada', v: 'fecha_estimada', tipo: 'fecha' }, { t: 'Vencida', v: (e) => (e.vencida ? 'Sí' : 'No') }, { t: 'Horas pendientes', v: 'horas_pendientes', tipo: 'numero' }]
  return [{ nombre: 'Plan', columnas: cols, filas: tramos }, { nombre: 'En espera', columnas: esperas, filas: lt.value.esperas || [] }]
})
const cargando = ref(false)
const error = ref('')
const otAbierta = ref(null)

const hayVuelven = computed(() => !!lt.value && lt.value.dias.some(d => (d.vuelven || []).length))
const tipoTxt = (t) => ({ repuestos: 'Espera de repuestos', terceros: 'Trabajo de terceros', cliente: 'Espera de confirmación del cliente' }[t] || t)

const cargar = async () => {
  cargando.value = true; error.value = ''
  try {
    const hasta = sumarDias(desde.value, semanas.value * 7 - 1)
    lt.value = armarLineaTiempo(await fetchJSON(`/turnos/capacidad?desde=${desde.value}&hasta=${hasta}`))
  } catch (err) { error.value = 'No se pudo cargar la vista: ' + errMsg(err); toast.error(error.value) }
  finally { cargando.value = false }
}
const mover = (dias) => { desde.value = sumarDias(desde.value, dias); cargar() }
const irAHoy = () => { desde.value = lunesDe(hoy); cargar() }
const cerrarDetalle = () => { otAbierta.value = null; cargar() }

let timer = null
onMounted(() => { cargar(); timer = setInterval(() => { if (!otAbierta.value) cargar() }, 60000) })
onBeforeUnmount(() => clearInterval(timer))
</script>

<style scoped>
.tg { display: grid; gap: 14px; max-width: 1400px; margin: 0 auto; }
.tg__top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.tg__titulo { margin: 0; }
.tg__sub { margin: 4px 0 0; color: var(--muted); font-size: .85rem; max-width: 680px; }
.tg__nav { display: flex; gap: 6px; align-items: center; }
.tg__sel { min-height: 30px; padding: 3px 8px; font-size: .82rem; width: auto; }
.tg__grilla { padding: 0; overflow-x: auto; }
.tg__fila, .tg__persona { display: grid; grid-template-columns: 160px 1fr; min-width: 760px; }
.tg__cab { position: sticky; top: 0; background: var(--surface); border-bottom: 1px solid var(--border-soft); }
.tg__cab { grid-template-columns: 160px repeat(var(--n), 1fr); }
.tg__vuelven { grid-template-columns: 160px repeat(var(--n), 1fr); border-bottom: 1px dashed var(--border-soft); }
.tg__dia { display: grid; justify-items: center; padding: 8px 2px; border-left: 1px solid var(--border-soft); font-size: .82rem; }
.tg__dia span { color: var(--muted); font-size: .75rem; }
.tg__dia small { font-size: .7rem; color: var(--ok, #15803d); }
.tg__dia small.tg__lleno { color: var(--danger, #b91c1c); }
.tg__dia--hoy { background: color-mix(in srgb, var(--primary, #2563eb) 10%, transparent); }
.tg__dia--cerrado, .tg__dia--pasado { opacity: .55; }
.tg__nombre { padding: 10px 12px; display: grid; align-content: center; gap: 1px; }
.tg__nombre small { color: var(--muted); font-size: .72rem; }
.tg__celda-v { border-left: 1px solid var(--border-soft); padding: 3px; display: grid; gap: 3px; align-content: start; min-height: 30px; }
.tg__vuelve { border: 1px solid var(--c); color: var(--c); background: transparent; border-radius: 12px; font-size: .72rem; padding: 1px 6px; cursor: pointer; }
.tg__persona { border-bottom: 1px solid var(--border-soft); grid-template-rows: auto auto; }
.tg__persona .tg__nombre { grid-row: 1 / 3; }
.tg__barras { display: grid; grid-template-columns: repeat(var(--n), 1fr); gap: 3px 0; padding: 6px 0 2px; position: relative; }
.tg__fondo { border-left: 1px solid var(--border-soft); }
.tg__fondo--hoy { background: color-mix(in srgb, var(--primary, #2563eb) 7%, transparent); }
.tg__fondo--cerrado { background: repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--muted) 12%, transparent) 6px 12px); }
.tg__barra { z-index: 1; margin: 0 2px; border: 0; border-radius: 5px; color: #fff; font-size: .75rem; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 0 8px; overflow: hidden; white-space: nowrap; cursor: pointer; text-align: left; }
.tg__barra:hover { filter: brightness(1.12); }
.tg__barra--turno { background: color-mix(in srgb, var(--muted) 35%, var(--surface)); color: var(--text); cursor: default; justify-content: flex-start; }
.tg__libres { display: grid; grid-template-columns: repeat(var(--n), 1fr); font-size: .7rem; color: var(--muted); }
.tg__libre { text-align: center; padding: 2px 0 4px; border-left: 1px solid var(--border-soft); }
.tg__libre--cero { color: var(--danger, #b91c1c); font-weight: 600; }
.tg__pie { display: flex; gap: 14px; align-items: center; padding: 10px 12px; flex-wrap: wrap; }
.tg__pie a.btn-primary { color: #fff; }
.tg__pie small { color: var(--muted); }
.tg__esperas h3 { margin: 0 0 4px; }
.tg__esperas ul { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 6px; }
.tg__esperas li { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.tg__chipot { border: 0; background: var(--c); color: #fff; border-radius: 5px; padding: 2px 8px; font-weight: 700; cursor: pointer; }
.tg__e-patente { font-family: var(--font-mono); }
.tg__venc { color: var(--danger, #b91c1c); font-weight: 600; }
</style>
