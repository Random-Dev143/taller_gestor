<template>
  <div class="jt">
    <header class="jt__top">
      <div>
        <h2 class="jt__titulo">Equipo del taller</h2>
        <p class="jt__sub">Qué está haciendo cada mecánico ahora, qué tiene pendiente y cuántas horas libres le quedan hoy.</p>
      </div>
      <div class="jt__acciones">
        <router-link v-if="puede('tarea_ver_propias')" to="/mecanico" class="btn btn-ghost btn-sm"><AppIcon name="wrench" /> Mi vista de mecánico</router-link>
        <button class="btn btn-ghost btn-sm" :disabled="cargando" @click="cargar">Actualizar</button>
      </div>
    </header>

    <div v-if="cargando && !datos" class="loading-state"><div class="spinner"></div>Cargando al equipo...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>

    <template v-else-if="datos">
      <div class="jt__chips" role="group" aria-label="Filtrar por estado">
        <button v-for="c in chips" :key="c.clave" :class="['jt__chip', `jt__chip--${c.clave}`, { 'is-on': filtro === c.clave }]" @click="filtro = filtro === c.clave ? '' : c.clave">
          <strong>{{ c.n }}</strong> {{ c.texto }}
        </button>
      </div>

      <p v-if="!datos.mecanicos.length" class="empty-state">No hay mecánicos ni jefe de taller cargados en Legajos.</p>

      <section class="jt__grid">
        <article v-for="m in visibles" :key="m.legajo" class="card jt__m" :class="`jt__m--${m.estado}`">
          <header class="jt__m-cab">
            <div>
              <strong class="jt__m-nombre">{{ m.nombre }}</strong>
              <small>{{ m.rol === 'jefe' ? 'Jefe de taller' : 'Mecánico' }}</small>
            </div>
            <span :class="['jt__estado', `jt__estado--${m.estado}`]">{{ textoEstado(m.estado) }}</span>
          </header>

          <button v-if="m.ahora" class="jt__ahora" :style="{ '--c': colorOt(m.ahora.ot) }" @click="otAbierta = m.ahora.ot">
            <span class="jt__ot">{{ m.ahora.ot }}</span>
            <span class="jt__ahora-txt">
              <b>{{ m.ahora.descripcion }}</b>
              <small>{{ m.ahora.patente }} · {{ $modelo(m.ahora.unidad) }}</small>
              <small>Desde las {{ hora(m.ahora.desde) }} · hace {{ duracion(m.ahora.desde) }}<template v-if="m.ahora.horas_estimadas"> · estimado {{ m.ahora.horas_estimadas }} h</template></small>
            </span>
          </button>

          <ul v-if="m.pendientes.length" class="jt__pend">
            <li v-for="p in m.pendientes" :key="p.actividad_id">
              <button class="jt__pot" :style="{ '--c': colorOt(p.ot) }" @click="otAbierta = p.ot">{{ p.ot }}</button>
              <span class="jt__pdesc">{{ p.descripcion }}</span>
              <small v-if="p.estado === 'Pausada'" class="jt__pausa">pausada</small>
              <small v-if="p.horas_estimadas" class="jt__pest">{{ p.horas_estimadas }} h</small>
            </li>
          </ul>
          <p v-else-if="!m.ahora" class="jt__libre-txt">Sin tareas asignadas.</p>

          <footer class="jt__m-pie">
            <span title="Horas registradas hoy">Hoy trabajó <b>{{ horasTxt(m.horas_hoy) }}</b></span>
            <span v-if="libresHoy(m) !== null" :class="{ 'jt__sin-lugar': libresHoy(m) <= 0 }">{{ libresHoy(m) > 0 ? `${libresHoy(m)} h libres hoy` : 'Sin lugar hoy' }}</span>
            <button v-if="puede('tarea_gestionar_todas')" class="btn btn-sm btn-primary jt__asignar" @click="pedirOt(m)">+ Asignar tarea</button>
          </footer>
        </article>
      </section>

      <section class="card jt__ctl">
        <h3>Listas para controlar <span v-if="listas.length" class="jt__n">{{ listas.length }}</span></h3>
        <p v-if="!listas.length" class="jt__sub">No hay órdenes esperando control.</p>
        <ul v-else class="jt__listas">
          <li v-for="o in listas" :key="o.ot">
            <button class="jt__pot" :style="{ '--c': colorOt(o.ot) }" @click="otAbierta = o.ot">{{ o.ot }}</button>
            <span class="jt__lcli">{{ o.cliente }}<small>{{ o.patente }} · {{ $modelo(o.unidad) }}</small></span>
            <button v-if="puede('ot_controlar')" class="btn btn-sm btn-success" :disabled="controlando === o.ot" @click="controlar(o)">Controlar</button>
          </li>
        </ul>
      </section>
    </template>

    <!-- Elegir la OT a la que se le asigna la tarea -->
    <div v-if="elegir" class="modal-overlay" @click.self="elegir = null">
      <div class="modal-content jt__elegir">
        <button class="close-btn" @click="elegir = null" aria-label="Cerrar">&times;</button>
        <h2>Asignar tarea a {{ elegir.nombre }}</h2>
        <input v-model="qOt" type="search" class="form-control" placeholder="Buscar OT, patente o cliente…" aria-label="Buscar OT" />
        <p v-if="!otsFiltradas.length" class="jt__sub">No hay órdenes abiertas{{ qOt ? ' con ese dato' : '' }}.</p>
        <ul class="jt__ots">
          <li v-for="o in otsFiltradas" :key="o.ot">
            <button @click="elegirOt(o)">
              <span class="jt__pot" :style="{ '--c': colorOt(o.ot) }">{{ o.ot }}</span>
              <span class="jt__lcli">{{ o.cliente }}<small>{{ o.patente }} · {{ $modelo(o.unidad) }}</small></span>
            </button>
          </li>
        </ul>
      </div>
    </div>

    <ModalAsignar v-if="asignando" :ot="asignando.ot" :mecanicos="mecanicos" :mecanico-inicial="asignando.legajo" @close="asignando = null" @confirm="confirmarAsignacion" />
    <ModalDetalleOT v-if="otAbierta" :ot-id="String(otAbierta)" :es-jefe="true" @close="cerrarDetalle" />
    <ModalDatosOT v-if="fichaIncompleta" :ot="fichaIncompleta" @close="fichaIncompleta = ''; cargar()" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useApi } from '../composables/useApi'
import { useAuthStore } from '../stores/useAuthStore'
import { useAlCambiar } from '../composables/useCambios'
import { useToast, errMsg } from '../composables/useToast'
import AppIcon from '../components/common/AppIcon.vue'
import ModalAsignar from '../components/jefe/ModalAsignar.vue'
import ModalDetalleOT from '../components/asesor/ModalDetalleOT.vue'
import ModalDatosOT from '../components/asesor/ModalDatosOT.vue'
import { armarLineaTiempo, colorOt } from '../utils/lineaTiempo.js'
import { hoyIso } from '../utils/esperas.js'
import { textoEstado, hora, duracion, horasTxt, contarEstados } from '../utils/equipoTaller.js'

// Vista del jefe de taller (pensada también para el celular): qué hace cada mecánico, qué tiene pendiente, horas libres de hoy,
// asignar tareas dentro de una OT y controlar las órdenes terminadas.
const { fetchJSON } = useApi()
const toast = useToast()
const authStore = useAuthStore()
const permisos = computed(() => authStore.usuario?.permisos || [])
const puede = (p) => permisos.value.includes(p)

const datos = ref(null)
const libres = ref(new Map())   // legajo → horas libres hoy
const listas = ref([])
const mecanicos = ref([])
const cargando = ref(false)
const error = ref('')
const filtro = ref('')
const otAbierta = ref(null)
const elegir = ref(null)
const asignando = ref(null)
const abiertas = ref([])
const qOt = ref('')
const controlando = ref('')

const chips = computed(() => {
  const c = contarEstados(datos.value ? datos.value.mecanicos : [])
  return [
    { clave: 'trabajando', n: c.trabajando, texto: 'trabajando' },
    { clave: 'con_tareas', n: c.con_tareas, texto: 'con tareas' },
    { clave: 'libre', n: c.libre, texto: 'libres' }
  ]
})
const visibles = computed(() => (datos.value ? datos.value.mecanicos.filter(m => !filtro.value || m.estado === filtro.value) : []))
const libresHoy = (m) => (libres.value.has(m.legajo) ? libres.value.get(m.legajo) : null)

const cargar = async () => {
  cargando.value = true; error.value = ''
  try {
    const hoy = hoyIso()
    const [eq, cap, ots, leg] = await Promise.all([
      fetchJSON('/actividades/equipo'),
      fetchJSON(`/turnos/capacidad?desde=${hoy}&hasta=${hoy}`).catch(() => null),
      fetchJSON('/ordenes?estado=activas&filtro=listas&limit=100').catch(() => ({ data: [] })),
      fetchJSON('/legajos').catch(() => [])
    ])
    datos.value = eq
    listas.value = ots.data || []
    mecanicos.value = (leg || []).filter(l => l.rol === 'mecanico' || l.rol === 'jefe')
    const m = new Map()
    if (cap) { const lt = armarLineaTiempo(cap); for (const f of lt.filas) { const l = f.libres[0]; if (l && l.capacidad > 0) m.set(f.legajo, Math.round(l.libres * 10) / 10) } }
    libres.value = m
  } catch (err) { error.value = 'No se pudo cargar al equipo: ' + errMsg(err) }
  finally { cargando.value = false }
}

// Asignar una tarea: primero se elige la OT, después se completa la tarea (con el mecánico ya elegido).
const pedirOt = async (m) => {
  qOt.value = ''; elegir.value = { legajo: m.legajo, nombre: m.nombre }
  try { abiertas.value = (await fetchJSON('/ordenes?estado=activas&limit=100')).data.filter(o => o.estado_actual !== 'Finalizada' && !o.controlada) } catch (err) { toast.error(errMsg(err)) }
}
const otsFiltradas = computed(() => {
  const q = qOt.value.trim().toLowerCase()
  return abiertas.value.filter(o => !q || [o.ot, o.patente, o.cliente].some(v => String(v || '').toLowerCase().includes(q)))
})
const elegirOt = (o) => { asignando.value = { ot: String(o.ot), legajo: elegir.value.legajo }; elegir.value = null }

const legajoJefe = () => authStore.usuario?.legajo || localStorage.getItem('legajoJefe') || ''
const confirmarAsignacion = async (d) => {
  try {
    await fetchJSON(`/actividades/orden/${asignando.value.ot}`, {
      method: 'POST',
      body: JSON.stringify({ legajos_mecanicos: d.legajos_mecanicos, descripcion: d.descripcion, tiempo_estimado: d.tiempo_estimado, jefe_legajo: legajoJefe(), es_rutina: d.es_rutina || false, clase_servicio: d.clase_servicio, srt_id: d.srt_id, es_servicio: d.es_servicio })
    })
    toast.success('Tarea asignada')
    asignando.value = null
    cargar()
  } catch (err) { toast.error(errMsg(err)) }
}

const fichaIncompleta = ref('')
const controlar = async (o) => {
  if (!confirm(`¿Confirmar finalización de la OT ${o.ot}?`)) return
  controlando.value = o.ot
  try {
    await fetchJSON(`/ordenes/${o.ot}/controlar`, { method: 'POST', body: JSON.stringify({ jefe_legajo: legajoJefe() || prompt('Ingresá tu legajo para firmar el control:') || '' }) })
    toast.success(`OT ${o.ot} controlada`)
    cargar()
  } catch (err) {
    toast.error(errMsg(err))
    if (err && Array.isArray(err.faltantes) && err.faltantes.length) fichaIncompleta.value = String(o.ot)
  } finally { controlando.value = '' }
}
const cerrarDetalle = () => { otAbierta.value = null; cargar() }

let timer = null
onMounted(() => { cargar(); timer = setInterval(() => { if (!otAbierta.value && !asignando.value && !elegir.value) cargar() }, 60000) })
onBeforeUnmount(() => clearInterval(timer))
useAlCambiar(['ot', 'turnos'], () => { if (!otAbierta.value && !asignando.value && !elegir.value) return cargar() })
</script>

<style scoped>
.jt { display: grid; gap: 14px; max-width: 1200px; margin: 0 auto; }
.jt__top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.jt__titulo { margin: 0; }
.jt__sub { margin: 4px 0 0; color: var(--muted); font-size: .85rem; }
.jt__acciones { display: flex; gap: 8px; flex-wrap: wrap; }
.jt__chips { display: flex; gap: 8px; flex-wrap: wrap; }
.jt__chip { border: 1px solid var(--border-soft); background: var(--surface); color: var(--text); border-radius: 999px; padding: 8px 14px; font-size: .9rem; cursor: pointer; min-height: 40px; }
.jt__chip.is-on { border-color: var(--primary, #2563eb); box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary, #2563eb) 30%, transparent); }
.jt__chip--trabajando strong { color: #22c55e; } .jt__chip--con_tareas strong { color: #f59e0b; } .jt__chip--libre strong { color: #60a5fa; }
.jt__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.jt__m { display: grid; gap: 10px; align-content: start; padding: 14px; border-left: 4px solid var(--border-soft); }
.jt__m--trabajando { border-left-color: #22c55e; } .jt__m--con_tareas { border-left-color: #f59e0b; } .jt__m--libre { border-left-color: #60a5fa; }
.jt__m-cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.jt__m-nombre { display: block; font-size: 1.05rem; }
.jt__m-cab small { color: var(--muted); }
.jt__estado { border-radius: 999px; padding: 3px 10px; font-size: .78rem; font-weight: 650; white-space: nowrap; }
.jt__estado--trabajando { background: rgba(34, 197, 94, .18); color: #4ade80; }
.jt__estado--con_tareas { background: rgba(245, 158, 11, .2); color: #fbbf24; }
.jt__estado--libre { background: rgba(96, 165, 250, .18); color: #60a5fa; }
.jt__ahora { display: flex; gap: 10px; align-items: flex-start; text-align: left; width: 100%; border: 1px solid var(--c); background: color-mix(in srgb, var(--c) 12%, transparent); color: var(--text); border-radius: 10px; padding: 10px; cursor: pointer; }
.jt__ot { background: var(--c); color: #fff; border-radius: 6px; padding: 2px 8px; font-weight: 700; }
.jt__ahora-txt { display: grid; gap: 2px; min-width: 0; }
.jt__ahora-txt small { color: var(--muted); }
.jt__pend { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.jt__pend li, .jt__listas li { display: flex; gap: 8px; align-items: center; }
.jt__pot { border: 0; background: var(--c); color: #fff; border-radius: 6px; padding: 3px 9px; font-weight: 700; cursor: pointer; font-size: .82rem; }
.jt__pdesc { flex: 1; min-width: 0; font-size: .88rem; }
.jt__pausa { color: #fbbf24; } .jt__pest { color: var(--muted); }
.jt__libre-txt { margin: 0; color: var(--muted); font-size: .88rem; }
.jt__m-pie { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; font-size: .82rem; color: var(--muted); border-top: 1px solid var(--border-soft); padding-top: 8px; }
.jt__m-pie b { color: var(--text); }
.jt__sin-lugar { color: var(--danger, #b91c1c); font-weight: 600; }
.jt__asignar { margin-left: auto; min-height: 40px; }
.jt__ctl { padding: 14px; }
.jt__ctl h3 { margin: 0 0 8px; }
.jt__n { background: var(--primary, #2563eb); color: #fff; border-radius: 999px; padding: 0 8px; font-size: .8rem; }
.jt__listas { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.jt__lcli { flex: 1; display: grid; min-width: 0; }
.jt__lcli small { color: var(--muted); }
.jt__elegir { max-width: 520px; }
.jt__ots { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 6px; max-height: 50vh; overflow-y: auto; }
.jt__ots button { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; border: 1px solid var(--border-soft); background: transparent; color: var(--text); border-radius: 8px; padding: 10px; cursor: pointer; min-height: 48px; }
@media (max-width: 640px) { .jt__grid { grid-template-columns: 1fr; } }
</style>
