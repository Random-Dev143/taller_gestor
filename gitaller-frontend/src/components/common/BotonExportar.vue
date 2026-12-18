<template>
  <div class="bex" ref="raiz">
    <button type="button" class="btn btn-secondary btn-sm" :disabled="ocupado" :aria-expanded="abierto" aria-haspopup="menu" @click="abierto = !abierto">
      <AppIcon name="download" /> {{ ocupado ? 'Exportando…' : 'Exportar' }}
    </button>
    <div v-if="abierto" class="bex__menu" role="menu">
      <button type="button" role="menuitem" @click="ir('xlsx')">Excel (.xlsx)</button>
      <button type="button" role="menuitem" @click="ir('pdf')">PDF</button>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import AppIcon from './AppIcon.vue'
import { useExportar } from '../../composables/useExportar'

// Uso mínimo:  <BotonExportar titulo="Reclamos" :columnas="cols" :filas="lista" />
// Con varias tablas:  <BotonExportar titulo="Tablero" :hojas="[{ nombre, columnas, filas }, ...]" />
// Si la lista está paginada y hay que traer todo:  :obtener="async () => filas"  (reemplaza a `filas`).
const props = defineProps({
  titulo: { type: String, required: true },
  subtitulo: { type: String, default: '' },
  nombre: { type: String, default: '' },
  // Nombre exacto del archivo (sin fecha ni cambios), p. ej. el de un turno: 123_CLIENTE_ABC123
  archivo: { type: String, default: '' },
  columnas: { type: Array, default: () => [] },
  filas: { type: Array, default: () => [] },
  hojas: { type: Array, default: null },
  obtener: { type: Function, default: null }
})

const { exportar } = useExportar()
const abierto = ref(false), ocupado = ref(false), raiz = ref(null)

const ir = async (formato) => {
  abierto.value = false; ocupado.value = true
  try {
    let hojas = props.hojas
    if (!hojas) hojas = [{ nombre: props.titulo, columnas: props.columnas, filas: props.obtener ? await props.obtener() : props.filas }]
    await exportar(formato === 'pdf' ? 'pdf' : 'xlsx', { titulo: props.titulo, subtitulo: props.subtitulo, nombre: props.nombre || props.titulo, archivo: props.archivo, hojas })
  } finally { ocupado.value = false }
}

const fuera = (e) => { if (raiz.value && !raiz.value.contains(e.target)) abierto.value = false }
const tecla = (e) => { if (e.key === 'Escape') abierto.value = false }
onMounted(() => { document.addEventListener('click', fuera); document.addEventListener('keydown', tecla) })
onBeforeUnmount(() => { document.removeEventListener('click', fuera); document.removeEventListener('keydown', tecla) })
</script>

<style scoped>
.bex { position: relative; display: inline-block; }
.bex__menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 30; background: var(--surface, #fff); border: 1px solid var(--border, #cbd5e1); box-shadow: 0 6px 18px rgba(0,0,0,.14); min-width: 150px; display: grid; }
.bex__menu button { border: 0; background: transparent; text-align: left; padding: 8px 14px; cursor: pointer; font: inherit; color: var(--text); }
.bex__menu button:hover, .bex__menu button:focus-visible { background: var(--border-soft, #e2e8f0); outline: none; }
</style>
