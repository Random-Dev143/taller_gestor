<template>
  <section class="pp">
    <div class="pp__barra">
      <div class="pp__chips" role="group" aria-label="Período">
        <button v-for="p in periodos" :key="p.clave" class="chip" :class="{ on: periodo === p.clave }" @click="periodo = p.clave; cargar()">{{ p.texto }}</button>
      </div>
      <select v-if="personas.length > 1" v-model="persona" class="pp__sel" aria-label="Persona" @change="cargar">
        <option v-for="p in personas" :key="p.id" :value="p.id">{{ p.nombre }}</option>
        <option value="todos">Comparar a todos</option>
      </select>
      <BotonExportar v-if="d" titulo="Producción por persona" :subtitulo="periodos.find(x => x.clave === periodo)?.texto || ''" :columnas="columnasExport" :filas="d.personas || [d]" />
    </div>

    <div v-if="cargando && !d" class="loading-state"><div class="spinner"></div>Calculando...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>

    <!-- Una persona -->
    <template v-else-if="d && d.usuario">
      <h3 class="pp__quien">{{ d.usuario.nombre }}<small v-if="!d.usuario.legajo" class="sub"> · sin legajo vinculado (las OT abiertas no se pueden atribuir)</small></h3>
      <div class="pp__kpis">
        <KpiCard label="Turnos dados" :value="d.turnos.creados" :sub="`${d.turnos.con_ot} llegaron a OT · ${d.turnos.no_asistio} no vinieron`" icon="calendar" />
        <KpiCard label="OT abiertas" :value="d.ordenes.abiertas" :sub="`${d.ordenes.controladas} controladas · ${moneda(d.ordenes.facturado)}`" icon="wrench" />
        <KpiCard label="Presupuestos" :value="d.presupuestos.subidos" :sub="`${d.presupuestos.aprobados} aprobados · ${moneda(d.presupuestos.monto_aprobado)} de ${moneda(d.presupuestos.monto)}`" icon="file" />
        <KpiCard label="Llamadas de posventa" :value="d.llamadas.realizadas" :sub="`${d.llamadas.agendados} terminaron en turno`" icon="phone" />
        <KpiCard label="Encuestas cargadas" :value="d.encuestas_cargadas" icon="target" />
        <KpiCard label="Reclamos cargados" :value="d.reclamos_cargados" />
      </div>
    </template>

    <!-- Comparativa -->
    <div v-else-if="d && d.personas" class="card">
      <div class="table-wrapper"><table>
        <thead><tr><th>Persona</th><th class="num">Turnos</th><th class="num">OT abiertas</th><th class="num">Presup.</th><th class="num">Aprobados</th><th class="num">Monto aprobado</th><th class="num">Llamadas</th><th class="num">Encuestas</th></tr></thead>
        <tbody><tr v-for="p in d.personas" :key="p.usuario.id">
          <td>{{ p.usuario.nombre }}</td><td class="num">{{ p.turnos.creados }}</td><td class="num">{{ p.ordenes.abiertas }}</td><td class="num">{{ p.presupuestos.subidos }}</td>
          <td class="num">{{ p.presupuestos.aprobados }}</td><td class="num">{{ moneda(p.presupuestos.monto_aprobado) }}</td><td class="num">{{ p.llamadas.realizadas }}</td><td class="num">{{ p.encuestas_cargadas }}</td>
        </tr></tbody>
      </table></div>
    </div>
  </section>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useAuthStore } from '../../stores/useAuthStore'
import KpiCard from '../common/KpiCard.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { hoyIso } from '../../utils/esperas.js'
import { sumarDias } from '../../utils/lineaTiempo.js'
import { moneda } from '../../utils/formato'

const { fetchJSON } = useApi()
const toast = useToast()
const authStore = useAuthStore()
const hoy = hoyIso()
const periodos = [{ clave: 'hoy', texto: 'Hoy' }, { clave: 'semana', texto: '7 días' }, { clave: 'mes', texto: 'Este mes' }, { clave: 'mes_ant', texto: 'Mes anterior' }]
const periodo = ref('mes'), persona = ref(String(authStore.usuario?.id || ''))
const personas = ref([]), d = ref(null), cargando = ref(false), error = ref('')

const rango = () => {
  if (periodo.value === 'hoy') return { desde: hoy, hasta: hoy }
  if (periodo.value === 'semana') return { desde: sumarDias(hoy, -6), hasta: hoy }
  if (periodo.value === 'mes') return { desde: hoy.slice(0, 8) + '01', hasta: hoy }
  const ultimo = sumarDias(hoy.slice(0, 8) + '01', -1)
  return { desde: ultimo.slice(0, 8) + '01', hasta: ultimo }
}
const cargar = async () => {
  cargando.value = true; error.value = ''
  try {
    const r = rango()
    d.value = await fetchJSON(`/crm/produccion?persona=${encodeURIComponent(persona.value)}&desde=${r.desde}&hasta=${r.hasta}`)
  } catch (err) { error.value = 'No se pudo cargar: ' + errMsg(err); toast.error(error.value) }
  finally { cargando.value = false }
}
onMounted(async () => {
  try { personas.value = await fetchJSON('/crm/personas') } catch (_) { /* sin lista: solo la propia */ }
  await cargar()
})
const columnasExport = [
  { t: 'Persona', v: (p) => p.usuario.nombre }, { t: 'Turnos creados', v: (p) => p.turnos.creados, tipo: 'entero' }, { t: 'OT abiertas', v: (p) => p.ordenes.abiertas, tipo: 'entero' },
  { t: 'Presupuestos subidos', v: (p) => p.presupuestos.subidos, tipo: 'entero' }, { t: 'Aprobados', v: (p) => p.presupuestos.aprobados, tipo: 'entero' },
  { t: 'Monto aprobado', v: (p) => p.presupuestos.monto_aprobado, tipo: 'moneda' }, { t: 'Llamadas', v: (p) => p.llamadas.realizadas, tipo: 'entero' }, { t: 'Encuestas cargadas', v: 'encuestas_cargadas', tipo: 'entero' }
]
</script>

<style scoped>
.chip { border: 1px solid var(--border); background: var(--surface); cursor: pointer; padding: 4px 12px; font: inherit; font-size: .82rem; font-weight: 500; }
.chip.on { background: var(--primary, #2563eb); border-color: var(--primary, #2563eb); color: #fff; }
.pp { display: grid; gap: 12px; }
.pp__barra { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.pp__chips { display: flex; gap: 6px; flex-wrap: wrap; }
.pp__sel { width: auto; min-height: 32px; }
.pp__quien { margin: 0; }
.pp__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
</style>
