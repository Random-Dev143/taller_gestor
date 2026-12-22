<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content cl">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>Claims de garantía</h2>
      <p class="sub">Cada claim agrupa las garantías (OT) que se reclaman juntas a la marca. Importes de garantía, sin IVA. El claim de cada OT se carga en Facturación → Cargar importes.</p>
      <input v-model="q" type="search" class="form-control" placeholder="Buscar por N.º de claim u OT…" @input="cargarDebounce" />
      <p v-if="cargando" class="sub">Cargando…</p>
      <p v-else-if="!lista.length" class="empty-state">No hay claims {{ q ? 'con ese filtro' : 'cargados todavía' }}.</p>
      <article v-for="c in lista" :key="c.id" class="claim">
        <header><h3>Claim {{ c.numero }}</h3><span class="sub">{{ c.ordenes.length }} {{ c.ordenes.length === 1 ? 'garantía' : 'garantías' }} · total <strong>{{ moneda(c.total) }}</strong></span></header>
        <table class="tabla">
          <thead><tr><th>OT</th><th>Cliente</th><th>Unidad</th><th class="r">Mano de obra</th><th class="r">Repuestos</th><th class="r">Cargos directos</th><th class="r">Total</th></tr></thead>
          <tbody><tr v-for="o in c.ordenes" :key="o.ot"><td class="num">{{ o.ot }}</td><td>{{ o.cliente }}</td><td>{{ o.patente }} <span class="sub">{{ o.unidad }}</span></td><td class="r num">{{ moneda(o.mano_obra) }}</td><td class="r num">{{ moneda(o.repuestos) }}</td><td class="r num">{{ moneda(o.cargos_directos) }}</td><td class="r num">{{ moneda(o.total) }}</td></tr></tbody>
        </table>
      </article>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
defineEmits(['close'])
const { fetchJSON } = useApi()
const toast = useToast()
const lista = ref([]), cargando = ref(true), q = ref('')
const moneda = (v) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(Number(v) || 0)
const cargar = async () => { cargando.value = true; try { lista.value = await fetchJSON(`/tablero/claims?q=${encodeURIComponent(q.value.trim())}`) } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false } }
let t = null
const cargarDebounce = () => { clearTimeout(t); t = setTimeout(cargar, 250) }
onMounted(cargar)
</script>

<style scoped>
.cl { max-width: 980px; width: 96%; max-height: 92vh; overflow-y: auto; }
.claim { border: 1px solid var(--border-soft); border-radius: 10px; padding: 10px 12px; margin-top: 12px; }
.claim header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.claim h3 { margin: 0; font-size: 1rem; }
.r { text-align: right; }
</style>
