<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content ma">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>Facturación de arrastre</h2>
      <p class="sub">Para las OT que ya se entregaron y se facturaron por fuera, antes de empezar a usar el libro. No se cargan una por una (quedarían fechadas hoy): se marcan como <strong>arrastre</strong>, dejan de alertar y de sumar en «por facturar», y más adelante se importan con su fecha real.</p>

      <label class="ma__campo">Marcar las OT entregadas, sin factura, cerradas hasta el
        <input v-model="hasta" type="date" class="form-control" :max="hoy" @change="ver" />
      </label>

      <p v-if="error" class="ma__error">{{ error }}</p>
      <div v-if="vista" class="ma__vista">
        <p><strong>{{ vista.total }}</strong> OT para marcar<span v-if="vista.desde"> (la más vieja, del {{ fecha(vista.desde) }})</span>.</p>
        <ul v-if="vista.ejemplos.length" class="sub"><li v-for="e in vista.ejemplos" :key="e.ot">OT {{ e.ot }} · {{ e.patente }} · {{ fecha(e.fecha) }}</li><li v-if="vista.total > vista.ejemplos.length">…y {{ vista.total - vista.ejemplos.length }} más</li></ul>
        <p class="sub">No se tocan las OT que siguen en taller, las que ya tienen factura ni las anuladas. Ya marcadas: {{ vista.ya_marcadas }}.</p>
      </div>

      <div class="ma__acc">
        <button class="btn btn-ghost" @click="$emit('close')">Cerrar</button>
        <button class="btn btn-primary" :disabled="!vista || !vista.total || enviando" @click="marcar">Marcar {{ vista ? vista.total : '' }} OT como arrastre</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { hoyIso } from '../../utils/esperas.js'

const emit = defineEmits(['close', 'cambio'])
const { fetchJSON } = useApi()
const toast = useToast()
const hoy = hoyIso()
const hasta = ref('')
const vista = ref(null); const error = ref(''); const enviando = ref(false)
const fecha = (d) => { const [a, m, dia] = String(d).split('-'); return `${dia}/${m}/${a}` }

const ver = async () => {
  vista.value = null; error.value = ''
  if (!hasta.value) return
  try { vista.value = await fetchJSON(`/tablero/arrastre?hasta=${hasta.value}`) } catch (e) { error.value = errMsg(e) }
}
const marcar = async () => {
  if (!confirm(`¿Marcar ${vista.value.total} OT como arrastre?\n\nDejan de figurar en Facturación (se ven con el filtro «Arrastre»).`)) return
  enviando.value = true
  try { const r = await fetchJSON('/tablero/arrastre', { method: 'POST', body: JSON.stringify({ hasta: hasta.value }) }); toast.success(r.status); emit('cambio'); await ver() }
  catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
onMounted(() => { try { hasta.value = localStorage.getItem('arrastre_hasta') || '' } catch (e) { /* sin almacenamiento */ } if (hasta.value) ver() })
</script>

<style scoped>
.ma { max-width: 540px; }
.sub { font-size: .84rem; color: var(--muted); }
.ma__campo { display: flex; flex-direction: column; gap: 4px; margin: 12px 0; font-weight: 600; }
.ma__vista { background: var(--border-soft); border-radius: 8px; padding: 10px 12px; }
.ma__vista ul { margin: 4px 0; padding-left: 18px; }
.ma__error { color: #f87171; }
.ma__acc { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
</style>
