<script setup>
// Visor de PDF dentro de la app de escritorio: el documento se ve en una ventana de la propia app, sin abrir otro programa.
// En el navegador (versión web) no se usa: ahí el PDF se abre en una pestaña nueva.
import { onMounted, onBeforeUnmount } from 'vue'
import { visorPdf, cerrarVisor } from '../../composables/visorPdf'

const alTecla = (e) => { if (e.key === 'Escape' && visorPdf.abierto) cerrarVisor() }
onMounted(() => window.addEventListener('keydown', alTecla))
onBeforeUnmount(() => window.removeEventListener('keydown', alTecla))
</script>

<template>
  <div v-if="visorPdf.abierto" class="visor-overlay" @click.self="cerrarVisor">
    <div class="visor" role="dialog" aria-modal="true" :aria-label="visorPdf.nombre">
      <header class="visor__barra">
        <strong class="visor__nombre" :title="visorPdf.nombre">{{ visorPdf.nombre }}</strong>
        <button type="button" class="visor__cerrar" aria-label="Cerrar" @click="cerrarVisor">&times;</button>
      </header>
      <iframe class="visor__marco" :src="visorPdf.url" :title="visorPdf.nombre"></iframe>
    </div>
  </div>
</template>

<style scoped>
.visor-overlay { position: fixed; inset: 0; z-index: 2000; background: var(--overlay); display: flex; align-items: center; justify-content: center; padding: 16px; }
.visor { background: var(--surface-raised); color: var(--text); border-radius: 12px; width: min(1200px, 100%); height: 100%; display: flex; flex-direction: column; overflow: hidden; box-shadow: var(--shadow-md); }
.visor__barra { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--border-soft); }
.visor__nombre { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.visor__cerrar { font-size: 1.6rem; line-height: 1; background: transparent; border: none; color: var(--muted); cursor: pointer; padding: 0 6px; }
.visor__marco { flex: 1; width: 100%; border: 0; background: #fff; }
</style>
