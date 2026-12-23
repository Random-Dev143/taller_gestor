<template>
  <div class="puc">
    <!-- ═══ Ubicaciones ═══ -->
    <section class="puc__sec">
      <h3>Ubicaciones</h3>
      <p v-if="!todas.length" class="sub">Todavía no hay ubicaciones armadas: se crean en la pestaña «Ubicaciones y etiquetas».</p>
      <template v-else>
        <ul class="puc__chips">
          <li v-for="u in asignadas" :key="u.ubicacion_id" :class="{ 'puc__chip--p': u.principal }" class="puc__chip">
            <button type="button" class="puc__star" :title="u.principal ? 'Ubicación principal' : 'Hacer principal'" @click="hacerPrincipal(u)">{{ u.principal ? '★' : '☆' }}</button>
            <span>{{ texto(u) }}</span>
            <button type="button" class="puc__x" title="Quitar" @click="quitar(u)">✕</button>
          </li>
          <li v-if="!asignadas.length" class="sub">Sin ubicación asignada.</li>
        </ul>
        <div class="puc__alta">
          <input v-model="nueva" list="puc-ubicaciones" class="form-control" placeholder="Escribí o elegí una ubicación (ej. A-3-2)" autocomplete="off" @keydown.enter.prevent="agregar" />
          <datalist id="puc-ubicaciones"><option v-for="t in opciones" :key="t" :value="t" /></datalist>
          <button type="button" class="btn btn-outline btn-sm" :disabled="!nueva" @click="agregar">Agregar</button>
          <button type="button" class="btn btn-primary btn-sm" :disabled="!sucio || guardando" @click="guardar">Guardar ubicaciones</button>
        </div>
      </template>
    </section>

    <!-- ═══ Códigos de barras ═══ -->
    <section class="puc__sec">
      <h3>Códigos de barras</h3>
      <p class="sub">El NP ya se lee solo. Acá se suman otros códigos que traiga la pieza (el del fabricante, el del proveedor, uno propio): con el cursor en el campo, pasá el lector.</p>
      <ul class="puc__chips">
        <li v-for="c in codigos" :key="c.id" class="puc__chip"><span><strong>{{ c.codigo }}</strong> <span class="sub">{{ NOMBRES[c.tipo] }}</span></span><button type="button" class="puc__x" title="Quitar" @click="quitarCodigo(c)">✕</button></li>
        <li v-if="!codigos.length" class="sub">Sin códigos adicionales.</li>
      </ul>
      <div class="puc__alta">
        <input v-model="codigoNuevo" class="form-control" placeholder="Código" autocomplete="off" @keydown.enter.prevent="agregarCodigo" />
        <select v-model="tipoNuevo" class="form-control puc__tipo"><option v-for="(n, k) in NOMBRES" :key="k" :value="k">{{ n }}</option></select>
        <button type="button" class="btn btn-outline btn-sm" :disabled="!codigoNuevo.trim()" @click="agregarCodigo">Agregar código</button>
      </div>
    </section>
    <p v-if="error" class="puc__error">{{ error }}</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const props = defineProps({ piezaId: { type: Number, required: true } })
const emit = defineEmits(['actualizado'])
const { fetchJSON } = useApi()
const toast = useToast()
const NOMBRES = { fabrica: 'Fabricante', proveedor: 'Proveedor', propio: 'Propio', otro: 'Otro' }

const todas = ref([]); const varios = ref(false)
const asignadas = ref([]); const original = ref('')
const codigos = ref([]); const nueva = ref(''); const codigoNuevo = ref(''); const tipoNuevo = ref('fabrica')
const guardando = ref(false); const error = ref('')

const texto = (u) => (varios.value ? `${u.deposito} · ${u.etiqueta}` : u.etiqueta)
const opciones = computed(() => todas.value.map(texto))
const firma = () => JSON.stringify(asignadas.value.map((u) => [u.ubicacion_id, u.principal]).sort())
const sucio = computed(() => firma() !== original.value)

onMounted(async () => {
  try {
    const [est, ub, mias, cods] = await Promise.all([
      fetchJSON('/repuestos/estructura'), fetchJSON('/repuestos/ubicaciones?limite=5000'),
      fetchJSON(`/repuestos/piezas/${props.piezaId}/ubicaciones`), fetchJSON(`/repuestos/piezas/${props.piezaId}/codigos`)
    ])
    varios.value = est.depositos.filter((d) => d.activo).length > 1
    todas.value = ub; asignadas.value = mias; codigos.value = cods; original.value = firma()
  } catch (e) { error.value = errMsg(e) }
})

const agregar = () => {
  error.value = ''
  const t = nueva.value.trim().toUpperCase()
  const u = todas.value.find((x) => texto(x).toUpperCase() === t) || (varios.value ? null : todas.value.find((x) => x.etiqueta.toUpperCase() === t))
  if (!u) { error.value = 'Esa ubicación no existe: elegila de la lista.'; return }
  if (!asignadas.value.some((a) => a.ubicacion_id === u.id)) asignadas.value.push({ ubicacion_id: u.id, etiqueta: u.etiqueta, deposito: u.deposito, principal: asignadas.value.length === 0 ? 1 : 0 })
  nueva.value = ''
}
const quitar = (u) => {
  asignadas.value = asignadas.value.filter((a) => a.ubicacion_id !== u.ubicacion_id)
  if (u.principal && asignadas.value.length) asignadas.value[0].principal = 1
}
const hacerPrincipal = (u) => { asignadas.value.forEach((a) => { a.principal = a.ubicacion_id === u.ubicacion_id ? 1 : 0 }) }
const guardar = async () => {
  guardando.value = true; error.value = ''
  try {
    asignadas.value = await fetchJSON(`/repuestos/piezas/${props.piezaId}/ubicaciones`, { method: 'PUT', body: JSON.stringify({ ubicaciones: asignadas.value.map((a) => ({ ubicacion_id: a.ubicacion_id, principal: !!a.principal })) }) })
    original.value = firma()
    toast.success('Ubicaciones guardadas.')
    emit('actualizado')
  } catch (e) { error.value = errMsg(e) } finally { guardando.value = false }
}
const agregarCodigo = async () => {
  error.value = ''
  try { codigos.value = await fetchJSON(`/repuestos/piezas/${props.piezaId}/codigos`, { method: 'POST', body: JSON.stringify({ codigo: codigoNuevo.value.trim(), tipo: tipoNuevo.value }) }); codigoNuevo.value = '' } catch (e) { error.value = errMsg(e) }
}
const quitarCodigo = async (c) => {
  error.value = ''
  try { codigos.value = await fetchJSON(`/repuestos/codigos/${c.id}`, { method: 'DELETE' }) } catch (e) { error.value = errMsg(e) }
}
</script>

<style scoped>
.puc { display: grid; gap: 14px; margin-top: 12px; border-top: 1px solid var(--border, #ddd); padding-top: 12px; }
.puc__sec h3 { margin: 0 0 4px; font-size: .95rem; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 6px; }
.puc__chips { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; padding: 0; margin: 6px 0; }
.puc__chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 999px; background: var(--chip-bg); font-size: .88rem; }
.puc__chip--p { outline: 1px solid var(--primary, #2563eb); }
.puc__star, .puc__x { border: 0; background: transparent; cursor: pointer; color: inherit; padding: 0 2px; }
.puc__alta { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.puc__alta .form-control { flex: 1 1 180px; }
.puc__tipo { flex: 0 0 130px !important; }
.puc__error { color: var(--danger-solid); font-size: .88rem; margin: 0; }
</style>
