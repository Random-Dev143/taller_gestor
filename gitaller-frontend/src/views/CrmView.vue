<template>
  <div class="crm">
    <header class="crm__cab">
      <div>
        <h1>CRM y posventa</h1>
        <p class="sub">Llamadas a clientes, encuestas de satisfacción, reclamos, retrabajos y lo que produjo cada persona.</p>
      </div>
      <div v-if="resumen" class="crm__resumen">
        <span :class="{ 'crm__alerta': resumen.vencidos }"><strong>{{ resumen.vencidos }}</strong> atrasadas</span>
        <span><strong>{{ resumen.hoy }}</strong> para hoy</span>
        <span><strong>{{ resumen.semana }}</strong> esta semana</span>
      </div>
    </header>

    <nav class="crm__tabs" role="tablist">
      <button v-for="t in tabs" :key="t.clave" role="tab" :aria-selected="tab === t.clave" :class="{ on: tab === t.clave }" @click="ir(t.clave)">{{ t.texto }}</button>
    </nav>

    <PanelLlamadas v-if="tab === 'llamadas'" @cambio="resumen = $event" />
    <PanelInactivos v-else-if="tab === 'inactivos'" />
    <PanelNps v-else-if="tab === 'nps'" />
    <PanelReclamos v-else-if="tab === 'reclamos'" />
    <PanelRetrabajos v-else-if="tab === 'retrabajos'" />
    <PanelProduccion v-else-if="tab === 'produccion'" />
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PanelLlamadas from '../components/crm/PanelLlamadas.vue'
import PanelInactivos from '../components/crm/PanelInactivos.vue'
import PanelNps from '../components/crm/PanelNps.vue'
import PanelReclamos from '../components/crm/PanelReclamos.vue'
import PanelRetrabajos from '../components/crm/PanelRetrabajos.vue'
import PanelProduccion from '../components/crm/PanelProduccion.vue'

const route = useRoute()
const router = useRouter()
const tabs = [
  { clave: 'llamadas', texto: 'Llamadas' },
  { clave: 'inactivos', texto: 'Clientes inactivos' },
  { clave: 'nps', texto: 'Encuestas y NPS' },
  { clave: 'reclamos', texto: 'Reclamos' },
  { clave: 'retrabajos', texto: 'Retrabajos' },
  { clave: 'produccion', texto: 'Mi producción' }
]
const valida = (t) => (tabs.some(x => x.clave === t) ? t : 'llamadas')
const tab = ref(valida(route.query.tab))
const resumen = ref(null)
// Al cambiar de pestaña se deja el tipo de llamada (es de la pestaña Llamadas).
const ir = (t) => router.replace({ query: { tab: t } })
watch(() => route.query.tab, (t) => { tab.value = valida(t) })
</script>

<style scoped>
.crm { display: grid; gap: 14px; max-width: 1400px; margin: 0 auto; }
.crm__cab { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: flex-start; }
.crm__cab h1 { margin: 0; }
.crm__cab .sub { margin: 4px 0 0; color: var(--muted); font-size: .85rem; max-width: 640px; }
.crm__resumen { display: flex; gap: 14px; font-size: .85rem; color: var(--muted); }
.crm__resumen strong { color: var(--text); font-size: 1.1rem; }
.crm__alerta, .crm__alerta strong { color: var(--danger, #b91c1c); }
.crm__tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border-soft); overflow-x: auto; }
.crm__tabs button { border: 0; background: transparent; padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; white-space: nowrap; color: var(--muted); }
.crm__tabs button.on { color: var(--text); border-bottom-color: var(--primary, #2563eb); font-weight: 600; }
</style>
