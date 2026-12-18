<template>
  <section class="pr">
    <div v-if="resumen" class="pr__kpis">
      <KpiCard label="Reclamos abiertos" :value="resumen.abiertos" :tone="resumen.abiertos ? 'warn' : 'ok'" />
      <KpiCard label="Acciones vencidas" :value="resumen.acciones_vencidas" :tone="resumen.acciones_vencidas ? 'danger' : 'ok'" sub="Sin cumplir y pasadas de fecha" />
      <KpiCard label="Cumplimiento en plazo" :value="resumen.cumplimiento_pct == null ? '—' : resumen.cumplimiento_pct + ' %'" sub="Acciones cumplidas dentro de su fecha" />
      <KpiCard label="Resueltos este mes" :value="resumen.resueltos_mes" :sub="resumen.dias_promedio != null ? `Tardan ${resumen.dias_promedio} días en promedio` : ''" />
    </div>

    <div class="pr__barra">
      <div class="pr__chips" role="group" aria-label="Estado">
        <button class="chip" :class="{ on: estado === 'abierto' }" @click="estado = 'abierto'; cargar()">Abiertos</button>
        <button class="chip" :class="{ on: estado === 'resuelto' }" @click="estado = 'resuelto'; cargar()">Resueltos</button>
        <button class="chip" :class="{ on: estado === '' }" @click="estado = ''; cargar()">Todos</button>
      </div>
      <div class="pr__der">
        <BotonExportar titulo="Reclamos de clientes" :subtitulo="estado ? (estado === 'abierto' ? 'Abiertos' : 'Resueltos') : 'Todos'" :columnas="columnasExport" :filas="lista" />
        <button v-can="'crm_gestionar'" class="btn btn-primary btn-sm" @click="nuevo = true">+ Nuevo reclamo</button>
      </div>
    </div>

    <div class="card">
      <p v-if="cargando" class="sub">Cargando…</p>
      <p v-else-if="!lista.length" class="empty-state">No hay reclamos para mostrar.</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>Fecha</th><th>Cliente</th><th>Unidad / OT</th><th>Reclamo</th><th>Acciones</th><th></th></tr></thead>
        <tbody>
          <tr v-for="r in lista" :key="r.id">
            <td>{{ fechaCorta(r.fecha) }}</td>
            <td>{{ r.cliente }}</td>
            <td><span v-if="r.patente" class="patente">{{ r.patente }}</span><small v-if="r.ot" class="sub"> OT {{ r.ot }}</small></td>
            <td class="pr__desc">{{ r.descripcion }}</td>
            <td><span :class="{ 'pr__venc': r.acciones_vencidas }">{{ r.acciones - r.acciones_pendientes }}/{{ r.acciones }} cumplidas<template v-if="r.acciones_vencidas"> · {{ r.acciones_vencidas }} vencida(s)</template></span></td>
            <td><button class="btn btn-sm btn-ghost" @click="abrir(r.id)">{{ r.estado === 'abierto' ? 'Gestionar' : 'Ver' }}</button></td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <!-- Alta -->
    <div v-if="nuevo" class="modal-overlay" @click.self="nuevo = false">
      <form class="modal-content" style="max-width: 480px;" @submit.prevent="crear">
        <button type="button" class="close-btn" @click="nuevo = false" aria-label="Cerrar">&times;</button>
        <h2>Nuevo reclamo</h2>
        <div class="form-group"><label>Patente de la unidad</label><input v-model="f.patente" placeholder="Opcional si indicás el cliente" @input="f.patente = f.patente.toUpperCase()" /></div>
        <div class="form-group"><label>Cliente</label><input v-model="f.cliente_nombre" placeholder="Se completa solo con la patente" /></div>
        <div class="form-grid">
          <div class="form-group"><label>OT relacionada</label><input v-model="f.ot" placeholder="Opcional" /></div>
          <div class="form-group"><label>Canal</label>
            <select v-model="f.canal"><option value="">—</option><option>Teléfono</option><option>WhatsApp</option><option>En el taller</option><option>Correo</option><option>Encuesta</option></select>
          </div>
        </div>
        <div class="form-group"><label>¿Qué reclama el cliente?</label><textarea v-model="f.descripcion" rows="3" maxlength="1500" required></textarea></div>
        <p v-if="error" class="error-msg">{{ error }}</p>
        <div class="pr__acc"><button type="button" class="btn btn-ghost" @click="nuevo = false">Cancelar</button><button class="btn btn-primary" :disabled="enviando">Registrar</button></div>
      </form>
    </div>

    <!-- Detalle -->
    <div v-if="det" class="modal-overlay" @click.self="det = null">
      <div class="modal-content" style="max-width: 620px;">
        <button class="close-btn" @click="det = null" aria-label="Cerrar">&times;</button>
        <h2>Reclamo de {{ det.cliente }} <small class="sub">{{ fechaCorta(det.fecha) }}</small></h2>
        <p><span v-if="det.patente" class="patente">{{ det.patente }}</span> <small v-if="det.ot" class="sub">OT {{ det.ot }}</small> <small v-if="det.canal" class="sub">· {{ det.canal }}</small></p>
        <p>{{ det.descripcion }}</p>
        <h3>Acciones a realizar</h3>
        <p v-if="!det.acciones.length" class="sub">Todavía no hay acciones definidas.</p>
        <ul class="pr__acciones">
          <li v-for="a in det.acciones" :key="a.id" :class="{ cumplida: a.cumplida_en, vencida: !a.cumplida_en && a.fecha_compromiso && a.fecha_compromiso < hoy }">
            <div><strong>{{ a.accion }}</strong><br /><small class="sub">Responsable: {{ a.responsable }}<template v-if="a.fecha_compromiso"> · para el {{ fechaCorta(a.fecha_compromiso) }}</template><template v-if="a.cumplida_en"> · cumplida por {{ a.cumplida_por }}</template></small></div>
            <button v-if="!a.cumplida_en && det.estado === 'abierto'" v-can="'crm_gestionar'" class="btn btn-sm btn-ghost" @click="cumplir(a)">Cumplida</button>
          </li>
        </ul>
        <form v-if="det.estado === 'abierto'" v-can="'crm_gestionar'" class="pr__nueva" @submit.prevent="agregar">
          <input v-model="a.accion" placeholder="Nueva acción" required maxlength="500" />
          <input v-model="a.responsable" placeholder="Responsable" required maxlength="80" />
          <input v-model="a.fecha_compromiso" type="date" :min="hoy" aria-label="Fecha de compromiso" />
          <button class="btn btn-sm">Agregar</button>
        </form>
        <p v-if="error" class="error-msg">{{ error }}</p>
        <template v-if="det.estado === 'abierto'">
          <div v-can="'crm_gestionar'" class="form-group"><label>Cómo se resolvió</label><textarea v-model="resolucion" rows="2" maxlength="800"></textarea></div>
          <div v-can="'crm_gestionar'" class="pr__acc"><button class="btn btn-primary" :disabled="enviando" @click="resolver">Marcar como resuelto</button></div>
        </template>
        <p v-else class="pr__res"><strong>Resuelto:</strong> {{ det.resolucion }}</p>
      </div>
    </div>
  </section>
</template>

<script setup>
import BotonExportar from '../common/BotonExportar.vue'
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import KpiCard from '../common/KpiCard.vue'
import { hoyIso, fechaCorta } from '../../utils/esperas.js'

const { fetchJSON } = useApi()
const toast = useToast()
const hoy = hoyIso()
const estado = ref('abierto'), lista = ref([]), resumen = ref(null), cargando = ref(false)
const nuevo = ref(false), det = ref(null), enviando = ref(false), error = ref('')
const f = ref({ patente: '', cliente_nombre: '', ot: '', canal: '', descripcion: '' })
const a = ref({ accion: '', responsable: '', fecha_compromiso: '' })
const resolucion = ref('')

const cargar = async () => {
  cargando.value = true
  try {
    resumen.value = await fetchJSON('/crm/reclamos/resumen')
    lista.value = await fetchJSON(`/crm/reclamos${estado.value ? '?estado=' + estado.value : ''}`)
  } catch (err) { toast.error(errMsg(err)) } finally { cargando.value = false }
}
const abrir = async (id) => { error.value = ''; resolucion.value = ''; try { det.value = await fetchJSON(`/crm/reclamos/${id}`) } catch (err) { toast.error(errMsg(err)) } }
const accion = async (fn) => { enviando.value = true; error.value = ''; try { await fn() } catch (err) { error.value = errMsg(err) } finally { enviando.value = false } }
const crear = () => accion(async () => {
  await fetchJSON('/crm/reclamos', { method: 'POST', body: JSON.stringify(f.value) })
  nuevo.value = false; f.value = { patente: '', cliente_nombre: '', ot: '', canal: '', descripcion: '' }
  toast.success('Reclamo registrado'); await cargar()
})
const agregar = () => accion(async () => {
  await fetchJSON(`/crm/reclamos/${det.value.id}/acciones`, { method: 'POST', body: JSON.stringify(a.value) })
  a.value = { accion: '', responsable: a.value.responsable, fecha_compromiso: '' }
  await abrir(det.value.id); await cargar()
})
const cumplir = (x) => accion(async () => { await fetchJSON(`/crm/reclamos/acciones/${x.id}/cumplir`, { method: 'POST', body: JSON.stringify({}) }); await abrir(det.value.id); await cargar() })
const resolver = () => accion(async () => {
  await fetchJSON(`/crm/reclamos/${det.value.id}/resolver`, { method: 'POST', body: JSON.stringify({ resolucion: resolucion.value }) })
  toast.success('Reclamo resuelto'); det.value = null; await cargar()
})
onMounted(cargar)

const columnasExport = [
  { t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Cliente', v: 'cliente' }, { t: 'Patente', v: 'patente' }, { t: 'OT', v: 'ot' }, { t: 'Canal', v: 'canal' },
  { t: 'Reclamo', v: 'descripcion' }, { t: 'Estado', v: 'estado' }, { t: 'Acciones', v: 'acciones', tipo: 'entero' }, { t: 'Pendientes', v: 'acciones_pendientes', tipo: 'entero' },
  { t: 'Vencidas', v: 'acciones_vencidas', tipo: 'entero' }, { t: 'Resolución', v: 'resolucion' }
]
</script>

<style scoped>
.chip { border: 1px solid var(--border); background: var(--surface); cursor: pointer; padding: 4px 12px; font: inherit; font-size: .82rem; font-weight: 500; }
.chip.on { background: var(--primary, #2563eb); border-color: var(--primary, #2563eb); color: #fff; }
.pr { display: grid; gap: 12px; }
.pr__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
.pr__der { display: flex; gap: 8px; align-items: center; }
.pr__barra { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.pr__chips { display: flex; gap: 6px; }
.pr__desc { max-width: 340px; }
.pr__venc { color: var(--danger, #b91c1c); font-weight: 600; }
.pr__acc { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.pr__acciones { list-style: none; margin: 0 0 10px; padding: 0; display: grid; gap: 6px; }
.pr__acciones li { display: flex; justify-content: space-between; gap: 8px; align-items: center; border-left: 3px solid var(--muted); padding: 4px 8px; background: color-mix(in srgb, var(--muted) 7%, transparent); }
.pr__acciones li.cumplida { border-left-color: var(--ok, #15803d); opacity: .75; }
.pr__acciones li.vencida { border-left-color: var(--danger, #b91c1c); }
.pr__nueva { display: grid; grid-template-columns: 2fr 1fr auto auto; gap: 6px; margin-bottom: 12px; }
.pr__res { background: color-mix(in srgb, var(--ok, #15803d) 8%, transparent); padding: 8px; border-radius: 6px; }
.error-msg { color: var(--danger, #b91c1c); font-size: .85rem; }
@media (max-width: 640px) { .pr__nueva { grid-template-columns: 1fr; } }
</style>
