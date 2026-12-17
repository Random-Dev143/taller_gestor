<template>
  <div class="bus" @keydown.esc="cerrar">
    <div class="bus__campo search">
      <AppIcon name="search" />
      <input v-model="q" type="text" class="form-control" :placeholder="placeholder" autocomplete="off"
        role="combobox" aria-autocomplete="list" :aria-expanded="abierto"
        @input="alEscribir" @focus="abierto = !!q.trim()" @keydown.down.prevent="mover(1)" @keydown.up.prevent="mover(-1)" @keydown.enter.prevent="elegirActual" />
    </div>
    <ul v-if="abierto" class="bus__lista" role="listbox">
      <li v-if="cargando && !resultados.length" class="bus__msg">Buscando…</li>
      <li v-for="(o, i) in resultados" :key="o.id" class="bus__item" :class="{ 'bus__item--on': i === activo }" role="option"
        @mousedown.prevent="elegir(o)" @mouseenter="activo = i">
        <div class="bus__lin1"><strong class="cod">{{ o.codigo }}</strong><span class="bus__desc">{{ o.descripcion }}</span></div>
        <div class="bus__lin2"><span>{{ o.ut }} UT · {{ o.minutos }} min · {{ o.horas }} h</span><span v-if="o.clase_servicio">{{ textoClase(o.clase_servicio) }}</span><span v-else-if="o.grupo">{{ o.grupo }}</span></div>
      </li>
      <li v-if="!cargando && !resultados.length" class="bus__msg">
        No hay operaciones que coincidan con «{{ q }}».
        <button v-if="puedeCargar" type="button" class="btn btn-outline btn-sm" @mousedown.prevent="abrirAlta">Cargarla ahora</button>
      </li>
    </ul>

    <!-- Alta a medida que se usa: si la operación todavía no está en el catálogo se carga acá mismo -->
    <div v-if="alta" class="alta">
      <strong>Nueva operación SRT</strong>
      <div class="alta__fila">
        <input v-model="alta.codigo" class="form-control" placeholder="Código (ej. 2954 05 104)" />
        <input v-model="alta.ut" class="form-control alta__ut" inputmode="decimal" placeholder="UT" />
      </div>
      <input v-model="alta.descripcion" class="form-control" placeholder="Descripción de la operación" />
      <select v-model="alta.clase_servicio" class="form-control" aria-label="Clase de servicio">
        <option value="">Clase de servicio: sin definir</option>
        <option v-for="c in CLASES_SERVICIO" :key="c.valor" :value="c.valor">{{ c.texto }}</option>
      </select>
      <p v-if="alta.ut !== '' && utValida" class="alta__ayuda">{{ utAMinutos(utNum, minutosPorUt) }} min ({{ utAHoras(utNum, minutosPorUt) }} h)</p>
      <p v-if="errorAlta" class="alta__error">{{ errorAlta }}</p>
      <div class="alta__acc">
        <button type="button" class="btn btn-ghost btn-sm" @click="alta = null">Cancelar</button>
        <button type="button" class="btn btn-primary btn-sm" :disabled="guardando" @click="guardarAlta">Guardar y usar</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { useAuthStore } from '../../stores/useAuthStore'
import { errMsg } from '../../composables/useToast'
import { utAHoras, utAMinutos } from '../../utils/repuestos'
import { useModulos } from '../../composables/useModulos'
import { CLASES_SERVICIO, textoClase } from '../../utils/clasesServicio.js'

// Buscador de operaciones SRT por código o palabra clave. Emite `elegir` con la operación (código, descripción, UT).
// Si no está en el catálogo, quien tenga permiso la da de alta ahí mismo ("se va cargando a medida que se usa").
defineProps({ placeholder: { type: String, default: 'Buscar operación SRT por código o palabra clave…' } })
const emit = defineEmits(['elegir'])
const { fetchJSON } = useApi()
const authStore = useAuthStore()
const { minutosPorUt } = useModulos()
const puedeCargar = computed(() => (authStore.usuario?.permisos || []).some(p => ['srt_cargar', 'srt_gestionar'].includes(p)))

const q = ref(''); const resultados = ref([]); const abierto = ref(false); const cargando = ref(false); const activo = ref(0)
let timer = null; let ultimo = 0

const buscar = async () => {
  const texto = q.value.trim()
  if (!texto) { resultados.value = []; abierto.value = false; return }
  const mio = ++ultimo
  cargando.value = true; abierto.value = true
  try {
    const r = await fetchJSON(`/srt/buscar?q=${encodeURIComponent(texto)}&limite=15`)
    if (mio === ultimo) { resultados.value = r; activo.value = 0 }
  } catch { if (mio === ultimo) resultados.value = [] }
  finally { if (mio === ultimo) cargando.value = false }
}
const alEscribir = () => { clearTimeout(timer); timer = setTimeout(buscar, 220) }
const mover = (d) => { if (resultados.value.length) activo.value = (activo.value + d + resultados.value.length) % resultados.value.length }
const cerrar = () => { abierto.value = false }

const elegir = async (o) => {
  emit('elegir', o)
  fetchJSON(`/srt/${o.id}/uso`, { method: 'POST' }).catch(() => {})   // suma un uso: las más usadas salen primero
  q.value = ''; resultados.value = []; abierto.value = false; alta.value = null
}
const elegirActual = () => { if (abierto.value && resultados.value[activo.value]) elegir(resultados.value[activo.value]) }

// ── Alta ──
const alta = ref(null); const errorAlta = ref(''); const guardando = ref(false)
const utNum = computed(() => Number(String(alta.value?.ut ?? '').replace(',', '.')))
const utValida = computed(() => Number.isFinite(utNum.value) && utNum.value >= 0)
const abrirAlta = () => {
  // Si lo tipeado parece un código (empieza con dígitos) se usa de código; si no, de descripción.
  const t = q.value.trim()
  const esCodigo = /^\d[\d\s.\-]*$/.test(t)
  alta.value = { codigo: esCodigo ? t : '', descripcion: esCodigo ? '' : t, ut: '', clase_servicio: '' }
  errorAlta.value = ''; abierto.value = false
}
const guardarAlta = async () => {
  errorAlta.value = ''
  if (!alta.value.codigo.trim() || !alta.value.descripcion.trim()) { errorAlta.value = 'Completá el código y la descripción.'; return }
  if (alta.value.ut === '' || !utValida.value) { errorAlta.value = 'Indicá el tiempo en UT (1 UT = ' + minutosPorUt.value + ' minutos).'; return }
  guardando.value = true
  try {
    const nueva = await fetchJSON('/srt', { method: 'POST', body: JSON.stringify({ ...alta.value, ut: utNum.value }) })
    await elegir(nueva)
  } catch (e) { errorAlta.value = errMsg(e) }
  finally { guardando.value = false }
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.bus { position: relative; }
.bus__lista { position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 4px); margin: 0; padding: 4px; list-style: none; max-height: 320px; overflow-y: auto;
  background: var(--surface); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 10px 28px rgba(0,0,0,.18); }
.bus__msg { padding: 12px; color: var(--muted); font-size: .9rem; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.bus__item { padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.bus__item--on { background: var(--hover-row); }
.bus__lin1 { display: flex; gap: 10px; align-items: baseline; min-width: 0; }
.cod { font-variant-numeric: tabular-nums; white-space: nowrap; }
.bus__desc { color: var(--text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bus__lin2 { display: flex; gap: 12px; flex-wrap: wrap; font-size: .8rem; color: var(--muted); margin-top: 2px; }
.alta { margin-top: 8px; padding: 12px; display: grid; gap: 8px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
.alta__fila { display: grid; grid-template-columns: 1fr 90px; gap: 8px; }
.alta__ayuda { margin: 0; font-size: .82rem; color: var(--muted); }
.alta__error { margin: 0; font-size: .85rem; color: var(--danger-solid); }
.alta__acc { display: flex; justify-content: flex-end; gap: 8px; }
</style>
