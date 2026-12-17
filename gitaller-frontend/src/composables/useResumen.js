import { ref } from 'vue'
import { useApi } from './useApi'
import { useAuthStore } from '../stores/useAuthStore'
import { useConfigStore } from '../stores/useConfigStore'
import { normalizarModulos } from '../utils/modulos'

// Contadores compartidos del menú lateral:
//   · confirmadosSinOt: turnos confirmados que esperan su OT (el punto rojo de Turnos).
//   · repuestosPendientes: pedidos de repuestos esperando que repuestos los entregue (el punto rojo de Repuestos).
// Los refresca el layout cada minuto y las pantallas cuando algo cambia.
const confirmadosSinOt = ref(0)
const repuestosPendientes = ref(0)

export function useResumen() {
  const { fetchJSON } = useApi()
  const authStore = useAuthStore()
  const refrescarResumen = async () => {
    try { confirmadosSinOt.value = (await fetchJSON('/turnos/resumen')).confirmados_sin_ot || 0 }
    catch (e) { confirmadosSinOt.value = 0 } // sin permiso de turnos o sin conexión: no se muestra
    // Solo para quien entrega repuestos (es el único que ve el contador): al resto no se le pide.
    if (!normalizarModulos(useConfigStore().config).conConfirmacion || !(authStore.usuario?.permisos || []).includes('repuesto_confirmar')) { repuestosPendientes.value = 0; return }
    try { repuestosPendientes.value = (await fetchJSON('/repuestos/pendientes/resumen')).total || 0 }
    catch (e) { repuestosPendientes.value = 0 }
  }
  return { confirmadosSinOt, repuestosPendientes, refrescarResumen }
}
