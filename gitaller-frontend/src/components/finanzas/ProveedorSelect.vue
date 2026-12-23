<template>
  <div class="ps">
    <div class="ps__fila">
      <select :value="modelValue" class="form-control" :disabled="disabled" @change="$emit('update:modelValue', $event.target.value ? Number($event.target.value) : null)">
        <option value="">Elegí un proveedor…</option>
        <option v-for="p in lista" :key="p.id" :value="p.id">{{ p.nombre }}{{ p.cuit ? ` · ${p.cuit}` : '' }}</option>
      </select>
      <button v-if="!disabled" type="button" class="btn btn-outline btn-sm" @click="nuevo = nuevo ? null : { nombre: '', cuit: '' }">+ Nuevo</button>
    </div>
    <div v-if="nuevo" class="ps__nuevo">
      <input v-model="nuevo.nombre" class="form-control" placeholder="Razón social *" />
      <input v-model="nuevo.cuit" class="form-control" placeholder="CUIT" />
      <button type="button" class="btn btn-primary btn-sm" :disabled="!nuevo.nombre.trim()" @click="crear">Crear</button>
    </div>
    <p v-if="error" class="ps__error">{{ error }}</p>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { errMsg } from '../../composables/useToast'

defineProps({ modelValue: { type: Number, default: null }, disabled: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue', 'cambio'])
const { fetchJSON } = useApi()
const lista = ref([]); const nuevo = ref(null); const error = ref('')
const cargar = async () => { try { lista.value = await fetchJSON('/compras/proveedores') } catch (e) { error.value = errMsg(e) } }
const crear = async () => {
  error.value = ''
  try { const p = await fetchJSON('/compras/proveedores', { method: 'POST', body: JSON.stringify(nuevo.value) }); await cargar(); emit('update:modelValue', p.id); nuevo.value = null }
  catch (e) { error.value = errMsg(e) }
}
onMounted(cargar)
</script>

<style scoped>
.ps__fila { display: flex; gap: 8px; } .ps__fila select { flex: 1; }
.ps__nuevo { display: grid; grid-template-columns: 1fr 180px auto; gap: 8px; margin-top: 6px; }
.ps__error { color: var(--danger-solid); font-size: .85rem; margin: 4px 0 0; }
</style>
