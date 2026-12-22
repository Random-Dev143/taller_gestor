// Composable de dominio para la Agenda de Clientes/Unidades.
//
// Mismo criterio que useUsuarios.js: AgendaClientes.vue solo necesita
// disparar acciones y reaccionar al resultado — el "cómo" de pedir y
// mutar los datos vive acá.
import { ref } from 'vue'
import { useApi } from './useApi'
import { useToast, errMsg } from './useToast'

export function useAgenda() {
  const { fetchJSON } = useApi()
  const toast = useToast()

  const unidadesRaw = ref([])
  const loading = ref(true)
  // La búsqueda y la paginación las hace el servidor (por cliente): no se baja toda la agenda.
  const busqueda = ref('')
  const pagina = ref(1)
  const totalClientes = ref(0)
  const POR_PAGINA = 30
  const consulta = (extra) => `/unidades?q=${encodeURIComponent(busqueda.value.trim())}${extra}`

  const cargarAgenda = async () => {
    loading.value = true
    try {
      const r = await fetchJSON(consulta(`&pagina=${pagina.value}&por_pagina=${POR_PAGINA}`))
      unidadesRaw.value = r.unidades
      totalClientes.value = r.total
      // Si se borró la última página (por ejemplo al cambiar de cliente una unidad), se vuelve a la anterior.
      if (!r.unidades.length && pagina.value > 1) { pagina.value -= 1; return await cargarAgenda() }
    } catch (err) {
      toast.error(errMsg(err))
    } finally {
      loading.value = false
    }
  }

  const crearCliente = async (form) => {
    try {
      const payload = { ...form, patente: form.patente.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() }
      await fetchJSON('/unidades', { method: 'POST', body: JSON.stringify(payload) })
      toast.success('Cliente/Unidad agregado')
      await cargarAgenda()
      return true
    } catch (err) {
      toast.error(errMsg(err))
      return false
    }
  }

  const guardarEdicion = async (id, patente, editForm) => {
    try {
      const res = await fetchJSON(`/unidades/${id}`, { method: 'PUT', body: JSON.stringify({ ...editForm, patente }) })
      toast.success(res?.patente_cambiada
        ? `Patente corregida a ${res.patente} (${res.ordenes_de_la_unidad} OT actualizadas)`
        : 'Actualizado')
      await cargarAgenda()
      return true
    } catch (err) {
      toast.error(errMsg(err))
      return false
    }
  }

  // Todo lo que coincide con la búsqueda (para exportar), sin paginar.
  const obtenerTodo = async () => (await fetchJSON(consulta('&por_pagina=0'))).unidades

  return { unidadesRaw, loading, busqueda, pagina, totalClientes, POR_PAGINA, cargarAgenda, obtenerTodo, crearCliente, guardarEdicion }
}
