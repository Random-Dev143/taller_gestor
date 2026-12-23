<template>
  <section class="card rp">
    <div class="rp__barra">
      <div class="search rp__buscar"><AppIcon name="search" /><input v-model="q" class="form-control" placeholder="Proveedor o número de comprobante…" @input="alBuscar" /></div>
      <select v-model="estado" class="form-control rp__estado" @change="cargar">
        <option value="">Todas</option><option value="borrador">Borradores</option><option value="confirmada">Confirmadas</option><option value="anulada">Anuladas</option>
      </select>
      <button class="btn btn-primary btn-sm" @click="abrir(null)"><AppIcon name="plus" /> Nueva recepción</button>
    </div>
    <p v-if="cargando" class="sub">Cargando…</p>
    <p v-else-if="!filas.length" class="empty-state">No hay recepciones. Cargá un remito o factura con «Nueva recepción».</p>
    <div v-else class="table-wrapper">
      <table>
        <thead><tr><th>#</th><th>Llegó</th><th>Proveedor</th><th>Comprobante</th><th class="num">Ítems</th><th class="num">Total sin IVA</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          <tr v-for="r in filas" :key="r.id">
            <td>{{ r.id }}</td>
            <td class="sub">{{ fecha(r.fecha_recepcion) }}</td>
            <td><strong>{{ r.proveedor_nombre }}</strong></td>
            <td>{{ { remito: 'Remito', factura: 'Factura', otro: 'Comprobante' }[r.tipo_comprobante] }} {{ r.numero_comprobante || 's/n' }}<div class="sub">{{ fecha(r.fecha_comprobante) }}</div></td>
            <td class="num">{{ r.items }}</td>
            <td class="num">{{ plata(r.total_costo) }}</td>
            <td><span class="status-tag" :class="{ borrador: 'status-wait', confirmada: 'status-progress', anulada: 'status-danger' }[r.estado]">{{ { borrador: 'Borrador', confirmada: 'Confirmada', anulada: 'Anulada' }[r.estado] }}</span></td>
            <td class="rp__acc"><button class="btn btn-ghost btn-sm" @click="abrir(r.id)">{{ r.estado === 'borrador' ? 'Continuar' : 'Ver' }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <RecepcionEditor v-if="editor" :id="editor.id" @close="editor = null" @hecho="cargar" />
  </section>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { fechaTexto } from '../../utils/exportar'
import RecepcionEditor from './RecepcionEditor.vue'

const { fetchJSON } = useApi()
const toast = useToast()
const filas = ref([]); const cargando = ref(false); const q = ref(''); const estado = ref(''); const editor = ref(null)
let timer = null
const fecha = (f) => (f ? fechaTexto(f) : '')
const plata = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(n || 0)
const cargar = async () => {
  cargando.value = true
  try { filas.value = await fetchJSON(`/repuestos/recepciones?q=${encodeURIComponent(q.value.trim())}${estado.value ? '&estado=' + estado.value : ''}`) } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false }
}
const alBuscar = () => { clearTimeout(timer); timer = setTimeout(cargar, 250) }
const abrir = (id) => { editor.value = { id } }
onMounted(cargar)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.rp__barra { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.rp__buscar { flex: 1 1 260px; }
.rp__estado { flex: 0 0 150px; }
.rp__acc { text-align: right; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
