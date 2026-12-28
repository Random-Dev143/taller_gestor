<template>
  <div>
    <div class="segmented" role="tablist">
      <button v-for="t in pestanas" :key="t.id" role="tab" :aria-selected="tab === t.id" :class="{ 'is-active': tab === t.id }" @click="elegir(t.id)">{{ t.texto }}</button>
    </div>
    <InformesMensuales v-if="tab === 'mensual'" />
    <InformesCruzados v-else-if="tab === 'turnos'" />
    <InformesMotivos v-else-if="tab === 'motivos'" />
    <FacturacionMensual v-else-if="tab === 'facturacion'" />
    <section v-else-if="tab === 'csi'" class="csi">
      <p class="text-muted csi__intro">Índice de satisfacción del cliente: la planilla de encuestas NPS (marca, unidad y concesionario) para cargar en el sistema de la marca. Las respuestas se cargan en CRM → Encuestas y NPS.</p>
      <PlanillaNpsPanel />
    </section>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/useAuthStore'
import InformesMensuales from '../components/common/InformesMensuales.vue'
import InformesCruzados from '../components/informes/InformesCruzados.vue'
import InformesMotivos from '../components/informes/InformesMotivos.vue'
import FacturacionMensual from '../components/informes/FacturacionMensual.vue'
import PlanillaNpsPanel from '../components/informes/PlanillaNpsPanel.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const permisos = computed(() => authStore.usuario?.permisos || [])
const tiene = (...lista) => lista.some(p => permisos.value.includes(p))

// Cada informe es su propia pestaña (y su propio acceso en el menú): el informe del taller ya no lleva pegada la planilla del CSI.
const pestanas = computed(() => [
  ...(tiene('informe_financiero', 'informe_operativo', 'informe_taller') ? [{ id: 'mensual', texto: 'Informe del taller' }] : []),
  ...(tiene('informe_financiero') ? [{ id: 'facturacion', texto: 'Facturado y trabajo del mes' }] : []),
  ...(tiene('informe_operativo', 'informe_financiero') ? [{ id: 'turnos', texto: 'Turnos y presupuestos' }] : []),
  ...(tiene('informe_operativo') ? [{ id: 'motivos', texto: 'Motivos y tareas' }] : []),
  ...(tiene('informe_nps') ? [{ id: 'csi', texto: 'CSI (satisfacción)' }] : [])
])
const valida = (t) => (pestanas.value.some(x => x.id === t) ? t : (pestanas.value[0]?.id || 'mensual'))
const tab = ref(valida(route.query.tab))
// La pestaña elegida queda en la dirección: se puede compartir, volver con "atrás" y abrirla desde el menú.
const elegir = (id) => { tab.value = id; router.replace({ query: { ...route.query, tab: id } }) }
watch(() => route.query.tab, (t) => { tab.value = valida(t) })
</script>

<style scoped>
.csi { display: grid; gap: 12px; }
.csi__intro { margin: 12px 0 0; font-size: 0.9rem; }
</style>
