<script setup>
// Campo de importe que entiende lo que se pega de la calculadora de Windows («1.690.041,6») y lo que se escribe a mano («10000.20»).
// Entrega al formulario un número (o '' si está vacío) y, al salir del campo, deja el texto limpio: 1690041.6
import { ref, watch } from 'vue'
import { parseNumero } from '../../utils/numeros.js'

defineOptions({ inheritAttrs: false })
const props = defineProps({ modelValue: { type: [Number, String], default: '' } })
const emit = defineEmits(['update:modelValue'])

const aTexto = (v) => (v === '' || v === null || v === undefined ? '' : String(v))
const texto = ref(aTexto(props.modelValue))
const mal = ref(false)

watch(() => props.modelValue, (v) => {
  // Si el valor cambió desde afuera (se cargó otra OT, se limpió el formulario), se actualiza el texto; si es lo mismo que se está tipeando, no se toca.
  const actual = texto.value.trim() === '' ? '' : parseNumero(texto.value)
  if (aTexto(v) !== aTexto(actual)) texto.value = aTexto(v)
})

const publicar = () => {
  const t = texto.value.trim()
  if (t === '') { mal.value = false; emit('update:modelValue', ''); return }
  const n = parseNumero(t)
  mal.value = Number.isNaN(n)
  if (!mal.value) emit('update:modelValue', n)
}
const alSalir = () => {
  const t = texto.value.trim()
  if (t !== '' && !mal.value) texto.value = String(parseNumero(t))
}
const alPegar = (e) => {
  const pegado = (e.clipboardData || window.clipboardData)?.getData('text') ?? ''
  const n = parseNumero(pegado)
  if (pegado.trim() === '' || Number.isNaN(n)) return          // si no se entiende, se deja pegar tal cual y se marca el error
  e.preventDefault()
  texto.value = String(n)
  publicar()
}
</script>

<template>
  <input
    v-bind="$attrs"
    v-model="texto"
    type="text"
    inputmode="decimal"
    autocomplete="off"
    :class="{ 'monto-mal': mal }"
    :title="mal ? 'No se entiende el número. Ejemplos: 1.690.041,60 o 10000.20' : $attrs.title"
    @input="publicar"
    @blur="alSalir"
    @paste="alPegar"
  />
</template>

<style scoped>
.monto-mal { border-color: var(--danger, #dc2626) !important; }
</style>
