<template>
  <section class="pi">
    <div class="pi__barra">
      <div class="pi__chips" role="group" aria-label="Unidad de negocio">
        <button class="chip" :class="{ on: negocio === 'taller' }" @click="negocio = 'taller'; cargar()">Taller</button>
        <button class="chip" :class="{ on: negocio === 'repuestos' }" @click="negocio = 'repuestos'; cargar()">Repuestos</button>
      </div>
      <input v-model="q" type="text" class="pi__buscar" placeholder="Buscar cliente…" @input="buscar" />
      <BotonExportar :titulo="`Clientes inactivos · ${negocio === 'taller' ? 'Taller' : 'Repuestos'}`" :columnas="columnasExport" :filas="r ? r.clientes : []" />
    </div>

    <div v-if="r" class="pi__kpis">
      <KpiCard label="Clientes que dejaron de venir" :value="r.total" :sub="`Más de ${r.meses} meses sin venir, con al menos ${r.visitas} visitas antes`" :tone="r.total ? 'warn' : 'ok'" icon="user" />
      <KpiCard label="Facturado histórico" :value="moneda(r.facturado_perdido)" sub="Lo que dejaron de traernos" tone="danger" icon="trend" />
    </div>

    <div class="card">
      <p v-if="cargando && !r" class="sub">Cargando…</p>
      <p v-else-if="error" class="empty-state">{{ error }}</p>
      <p v-else-if="r && !r.clientes.length" class="empty-state">No hay clientes que hayan dejado de venir con estos criterios. 🎉</p>
      <div v-else-if="r" class="table-wrapper"><table>
        <thead><tr><th>Cliente</th><th>Teléfono</th><th>Última visita</th><th>Sin venir</th><th>Visitas antes</th><th>Facturado</th><th></th></tr></thead>
        <tbody>
          <tr v-for="c in r.clientes" :key="c.cliente_id">
            <td><strong>{{ c.cliente }}</strong><br /><small class="sub">{{ c.unidades }} unidad(es)</small></td>
            <td>{{ c.telefono || '—' }}</td>
            <td>{{ fechaCorta(c.ultima_visita) }}</td>
            <td>{{ c.meses_sin_venir }} meses</td>
            <td>{{ c.visitas_previas }}</td>
            <td>{{ moneda(c.facturado) }}<br /><small class="sub">ticket {{ moneda(c.ticket_promedio) }}</small></td>
            <td><button v-can="'crm_gestionar'" class="btn btn-sm btn-primary" :disabled="llamando === c.cliente_id" @click="llamar(c)">Llamar</button></td>
          </tr>
        </tbody>
      </table></div>
      <p v-if="r && r.total > r.clientes.length" class="sub">Se muestran los {{ r.clientes.length }} que más facturaban, de {{ r.total }}.</p>
    </div>
    <p class="sub">En repuestos se miden las visitas con repuestos facturados en la OT; la venta de mostrador se suma cuando exista.</p>

    <ModalLlamada v-if="abierta" :seguimiento="abierta" @close="abierta = null" @hecho="abierta = null; cargar()" />
  </section>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import KpiCard from '../common/KpiCard.vue'
import ModalLlamada from './ModalLlamada.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { fechaCorta } from '../../utils/esperas.js'
import { moneda } from '../../utils/formato'

const { fetchJSON } = useApi()
const toast = useToast()
const negocio = ref('taller'), q = ref(''), r = ref(null), cargando = ref(false), error = ref('')
const columnasExport = [
  { t: 'Cliente', v: 'cliente' }, { t: 'Teléfono', v: 'telefono' }, { t: 'Unidades', v: 'unidades', tipo: 'entero' }, { t: 'Última visita', v: 'ultima_visita', tipo: 'fecha' },
  { t: 'Meses sin venir', v: 'meses_sin_venir', tipo: 'entero' }, { t: 'Visitas previas', v: 'visitas_previas', tipo: 'entero' }, { t: 'Visitas totales', v: 'visitas_total', tipo: 'entero' },
  { t: 'Facturado', v: 'facturado', tipo: 'moneda' }, { t: 'Ticket promedio', v: 'ticket_promedio', tipo: 'moneda' }
]
const abierta = ref(null), llamando = ref(null)
let t = null

const cargar = async () => {
  cargando.value = true; error.value = ''
  try { r.value = await fetchJSON(`/crm/inactivos?negocio=${negocio.value}${q.value ? '&q=' + encodeURIComponent(q.value) : ''}`) }
  catch (err) { error.value = errMsg(err) } finally { cargando.value = false }
}
const buscar = () => { clearTimeout(t); t = setTimeout(cargar, 300) }
const llamar = async (c) => {
  llamando.value = c.cliente_id
  try { abierta.value = await fetchJSON(`/crm/inactivos/${c.cliente_id}/seguimiento`, { method: 'POST', body: '{}' }) }
  catch (err) { toast.error(errMsg(err)) } finally { llamando.value = null }
}
onMounted(cargar)
</script>

<style scoped>
.chip { border: 1px solid var(--border); background: var(--surface); cursor: pointer; padding: 4px 12px; font: inherit; font-size: .82rem; font-weight: 500; }
.chip.on { background: var(--primary, #2563eb); border-color: var(--primary, #2563eb); color: #fff; }
.pi { display: grid; gap: 12px; }
.pi__barra { display: flex; gap: 10px; flex-wrap: wrap; justify-content: space-between; align-items: center; }
.pi__chips { display: flex; gap: 6px; }
.pi__buscar { max-width: 320px; }
.pi__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; }
</style>
