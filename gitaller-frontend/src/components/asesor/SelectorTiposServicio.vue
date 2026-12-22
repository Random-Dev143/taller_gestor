<template>
  <div class="tipos-servicio">
    <div v-for="g in grupos" :key="g.clave" class="tipos-servicio__grupo">
      <span class="tipos-servicio__titulo">{{ g.titulo }}</span>
      <div class="tipos-servicio__chips">
        <button v-for="t in g.tipos" :key="t.valor" type="button" class="tipos-servicio__chip"
                :class="{ 'is-on': modelValue.includes(t.valor) }" :aria-pressed="modelValue.includes(t.valor)"
                @click="alternar(t.valor)">{{ t.texto }}</button>
      </div>
    </div>
    <small class="tipos-servicio__ayuda">
      Podés elegir más de uno (por ejemplo, Servicio M1 + Reparación). Los servicios programados y la pre-entrega cuentan para el próximo service.
      <template v-if="!modelValue.length"> · {{ obligatorio ? 'Elegí al menos uno.' : 'Sin especificar.' }}</template>
    </small>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { gruposTipoServicio } from '../../utils/tiposServicio.js'

const props = defineProps({ modelValue: { type: Array, default: () => [] }, marca: { type: String, default: '' }, obligatorio: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])
const grupos = computed(() => gruposTipoServicio(props.marca))
// El orden de elección se conserva: el primero queda como tipo principal de la OT.
const alternar = (v) => emit('update:modelValue', props.modelValue.includes(v) ? props.modelValue.filter(x => x !== v) : [...props.modelValue, v])
</script>

<style scoped>
.tipos-servicio { display: flex; flex-direction: column; gap: 8px; }
.tipos-servicio__grupo { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.tipos-servicio__titulo { min-width: 140px; font-size: 12px; font-weight: 600; color: var(--muted); }
.tipos-servicio__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tipos-servicio__chip { padding: 5px 11px; font-size: 13px; border-radius: 999px; cursor: pointer; background: var(--chip-bg); color: inherit; border: 1px solid var(--border-soft); }
.tipos-servicio__chip:hover { border-color: var(--primary); }
.tipos-servicio__chip.is-on { background: var(--primary); border-color: var(--primary); color: #fff; font-weight: 600; }
.tipos-servicio__ayuda { color: var(--muted); }
</style>
