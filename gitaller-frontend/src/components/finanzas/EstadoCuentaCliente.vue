<template>
  <section v-if="d" class="ec card" :class="{ 'ec--mal': d.bloqueado }">
    <header class="ec__cab">
      <h3>Estado de cuenta</h3>
      <span v-if="d.bloqueado" class="status-tag status-danger">Bloqueado</span>
      <span v-else-if="d.aviso" class="status-tag status-wait">Aviso</span>
      <span v-else-if="d.saldo > 0" class="status-tag status-done">Con saldo</span>
      <span v-else class="status-tag status-done">Al día</span>
      <router-link v-if="verCuenta" :to="`/finanzas?tab=cuenta&cliente=${clienteId}`" class="btn btn-ghost btn-sm">Ver cuenta corriente</router-link>
    </header>
    <dl class="ec__datos">
      <div><dt>Saldo</dt><dd :class="{ ec__neg: d.saldo > 0 }">{{ plata(d.saldo) }}</dd></div>
      <div><dt>Vencido</dt><dd>{{ d.vencido ? plata(d.vencido) : '—' }}</dd></div>
      <div><dt>Atraso</dt><dd>{{ d.dias_atraso ? d.dias_atraso + ' días' : '—' }}</dd></div>
      <div v-if="d.limite_credito"><dt>Límite de crédito</dt><dd>{{ plata(d.limite_credito) }}</dd></div>
    </dl>
    <ul v-if="d.motivos?.length" class="ec__motivos"><li v-for="m in d.motivos" :key="m">{{ m }}</li></ul>
    <p v-if="d.bloqueado && d.bloqueo_motivo" class="ec__neg">Motivo del bloqueo: {{ d.bloqueo_motivo }}</p>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useAuthStore } from '../../stores/useAuthStore'
import { plata } from '../../utils/finanzasFmt'

const props = defineProps({ clienteId: { type: [Number, String], default: null } })
const { fetchJSON } = useApi(); const auth = useAuthStore()
const d = ref(null)
const verCuenta = computed(() => ['finanzas_ver', 'finanzas_gestionar', 'finanzas_cobrar'].some((p) => (auth.usuario?.permisos || []).includes(p)))
const cargar = async () => {
  d.value = null
  if (!props.clienteId) return
  try { d.value = await fetchJSON(`/finanzas/clientes/${props.clienteId}/deuda`) } catch { d.value = null }
}
watch(() => props.clienteId, cargar)
onMounted(cargar)
</script>

<style scoped>
.ec { display: grid; gap: 6px; } .ec--mal { border-color: var(--danger-solid); }
.ec__cab { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; } .ec__cab h3 { margin: 0 auto 0 0; font-size: .95rem; }
.ec__datos { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin: 0; }
.ec__datos dt { font-size: .72rem; color: var(--muted); } .ec__datos dd { margin: 0; font-variant-numeric: tabular-nums; }
.ec__motivos { margin: 0; padding-left: 18px; color: var(--status-warn-text); font-size: .88rem; } .ec__neg { color: var(--danger-solid); font-weight: 700; margin: 0; }
</style>
