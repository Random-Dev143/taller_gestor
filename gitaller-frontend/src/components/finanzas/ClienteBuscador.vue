<template>
  <div class="cb">
    <input :value="modelValue" class="form-control" :placeholder="placeholder" autocomplete="off" :disabled="disabled" @input="alEscribir($event.target.value)" @blur="cerrar" />
    <ul v-if="lista.length" class="cb__lista">
      <li v-for="c in lista" :key="c.id"><button type="button" @mousedown.prevent="elegir(c)"><strong>{{ c.nombre }}</strong> <span class="sub">{{ c.cuit || 'sin CUIT' }}</span><span v-if="c.bloqueado" class="cb__bloq">bloqueado</span></button></li>
    </ul>
  </div>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'

defineProps({ modelValue: { type: String, default: '' }, placeholder: { type: String, default: 'Buscá por nombre o CUIT…' }, disabled: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue', 'elegir'])
const { fetchJSON } = useApi()
const lista = ref([]); let t = null
const alEscribir = (v) => {
  emit('update:modelValue', v); clearTimeout(t)
  if (v.trim().length < 2) { lista.value = []; return }
  t = setTimeout(async () => { try { lista.value = await fetchJSON(`/finanzas/clientes/buscar?q=${encodeURIComponent(v.trim())}`) } catch { lista.value = [] } }, 250)
}
const elegir = (c) => { emit('update:modelValue', c.nombre); emit('elegir', c); lista.value = [] }
const cerrar = () => setTimeout(() => { lista.value = [] }, 150)
onBeforeUnmount(() => clearTimeout(t))
</script>

<style scoped>
.cb { position: relative; }
.cb__lista { position: absolute; z-index: 20; left: 0; right: 0; margin: 2px 0 0; padding: 4px; list-style: none; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; box-shadow: 0 6px 20px rgba(0,0,0,.18); max-height: 260px; overflow: auto; }
.cb__lista button { width: 100%; text-align: left; border: 0; background: transparent; padding: 6px 8px; border-radius: 6px; cursor: pointer; color: inherit; }
.cb__lista button:hover { background: var(--chip-bg); }
.cb__bloq { margin-left: 8px; color: var(--danger-solid); font-size: .75rem; font-weight: 700; }
.sub { font-size: .82rem; color: var(--muted); }
</style>
