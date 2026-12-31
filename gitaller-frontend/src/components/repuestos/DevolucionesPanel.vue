<template>
  <div class="dv">
    <div class="dv__barra">
      <div class="search dv__buscar"><AppIcon name="search" /><input v-model="q" class="form-control" placeholder="Proveedor o comprobante…" @input="alBuscar" /></div>
      <button class="btn btn-primary btn-sm" @click="abrirNueva"><AppIcon name="plus" /> Nueva devolución</button>
    </div>
    <p v-if="!controlStock" class="sub">El control de stock está apagado (Configuración → Módulos): se pueden ver las devoluciones pero no registrar nuevas.</p>
    <p v-if="cargando" class="sub">Cargando…</p>
    <p v-else-if="!filas.length" class="empty-state">No hay devoluciones a proveedores registradas.</p>
    <div v-else class="table-wrapper"><table>
      <thead><tr><th>#</th><th>Fecha</th><th>Proveedor</th><th>Comprobante</th><th>Motivo</th><th class="num">Ítems</th><th class="num">Costo</th><th>Registró</th><th></th></tr></thead>
      <tbody><tr v-for="d in filas" :key="d.id">
        <td>{{ d.id }}</td><td class="sub">{{ fecha(d.creado_en) }}</td><td><strong>{{ d.proveedor_nombre }}</strong></td><td>{{ d.comprobante || '—' }}</td><td>{{ d.motivo }}</td>
        <td class="num">{{ d.items }}</td><td class="num">{{ plata(d.total_costo) }}</td><td class="sub">{{ d.creado_por }}</td>
        <td><button class="btn btn-ghost btn-sm" @click="ver(d.id)">Ver</button></td>
      </tr></tbody></table></div>

    <!-- Nueva -->
    <div v-if="nueva" class="modal-overlay" @click.self="nueva = null">
      <div class="modal-content modal-large">
        <button class="close-btn" @click="nueva = null">&times;</button>
        <h2>Devolución a proveedor</h2>
        <p class="sub">Baja el stock (de los lotes más viejos) y deja el movimiento en el kardex con su costo. Para reclamar la nota de crédito, el detalle se puede exportar o imprimir.</p>
        <div class="dv__cab">
          <label>Proveedor *<input v-model="nueva.proveedor_nombre" list="dv-prov" class="form-control" autocomplete="off" /><datalist id="dv-prov"><option v-for="p in proveedores" :key="p.id" :value="p.nombre" /></datalist></label>
          <label>Comprobante de origen / nota de crédito<input v-model="nueva.comprobante" class="form-control" placeholder="Opcional" /></label>
          <label class="dv__motivo">Motivo *<input v-model="nueva.motivo" class="form-control" placeholder="Ej.: vino equivocada, llegó fallada" /></label>
        </div>
        <BuscadorRepuestos placeholder="Agregá piezas por código o descripción…" :solo-con-stock="true" :mostrar-precio="false" @elegir="agregar" />
        <div class="table-wrapper dv__tabla"><table>
          <thead><tr><th>NP</th><th>Descripción</th><th class="num">En stock</th><th class="num">Devolver</th><th></th></tr></thead>
          <tbody>
            <tr v-for="(it, i) in nueva.items" :key="it.id"><td class="np"><strong>{{ it.np }}</strong></td><td>{{ it.descripcion }}</td><td class="num">{{ it.stock_actual }}</td>
              <td class="num"><input v-model="it.cantidad" class="form-control dv__n" inputmode="decimal" /></td><td><button class="btn btn-ghost btn-sm" @click="nueva.items.splice(i, 1)">✕</button></td></tr>
            <tr v-if="!nueva.items.length"><td colspan="5" class="empty-state">Todavía no hay piezas.</td></tr>
          </tbody></table></div>
        <p v-if="nueva.error" class="dv__error">{{ nueva.error }}</p>
        <button class="btn btn-success w-100" :disabled="nueva.enviando || !controlStock" @click="guardar">Registrar la devolución</button>
      </div>
    </div>

    <!-- Detalle -->
    <div v-if="detalle" class="modal-overlay" @click.self="detalle = null">
      <div class="modal-content modal-large">
        <button class="close-btn" @click="detalle = null">&times;</button>
        <h2>Devolución #{{ detalle.id }} · {{ detalle.proveedor_nombre }}</h2>
        <p class="sub">{{ fecha(detalle.creado_en) }} · {{ detalle.creado_por }} · {{ detalle.motivo }}<template v-if="detalle.comprobante"> · {{ detalle.comprobante }}</template></p>
        <div class="dv__export"><BotonExportar :titulo="`Devolución #${detalle.id} a ${detalle.proveedor_nombre}`" :subtitulo="detalle.motivo" :columnas="cols" :filas="detalle.items" /></div>
        <div class="table-wrapper"><table>
          <thead><tr><th>NP</th><th>Descripción</th><th class="num">Cantidad</th><th class="num">Costo</th></tr></thead>
          <tbody><tr v-for="i in detalle.items" :key="i.id"><td class="np"><strong>{{ i.np }}</strong></td><td>{{ i.descripcion }}</td><td class="num">{{ i.cantidad }}</td><td class="num">{{ plata(i.costo_total) }}</td></tr></tbody>
          <tfoot><tr><td colspan="3" class="num"><strong>Total a costo</strong></td><td class="num"><strong>{{ plata(detalle.total_costo) }}</strong></td></tr></tfoot></table></div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useModulos } from '../../composables/useModulos'
import { parseNumero } from '../../utils/numeros'
import BotonExportar from '../common/BotonExportar.vue'
import BuscadorRepuestos from '../common/BuscadorRepuestos.vue'

const { fetchJSON } = useApi()
const toast = useToast()
const { controlStock } = useModulos()
const filas = ref([]); const cargando = ref(false); const q = ref(''); const nueva = ref(null); const detalle = ref(null); const proveedores = ref([])
let timer = null
const fecha = (s) => (s ? new Date((s.includes('T') ? s : s.replace(' ', 'T') + 'Z')).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) : '')
const plata = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(n || 0)
const cols = [{ t: 'NP', v: 'np' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Cantidad', v: 'cantidad', tipo: 'numero' }, { t: 'Costo', v: 'costo_total', tipo: 'moneda' }]
const cargar = async () => {
  cargando.value = true
  try { filas.value = await fetchJSON(`/repuestos/devoluciones?q=${encodeURIComponent(q.value.trim())}`) } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false }
}
const alBuscar = () => { clearTimeout(timer); timer = setTimeout(cargar, 250) }
const abrirNueva = async () => {
  nueva.value = { proveedor_nombre: '', comprobante: '', motivo: '', items: [], error: '', enviando: false }
  try { proveedores.value = await fetchJSON('/repuestos/proveedores') } catch { proveedores.value = [] }
}
const agregar = (p) => { if (!nueva.value.items.some((i) => i.id === p.id)) nueva.value.items.push({ id: p.id, np: p.np, descripcion: p.descripcion, stock_actual: p.stock_actual, cantidad: '1' }) }
const guardar = async () => {
  const f = nueva.value; f.error = ''
  for (const i of f.items) if (!(parseNumero(i.cantidad) > 0)) { f.error = `Revisá la cantidad de ${i.np}.`; return }
  f.enviando = true
  try {
    const d = await fetchJSON('/repuestos/devoluciones', { method: 'POST', body: JSON.stringify({ proveedor_nombre: f.proveedor_nombre, comprobante: f.comprobante, motivo: f.motivo, items: f.items.map((i) => ({ catalogo_id: i.id, cantidad: parseNumero(i.cantidad) })) }) })
    toast.success('Devolución registrada.'); nueva.value = null; await cargar(); detalle.value = d
  } catch (e) { f.error = errMsg(e) } finally { f.enviando = false }
}
const ver = async (id) => { try { detalle.value = await fetchJSON(`/repuestos/devoluciones/${id}`) } catch (e) { toast.error(errMsg(e)) } }
onMounted(cargar)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.dv__barra { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.dv__buscar { flex: 1 1 260px; }
.dv__cab { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }
.dv__cab label { display: grid; gap: 3px; font-size: .88rem; }
.dv__motivo { grid-column: 1 / -1; }
.dv__tabla { margin: 10px 0; }
.dv__n { max-width: 90px; text-align: right; margin-left: auto; }
.dv__error { color: var(--danger-solid); font-size: .88rem; }
.dv__export { display: flex; justify-content: flex-end; margin-bottom: 8px; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
