<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content" style="max-width: 400px;">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>Pausar Tarea</h2>
      <div class="form-group">
        <label>Motivo de la pausa</label>
        <select v-model="motivo" required class="form-control">
          <option value="En Espera">Pausa normal (Almuerzo / Fin de turno)</option>
          <option value="Espera de Repuestos">Espera de Repuestos</option>
          <option value="Trabajos de Terceros">Trabajos de Terceros</option>
        </select>
      </div>
      <div v-if="motivo !== 'En Espera'" class="form-group">
        <label for="pausa-fecha">{{ motivo === 'Espera de Repuestos' ? 'Fecha estimada de llegada del repuesto' : 'Fecha estimada de entrega del trabajo' }} (opcional)</label>
        <input id="pausa-fecha" type="date" v-model="fecha" class="form-control" :min="hoy" />
        <small class="text-muted">Mientras esperás, la OT no cuenta en tu agenda y podés tomar otras tareas. Cuando llegue la fecha te vamos a avisar.</small>
      </div>
      <button class="btn btn-warning w-100 mt-15" @click="$emit('confirm', motivo, motivo === 'En Espera' ? null : (fecha || null))">Confirmar Pausa</button>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { hoyIso } from '../../utils/esperas.js'
defineEmits(['close', 'confirm'])
const motivo = ref('En Espera')
const fecha = ref('')
const hoy = hoyIso()
</script>
