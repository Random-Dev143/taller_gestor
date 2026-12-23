<template>
  <div class="pb">
    <input v-model="q" class="form-control" :placeholder="placeholder" :aria-label="placeholder" autocomplete="off" @input="demorar" @focus="abierto = true" @keydown.esc="abierto = false" />
    <ul v-if="abierto && resultados.length" class="pb__lista" role="listbox">
      <li v-for="p in resultados" :key="p.id" role="option" @mousedown.prevent="elegir(p)">
        <strong>{{ p.np }}</strong> {{ p.descripcion }}
        <small class="pb__meta">stock {{ p.stock_actual }} · {{ plata(p.precio_venta_actual) }}</small>
      </li>
    </ul>
    <p v-else-if="abierto && q.trim().length >= 2 && !cargando && buscado" class="pb__vacio">No hay piezas con ese código o nombre.</p>
  </div>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { plata } from '../../utils/finanzasFmt'

const props = defineProps({ url: { type: String, default: '/finanzas/mostrador/piezas' }, placeholder: { type: String, default: 'Buscar repuesto por código o nombre…' } })
const emit = defineEmits(['elegir'])
const { fetchJSON } = useApi()
const q = ref(''); const resultados = ref([]); const abierto = ref(false); const cargando = ref(false); const buscado = ref(false)
let timer = null
const buscar = async () => {
  if (q.value.trim().length < 2) { resultados.value = []; buscado.value = false; return }
  cargando.value = true
  try { resultados.value = await fetchJSON(`${props.url}?q=${encodeURIComponent(q.value.trim())}`); buscado.value = true } catch { resultados.value = [] } finally { cargando.value = false }
}
const demorar = () => { abierto.value = true; clearTimeout(timer); timer = setTimeout(buscar, 250) }
const elegir = (p) => { emit('elegir', p); q.value = ''; resultados.value = []; abierto.value = false; buscado.value = false }
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.pb { position: relative; }
.pb__lista { position: absolute; z-index: 20; left: 0; right: 0; margin: 2px 0 0; padding: 0; list-style: none; background: var(--card-bg, #fff); border: 1px solid var(--border); border-radius: 8px; max-height: 260px; overflow: auto; box-shadow: 0 6px 18px rgba(0,0,0,.12); }
.pb__lista li { padding: 7px 10px; cursor: pointer; font-size: .9rem; }
.pb__lista li:hover { background: var(--chip-bg); }
.pb__meta { display: block; color: var(--muted); }
.pb__vacio { position: absolute; z-index: 20; margin: 2px 0 0; padding: 6px 10px; background: var(--card-bg, #fff); border: 1px solid var(--border); border-radius: 8px; font-size: .85rem; color: var(--muted); }
</style>
