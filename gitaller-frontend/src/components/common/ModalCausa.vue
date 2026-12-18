<template>
  <teleport to="body">
    <div v-if="e.abierto" class="modal-overlay" @click.self="cancelar">
      <div class="modal-content" style="max-width: 460px;" role="dialog" aria-modal="true" aria-labelledby="causa-t">
        <h2 id="causa-t">Causa de la modificación</h2>
        <p class="ayuda">{{ e.mensaje || 'Esta orden ya fue controlada. Todo cambio queda registrado con su causa, quién lo hizo y cómo estaba antes.' }}</p>
        <div class="form-group">
          <label for="causa-txt">¿Por qué se modifica?</label>
          <textarea id="causa-txt" ref="campo" v-model="texto" class="form-control" rows="3" maxlength="300" placeholder="Ej: error de tipeo en el kilometraje" @keydown.ctrl.enter="aceptar"></textarea>
          <small v-if="corto" class="alert-inline">Escribí al menos 5 caracteres.</small>
        </div>
        <div class="modal-actions">
          <button class="btn btn-secondary" @click="cancelar">Cancelar</button>
          <button class="btn btn-primary" @click="aceptar">Guardar el cambio</button>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script setup>
import { ref, watch, nextTick } from 'vue'
import { useCausa, cerrarCausa } from '../../composables/useCausa'

const e = useCausa()
const texto = ref('')
const corto = ref(false)
const campo = ref(null)

watch(() => e.abierto, async (v) => {
  if (v) { texto.value = ''; corto.value = false; await nextTick(); campo.value && campo.value.focus() }
})

const aceptar = () => {
  if (texto.value.trim().length < 5) { corto.value = true; return }
  cerrarCausa(texto.value.trim())
}
const cancelar = () => cerrarCausa(null)
</script>

<style scoped>
.ayuda { color: var(--muted); font-size: 0.9rem; margin: 0 0 14px; }
.alert-inline { color: var(--danger, #b3261e); }
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
</style>
