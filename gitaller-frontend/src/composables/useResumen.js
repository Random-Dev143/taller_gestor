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
const turnosPorConfirmar = ref(0)   // turnos sin confirmar a 2 días hábiles o menos: hay que llamar al cliente
const repuestosPendientes = ref(0)
const posventaHoy = ref(0)
const facturasUrgentes = ref(0)   // OT controladas sin cuenta corriente y sin factura: hay que facturarlas ya

export function useResumen() {
  const { fetchJSON } = useApi()
  const authStore = useAuthStore()
  const refrescarResumen = async () => {
    try { const r = await fetchJSON('/turnos/resumen'); confirmadosSinOt.value = r.confirmados_sin_ot || 0; turnosPorConfirmar.value = r.a_confirmar || 0 }
    catch (e) { confirmadosSinOt.value = 0; turnosPorConfirmar.value = 0 } // sin permiso de turnos o sin conexión: no se muestra
    // Llamadas de posventa atrasadas o para hoy (solo quien tiene el CRM).
    const permisos = authStore.usuario?.permisos || []
    if (permisos.includes('crm_ver') || permisos.includes('crm_gestionar')) {
      try { const r = await fetchJSON('/crm/resumen'); posventaHoy.value = (r.vencidos || 0) + (r.hoy || 0) } catch (e) { posventaHoy.value = 0 }
    } else posventaHoy.value = 0
    // Facturación: solo quien carga facturas ve el contador.
    if (permisos.includes('factura_cargar')) {
      try { facturasUrgentes.value = (await fetchJSON('/tablero/facturas/resumen')).urgentes || 0 } catch (e) { facturasUrgentes.value = 0 }
    } else facturasUrgentes.value = 0
    // Solo para quien entrega repuestos (es el único que ve el contador): al resto no se le pide.
    if (!normalizarModulos(useConfigStore().config).conConfirmacion || !(authStore.usuario?.permisos || []).includes('repuesto_confirmar')) { repuestosPendientes.value = 0; return }
    try { repuestosPendientes.value = (await fetchJSON('/repuestos/pendientes/resumen')).total || 0 }
    catch (e) { repuestosPendientes.value = 0 }
  }
  return { confirmadosSinOt, turnosPorConfirmar, repuestosPendientes, posventaHoy, facturasUrgentes, refrescarResumen }
}
