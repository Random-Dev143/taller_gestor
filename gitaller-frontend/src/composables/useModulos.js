import { computed } from 'vue'
import { useConfigStore } from '../stores/useConfigStore'
import { normalizarModulos } from '../utils/modulos'

// Qué módulos tiene encendidos este taller (se cambia en Configuración). Reactivo.
export function useModulos() {
  const configStore = useConfigStore()
  const m = computed(() => normalizarModulos(configStore.config))
  return {
    minutosPorUt: computed(() => m.value.minutosPorUt),
    modoRepuestos: computed(() => m.value.modoRepuestos),
    repuestosActivo: computed(() => m.value.repuestosActivo),
    conConfirmacion: computed(() => m.value.conConfirmacion),
    controlStock: computed(() => m.value.controlStock),
    marcaNombre: computed(() => m.value.marcaNombre),
    tipoServicioObligatorio: computed(() => m.value.tipoServicioObligatorio),
    contabilidadActiva: computed(() => m.value.contabilidadActiva),
    nombreMetrica: computed(() => m.value.nombreMetrica)
  }
}
