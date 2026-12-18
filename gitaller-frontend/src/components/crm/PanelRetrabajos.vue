<template>
  <section class="pt">
    <div v-if="est" class="pt__kpis">
      <KpiCard label="Retrabajos" :value="est.retrabajos" :sub="`En los últimos 12 meses (${est.ots} OT)`" :tone="est.retrabajos ? 'warn' : 'ok'" />
      <KpiCard label="% sobre las OT" :value="est.pct == null ? '—' : est.pct + ' %'" sub="Retrabajos / OT abiertas" />
      <div class="card pt__top"><h3>Componentes</h3>
        <p v-if="!est.por_componente.length" class="sub">—</p>
        <ul v-else><li v-for="c in est.por_componente.slice(0, 5)" :key="c.componente"><span>{{ c.componente }}</span><strong>{{ c.n }}</strong></li></ul>
      </div>
      <div class="card pt__top"><h3>Operarios</h3>
        <p v-if="!est.por_operario.length" class="sub">—</p>
        <ul v-else><li v-for="c in est.por_operario.slice(0, 5)" :key="c.operario"><span>{{ c.operario }}</span><strong>{{ c.n }}</strong></li></ul>
      </div>
    </div>

    <div class="pt__barra"><input v-model="q" type="text" class="pt__buscar" placeholder="Buscar por OT, patente o cliente…" @input="buscar" />
      <BotonExportar titulo="Retrabajos" :columnas="columnasExport" :filas="lista" /></div>

    <div class="card">
      <p v-if="cargando" class="sub">Cargando…</p>
      <p v-else-if="!lista.length" class="empty-state">No hay retrabajos registrados. Se marcan al abrir la OT ("es un retrabajo").</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>OT</th><th>OT original</th><th>Cliente / unidad</th><th>Componente</th><th>Operario</th><th>Solución</th><th></th></tr></thead>
        <tbody>
          <tr v-for="r in lista" :key="r.ot">
            <td><strong>{{ r.ot }}</strong><br /><small class="sub">{{ fechaCorta((r.fecha_apertura || '').slice(0, 10)) }}</small></td>
            <td>{{ r.ot_origen || '—' }}</td>
            <td>{{ r.cliente }} <span class="patente">{{ r.patente }}</span></td>
            <td>{{ r.componente || '—' }}</td>
            <td>{{ r.operario || '—' }}</td>
            <td class="pt__sol">{{ r.solucion || '—' }}</td>
            <td><button class="btn btn-sm" :class="r.completo ? 'btn-ghost' : 'btn-primary'" @click="abrir(r)">{{ r.completo ? 'Ver / editar' : 'Completar' }}</button></td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <div v-if="det" class="modal-overlay" @click.self="det = null">
      <form class="modal-content" style="max-width: 560px;" @submit.prevent="guardar">
        <button type="button" class="close-btn" @click="det = null" aria-label="Cerrar">&times;</button>
        <h2>Retrabajo OT {{ det.ot }}</h2>
        <p v-if="det.ot_origen" class="sub">Repite el trabajo de la OT {{ det.ot_origen }}<template v-if="det.tareas_origen.length">: {{ det.tareas_origen.join(' · ') }}</template>.</p>
        <p v-else class="sub">La OT no tiene indicada la OT original. Se puede cargar igual el análisis.</p>
        <div class="form-group"><label>Componente o sistema que falló</label><input v-model="f.componente" maxlength="120" placeholder="Ej.: embrague, inyectores, frenos" required /></div>
        <div class="form-group"><label>Reparación original</label><input v-model="f.reparacion_origen" maxlength="300" /></div>
        <div class="form-group">
          <label>Operario que hizo el trabajo original</label>
          <select v-model="f.operario_legajo">
            <option value="">Sin asignar</option>
            <option v-for="o in det.operarios_sugeridos" :key="o.legajo" :value="o.legajo">{{ o.nombre }} (de la OT original)</option>
            <option v-for="o in otrosOperarios" :key="o.legajo" :value="o.legajo">{{ o.nombre }}</option>
          </select>
        </div>
        <div class="form-group"><label>Causa</label><textarea v-model="f.causa" rows="2" maxlength="500"></textarea></div>
        <div class="form-group"><label>Solución aplicada</label><textarea v-model="f.solucion" rows="2" maxlength="800"></textarea></div>
        <p v-if="error" class="error-msg">{{ error }}</p>
        <div class="pt__acc"><button type="button" class="btn btn-ghost" @click="det = null">Cancelar</button><button v-can="'crm_gestionar'" class="btn btn-primary" :disabled="enviando">Guardar</button></div>
      </form>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import KpiCard from '../common/KpiCard.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { fechaCorta } from '../../utils/esperas.js'

const { fetchJSON } = useApi()
const toast = useToast()
const lista = ref([]), est = ref(null), q = ref(''), cargando = ref(false)
const det = ref(null), f = ref({}), error = ref(''), enviando = ref(false), legajos = ref([])
let t = null

const columnasExport = [
  { t: 'OT', v: 'ot' }, { t: 'Apertura', v: 'fecha_apertura', tipo: 'fecha' }, { t: 'OT original', v: 'ot_origen' }, { t: 'Cliente', v: 'cliente' }, { t: 'Patente', v: 'patente' },
  { t: 'Componente', v: 'componente' }, { t: 'Reparación original', v: 'reparacion_origen' }, { t: 'Operario', v: 'operario' }, { t: 'Causa', v: 'causa' }, { t: 'Solución', v: 'solucion' }
]
const otrosOperarios = computed(() => legajos.value.filter(l => !(det.value?.operarios_sugeridos || []).some(o => o.legajo === l.legajo)))
const cargar = async () => {
  cargando.value = true
  try {
    est.value = await fetchJSON('/crm/retrabajos/estadisticas')
    lista.value = await fetchJSON(`/crm/retrabajos${q.value ? '?q=' + encodeURIComponent(q.value) : ''}`)
  } catch (err) { toast.error(errMsg(err)) } finally { cargando.value = false }
}
const buscar = () => { clearTimeout(t); t = setTimeout(cargar, 300) }
const abrir = async (r) => {
  error.value = ''
  try {
    det.value = await fetchJSON(`/crm/retrabajos/${r.ot}`)
    const d = det.value.detalle || {}
    f.value = { componente: d.componente || '', reparacion_origen: d.reparacion_origen || (det.value.tareas_origen[0] || ''), operario_legajo: d.operario_legajo || (det.value.operarios_sugeridos.length === 1 ? det.value.operarios_sugeridos[0].legajo : ''), causa: d.causa || '', solucion: d.solucion || '' }
    if (!legajos.value.length) legajos.value = (await fetchJSON('/legajos')).filter(l => l.rol === 'mecanico')
  } catch (err) { toast.error(errMsg(err)) }
}
const guardar = async () => {
  enviando.value = true; error.value = ''
  try { await fetchJSON(`/crm/retrabajos/${det.value.ot}`, { method: 'PUT', body: JSON.stringify(f.value) }); toast.success('Retrabajo guardado'); det.value = null; await cargar() }
  catch (err) { error.value = errMsg(err) } finally { enviando.value = false }
}
onMounted(cargar)
</script>

<style scoped>
.pt { display: grid; gap: 12px; }
.pt__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
.pt__top h3 { margin: 0 0 6px; font-size: .9rem; }
.pt__top ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 3px; font-size: .85rem; }
.pt__top li { display: flex; justify-content: space-between; gap: 8px; }
.pt__barra { display: flex; gap: 8px; flex-wrap: wrap; justify-content: space-between; }
.pt__buscar { max-width: 360px; }
.pt__sol { max-width: 260px; }
.pt__acc { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.error-msg { color: var(--danger, #b91c1c); font-size: .85rem; }
</style>
