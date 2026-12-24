<template>
  <div class="modal-overlay" @click.self="$emit('cerrar')">
    <div class="modal-content rk">
      <button class="close-btn" aria-label="Cerrar" @click="$emit('cerrar')">&times;</button>
      <h2>Ranking de clientes</h2>
      <p class="sub">Del {{ desde }} al {{ hasta }}. Visitas = OTs que ingresaron en el período. Facturación = OTs finalizadas en el período (mismo criterio del informe).</p>
      <p v-if="error" class="rk__error">{{ error }}</p>
      <template v-if="r">
        <div class="rk__resumen">
          <span><strong>{{ r.total_clientes }}</strong> clientes</span>
          <span><strong>{{ r.visitas }}</strong> visitas</span>
          <span><strong>{{ moneda(r.facturacion_total) }}</strong> facturados</span>
        </div>
        <div class="rk__barra">
          <input v-model="buscar" class="form-control" placeholder="Buscar cliente…" aria-label="Buscar cliente" />
          <label class="rk__ver">Mostrar
            <select v-model="limite" class="form-control" aria-label="Cuántos mostrar"><option :value="10">Primeros 10</option><option :value="50">Primeros 50</option><option :value="0">Todos</option></select>
          </label>
          <BotonExportar titulo="Ranking de clientes" :subtitulo="`Del ${desde} al ${hasta}`" nombre="ranking-clientes" :hojas="hojas" />
        </div>
        <p v-if="!filas.length" class="empty-state">No hay clientes con ese filtro.</p>
        <div v-else class="table-wrapper rk__tabla"><table>
          <thead><tr>
            <th>#</th>
            <th v-for="c in COLS" :key="c.k" :class="{ num: c.num }"><button class="rk__orden" @click="ordenar(c.k)">{{ c.t }}<span v-if="orden === c.k"> {{ asc ? '▲' : '▼' }}</span></button></th>
          </tr></thead>
          <tbody><tr v-for="(f, i) in visibles" :key="f.cliente_id">
            <td class="sub">{{ i + 1 }}</td><td>{{ f.cliente }}</td><td class="num">{{ f.unidades }}</td><td class="num">{{ f.visitas }}</td>
            <td class="num">{{ f.ots_finalizadas }}</td><td class="num"><span class="highlight">{{ moneda(f.facturacion_total) }}</span></td>
            <td class="num">{{ moneda(f.ticket_promedio) }}</td><td class="num">{{ f.porcentaje }} %</td><td>{{ fecha(f.ultima_visita) }}</td></tr></tbody></table></div>
        <p v-if="limite && filas.length > limite" class="sub">Mostrando {{ limite }} de {{ filas.length }}. Elegí «Todos» para ver la lista completa.</p>
      </template>
      <p v-else-if="!error" class="sub">Cargando…</p>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { errMsg } from '../../composables/useToast'
import BotonExportar from '../common/BotonExportar.vue'
import { hojaAutomatica } from '../../utils/exportar.js'

const props = defineProps({ desde: { type: String, required: true }, hasta: { type: String, required: true } })
defineEmits(['cerrar'])
const { fetchJSON } = useApi()
const COLS = [
  { k: 'cliente', t: 'Cliente' }, { k: 'unidades', t: 'Unidades', num: true }, { k: 'visitas', t: 'Visitas', num: true }, { k: 'ots_finalizadas', t: 'OTs finalizadas', num: true },
  { k: 'facturacion_total', t: 'Facturación', num: true }, { k: 'ticket_promedio', t: 'Ticket prom.', num: true }, { k: 'porcentaje', t: '% del total', num: true }, { k: 'ultima_visita', t: 'Última visita' }
]
const r = ref(null); const error = ref(''); const buscar = ref(''); const limite = ref(0); const orden = ref('facturacion_total'); const asc = ref(false)
const moneda = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n || 0)
const fecha = (f) => f ? f.split('-').reverse().join('/') : '—'
const ordenar = (k) => { if (orden.value === k) asc.value = !asc.value; else { orden.value = k; asc.value = k === 'cliente' } }
const filas = computed(() => {
  const q = buscar.value.trim().toLowerCase()
  const lista = (r.value?.clientes || []).filter((c) => !q || c.cliente.toLowerCase().includes(q))
  const k = orden.value, dir = asc.value ? 1 : -1
  return [...lista].sort((a, b) => {
    const x = a[k] ?? '', y = b[k] ?? ''
    const c = typeof x === 'string' ? x.localeCompare(y, 'es') : x - y
    return c * dir || b.facturacion_total - a.facturacion_total || b.visitas - a.visitas
  })
})
const visibles = computed(() => limite.value ? filas.value.slice(0, limite.value) : filas.value)
const hojas = computed(() => [hojaAutomatica('Ranking de clientes', filas.value, { omitir: ['cliente_id'] })])
onMounted(async () => {
  try { r.value = await fetchJSON(`/informes/mensual/clientes?desde=${props.desde}&hasta=${props.hasta}`) } catch (e) { error.value = errMsg(e) }
})
</script>

<style scoped>
.rk { max-width: 1050px; width: 96vw; } .sub { color: var(--muted); font-size: .88rem; }
.rk__resumen { display: flex; gap: 22px; flex-wrap: wrap; margin: 8px 0; }
.rk__barra { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; margin-bottom: 8px; } .rk__barra > .form-control { max-width: 280px; }
.rk__ver { display: grid; gap: 2px; font-size: .78rem; color: var(--muted); }
.rk__tabla { max-height: 55vh; overflow: auto; }
.rk__orden { background: none; border: 0; font: inherit; font-weight: 700; cursor: pointer; color: inherit; padding: 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .rk__error { color: var(--danger-solid); }
</style>
