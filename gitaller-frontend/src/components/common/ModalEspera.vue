<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content" style="max-width: 440px;">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>{{ reprogramar ? 'Reprogramar la espera' : 'Poner la OT en espera' }} <small class="ot-num">OT {{ ot }}</small></h2>
      <p class="ayuda">Mientras la OT espere, los mecánicos quedan libres para otras tareas: no cuenta en las horas asignadas ni en los turnos.
        Cuando llegue la fecha el sistema avisa, y la OT sigue sin contar hasta que alguien confirme que la situación cambió.</p>

      <div v-if="!reprogramar" class="form-group">
        <label for="esp-tipo">¿Qué se espera?</label>
        <select id="esp-tipo" v-model="tipo" class="form-control">
          <option v-for="t in TIPOS_ESPERA" :key="t.valor" :value="t.valor">{{ t.texto }}</option>
        </select>
      </div>
      <div class="form-group">
        <label for="esp-fecha">{{ (tipoActual && tipoActual.fecha) || 'Fecha estimada' }}</label>
        <input id="esp-fecha" type="date" v-model="fecha" class="form-control" :min="minimo" />
        <small v-if="!fecha && !reprogramar" class="text-muted">Podés dejarla vacía; sin fecha no habrá aviso.</small>
      </div>
      <div class="form-group">
        <label for="esp-nota">Nota (opcional)</label>
        <input id="esp-nota" type="text" v-model="nota" class="form-control" maxlength="200" placeholder="Ej.: bomba pedida a fábrica" />
      </div>
      <p v-if="error" class="error-msg">{{ error }}</p>
      <div class="acciones">
        <button class="btn btn-ghost" @click="$emit('close')">Cancelar</button>
        <button class="btn btn-primary" @click="confirmar">{{ reprogramar ? 'Guardar nueva fecha' : 'Confirmar espera' }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { TIPOS_ESPERA, tipoEspera, hoyIso } from '../../utils/esperas.js'

const props = defineProps({
  ot: { type: String, required: true },
  tipoInicial: { type: String, default: 'repuestos' },
  fechaInicial: { type: String, default: '' },
  notaInicial: { type: String, default: '' },
  reprogramar: { type: Boolean, default: false }
})
const emit = defineEmits(['close', 'confirm'])

const tipo = ref(props.tipoInicial)
const fecha = ref(props.fechaInicial || '')
const nota = ref(props.notaInicial || '')
const error = ref('')
const minimo = hoyIso()
const tipoActual = computed(() => tipoEspera(tipo.value))

const confirmar = () => {
  if (props.reprogramar && !fecha.value) { error.value = 'Indicá la nueva fecha estimada.'; return }
  emit('confirm', { tipo: tipo.value, fecha_estimada: fecha.value || null, nota: nota.value.trim() })
}
</script>

<style scoped>
.ot-num { font-weight: 500; color: var(--text-muted, #6b7280); margin-left: 6px; }
.ayuda { font-size: 0.85rem; color: var(--text-muted, #6b7280); margin: 0 0 12px; }
.form-group { margin-bottom: 12px; }
.acciones { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.error-msg { color: var(--danger, #b91c1c); font-size: 0.85rem; }
</style>
