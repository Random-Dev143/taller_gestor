<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <form class="modal-content mr" @submit.prevent="enviar">
      <button type="button" class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>Reclamado · OT {{ ot }}</h2>
      <p class="sub">PDI / garantía sin trabajos fuera de garantía: no se factura al cliente, se reclama a la marca. Cargá los datos del reclamo presentado; el monto pagado se carga después, junto con la factura de la marca.</p>
      <label class="mr__campo">N° de SAP del reclamo
        <input v-model="sap" class="form-control" maxlength="60" required autofocus placeholder="Ej.: 4500123456" />
      </label>
      <label class="mr__campo">Monto reclamado (total, sin IVA)
        <input v-model="monto" class="form-control" inputmode="decimal" required placeholder="0,00" />
      </label>
      <p v-if="error" class="mr__error">{{ error }}</p>
      <div class="mr__acc">
        <button type="button" class="btn btn-ghost" @click="$emit('close')">Cancelar</button>
        <button class="btn btn-warning" :disabled="enviando || !sap.trim() || !monto.trim()">Marcar como reclamado</button>
      </div>
    </form>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

// Marca una OT de PDI / garantía como reclamada a la marca: exige N° de SAP y monto reclamado (evita marcarla "para que no aparezca").
const props = defineProps({ ot: { type: String, required: true } })
const emit = defineEmits(['close', 'hecho'])
const { fetchJSON } = useApi()
const toast = useToast()
const sap = ref(''); const monto = ref(''); const error = ref(''); const enviando = ref(false)

const enviar = async () => {
  const n = Number(monto.value.trim().replace(/\./g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) { error.value = 'El monto reclamado debe ser mayor a 0.'; return }
  error.value = ''; enviando.value = true
  try {
    await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/reclamar`, { method: 'POST', body: JSON.stringify({ numero_sap: sap.value.trim(), monto_reclamado: n }) })
    toast.success(`OT ${props.ot} marcada como reclamada`)
    emit('hecho'); emit('close')
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
</script>

<style scoped>
.mr { max-width: 460px; }
.sub { font-size: .82rem; color: var(--muted); }
.mr__campo { display: flex; flex-direction: column; gap: 4px; margin: 10px 0; font-weight: 600; font-size: .9rem; }
.mr__error { color: #f87171; margin: 6px 0; }
.mr__acc { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
</style>
