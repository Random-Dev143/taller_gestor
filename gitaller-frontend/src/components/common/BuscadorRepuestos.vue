<template>
  <div class="bus" @keydown.esc="cerrar">
    <div class="bus__campo search">
      <AppIcon name="search" />
      <input ref="entrada" v-model="q" type="text" class="form-control" :placeholder="placeholder" autocomplete="off"
        role="combobox" aria-autocomplete="list" :aria-expanded="abierto"
        @input="alEscribir" @focus="abierto = !!q.trim()" @keydown.down.prevent="mover(1)" @keydown.up.prevent="mover(-1)" @keydown.enter.prevent="elegirActual" />
    </div>
    <ul v-if="abierto" class="bus__lista" role="listbox">
      <li v-if="cargando && !resultados.length" class="bus__msg">Buscando…</li>
      <li v-else-if="!cargando && !resultados.length" class="bus__msg">
        No hay piezas que coincidan con «{{ q }}».
        <button v-if="puedeCargar" type="button" class="btn btn-outline btn-sm" @mousedown.prevent="abrirAlta">Cargarla ahora</button>
      </li>
      <li v-for="(p, i) in resultados" :key="p.id" class="bus__item" :class="{ 'bus__item--on': i === activo }" role="option"
        @mousedown.prevent="elegir(p)" @mouseenter="activo = i">
        <div class="bus__lin1"><strong class="np">{{ p.np }}</strong><span class="bus__desc">{{ p.descripcion }}</span></div>
        <div class="bus__lin2">
          <span v-if="p.marca">{{ p.marca }}</span>
          <span v-if="controlStock" :class="p.stock_actual > 0 ? 'bus__ok' : 'bus__sin'">{{ p.stock_actual > 0 ? `Stock ${p.stock_actual}` : 'Sin stock' }}</span>
          <span v-if="p.ubicacion_fisica">📍 {{ p.ubicacion_fisica }}</span>
          <span v-if="mostrarPrecio" class="bus__precio">{{ moneda(p.precio_venta_actual) }}</span>
        </div>
      </li>
    </ul>

    <!-- Alta a medida que se usa: la pieza que todavía no está en el catálogo se carga acá mismo -->
    <div v-if="alta" class="alta">
      <strong>Nueva pieza</strong>
      <div class="alta__fila">
        <input v-model="alta.np" class="form-control" placeholder="NP (número de parte)" />
        <input v-model="alta.costo" class="form-control" inputmode="decimal" placeholder="Costo $" />
        <input v-model="alta.precio" class="form-control" inputmode="decimal" placeholder="Precio venta $" />
      </div>
      <input v-model="alta.descripcion" class="form-control" placeholder="Descripción" />
      <p class="alta__ayuda">Si dejás el precio vacío se calcula con el costo y un margen de 40 %. Se puede corregir después.</p>
      <p v-if="errorAlta" class="alta__error">{{ errorAlta }}</p>
      <div class="alta__acc">
        <button type="button" class="btn btn-ghost btn-sm" @click="alta = null">Cancelar</button>
        <button type="button" class="btn btn-primary btn-sm" :disabled="guardando" @click="guardarAlta">Guardar y usar</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { parseNumero } from '../../utils/numeros.js'
import { ref, computed, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { useAuthStore } from '../../stores/useAuthStore'
import { useModulos } from '../../composables/useModulos'
import { errMsg } from '../../composables/useToast'
import { moneda } from '../../utils/formato'

// Buscador de piezas por código (NP, con o sin guiones) o por palabra clave. Emite `elegir` con la pieza.
const props = defineProps({
  placeholder: { type: String, default: 'Buscar repuesto por código (NP) o palabra clave…' },
  soloConStock: { type: Boolean, default: false },
  mostrarPrecio: { type: Boolean, default: true }
})
const emit = defineEmits(['elegir'])
const { fetchJSON } = useApi()
const authStore = useAuthStore()
const { controlStock } = useModulos()
const puedeCargar = computed(() => (authStore.usuario?.permisos || []).some(p => ['repuesto_cargar', 'repuesto_gestionar'].includes(p)))

const entrada = ref(null)
const q = ref('')
const resultados = ref([])
const abierto = ref(false)
const cargando = ref(false)
const activo = ref(0)
let timer = null
let ultimo = 0

const buscar = async () => {
  const texto = q.value.trim()
  if (!texto) { resultados.value = []; abierto.value = false; return }
  const mio = ++ultimo
  cargando.value = true; abierto.value = true
  try {
    const r = await fetchJSON(`/repuestos/buscar?q=${encodeURIComponent(texto)}&limite=15${props.soloConStock ? '&con_stock=1' : ''}`)
    if (mio === ultimo) { resultados.value = r; activo.value = 0 }   // ignora respuestas viejas que llegan tarde
  } catch { if (mio === ultimo) resultados.value = [] }
  finally { if (mio === ultimo) cargando.value = false }
}
const alEscribir = () => { clearTimeout(timer); timer = setTimeout(buscar, 220) }
const mover = (d) => { if (resultados.value.length) activo.value = (activo.value + d + resultados.value.length) % resultados.value.length }
const elegir = (p) => { emit('elegir', p); q.value = ''; resultados.value = []; abierto.value = false; alta.value = null }

// ── Alta ──
const alta = ref(null); const errorAlta = ref(''); const guardando = ref(false)
const abrirAlta = () => {
  // Lo tipeado se usa de NP si parece un código (sin espacios y con algún número); si no, de descripción.
  const t = q.value.trim()
  const esNp = /^[\w.\-/]+$/.test(t) && /\d/.test(t)
  alta.value = { np: esNp ? t : '', descripcion: esNp ? '' : t, costo: '', precio: '' }
  errorAlta.value = ''; abierto.value = false
}
const num = (v) => (String(v ?? '').trim() === '' ? 0 : parseNumero(v))
const guardarAlta = async () => {
  errorAlta.value = ''
  const a = alta.value
  if (!a.np.trim() || !a.descripcion.trim()) { errorAlta.value = 'Completá el NP y la descripción.'; return }
  const body = { np: a.np, descripcion: a.descripcion }
  if (a.costo !== '') { if (!(num(a.costo) >= 0)) { errorAlta.value = 'El costo no es válido.'; return } body.costo_actual = num(a.costo) }
  if (a.precio !== '') { if (!(num(a.precio) >= 0)) { errorAlta.value = 'El precio no es válido.'; return } body.precio_venta_actual = num(a.precio) }
  guardando.value = true
  try { elegir(await fetchJSON('/repuestos/piezas', { method: 'POST', body: JSON.stringify(body) })) }
  catch (e) { errorAlta.value = errMsg(e) }
  finally { guardando.value = false }
}
const elegirActual = () => { if (abierto.value && resultados.value[activo.value]) elegir(resultados.value[activo.value]) }
const cerrar = () => { abierto.value = false }
const enfocar = () => entrada.value?.focus()
defineExpose({ enfocar })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.bus { position: relative; }
.bus__lista { position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 4px); margin: 0; padding: 4px; list-style: none; max-height: 320px; overflow-y: auto;
  background: var(--surface); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 10px 28px rgba(0,0,0,.18); }
.bus__msg { padding: 12px; color: var(--muted); font-size: .9rem; }
.bus__item { padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.bus__item--on { background: var(--hover-row); }
.bus__lin1 { display: flex; gap: 10px; align-items: baseline; min-width: 0; }
.np { font-variant-numeric: tabular-nums; white-space: nowrap; }
.bus__desc { color: var(--text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bus__lin2 { display: flex; gap: 12px; flex-wrap: wrap; font-size: .8rem; color: var(--muted); margin-top: 2px; }
.bus__ok { color: var(--success-solid); font-weight: 600; }
.bus__sin { color: var(--danger-solid); font-weight: 600; }
.bus__msg { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.alta { margin-top: 8px; padding: 12px; display: grid; gap: 8px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
.alta__fila { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 8px; }
.alta__ayuda { margin: 0; font-size: .82rem; color: var(--muted); }
.alta__error { margin: 0; font-size: .85rem; color: var(--danger-solid); }
.alta__acc { display: flex; justify-content: flex-end; gap: 8px; }
.bus__precio { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--text); }
</style>
