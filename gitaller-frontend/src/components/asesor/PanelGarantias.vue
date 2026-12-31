<template>
  <div class="panel-garantias">
    <div class="pg-barra">
      <div class="search" style="flex-basis: 360px;">
        <AppIcon name="search" />
        <input type="text" v-model="busqueda" class="form-control" aria-label="Buscar garantías"
               placeholder="Buscar por N° de OT, patente o proforma" @input="onBuscar" />
      </div>
      <BotonExportar titulo="Reclamos de garantía" :subtitulo="busqueda.trim() ? `Búsqueda: ${busqueda.trim()}` : ''" :columnas="colsExport" :filas="filas" />
      <button class="btn btn-secondary btn-sm" @click="cargar"><AppIcon name="refresh" /> Actualizar</button>
    </div>

    <p v-if="!loading && resumen" class="pg-resumen">{{ resumen }}</p>

    <div v-if="loading" class="loading-state"><div class="spinner"></div>Cargando garantías...</div>
    <div v-else-if="filas.length === 0" class="empty-state">
      {{ busqueda.trim() ? 'No se encontraron garantías con esa búsqueda.' : 'Todavía no hay OT de garantía o PDI finalizadas.' }}
    </div>

    <div v-if="avisos.total" class="pg-avisos" role="status">
      <strong>{{ avisos.total }} {{ avisos.total === 1 ? 'garantía con algo para atender' : 'garantías con algo para atender' }}:</strong>
      <span v-if="avisos.criticas"> {{ avisos.criticas }} con el reclamo vencido.</span>
      <span v-if="avisos.altas"> {{ avisos.altas }} por vencer o con pieza para enviar.</span>
      <span v-if="avisos.otras"> {{ avisos.otras }} con avisos menores.</span>
    </div>

    <div v-if="!loading && filas.length" class="table-wrapper">
      <table class="pg-tabla">
        <thead>
          <tr>
            <th>N° OT (garantía)</th>
            <th>Cliente / Unidad</th>
            <th>Cierre</th>
            <th>Total OT</th>
            <th>Fecha reclamo</th>
            <th>Monto solicitado</th>
            <th>Monto pagado</th>
            <th>N° SAP</th>
            <th>N° proforma (claim)</th>
            <th>Factura de la marca</th>
            <th>Estado</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="f in filas" :key="f.ot" :class="{ 'pg-editando': editando === f.ot }">
            <td><strong>{{ f.ot }}</strong></td>
            <td>{{ f.cliente }}<br /><small class="pg-sub">{{ f.patente }} · {{ $modelo(f.unidad) }}</small></td>
            <td>{{ fmtFechaHora(f.fecha_cierre) }}</td>
            <td>{{ fmtMoneda(f.monto_ot_garantia) }}</td>

            <!-- Modo edición: los 4 datos del reclamo -->
            <template v-if="editando === f.ot">
              <td><input type="date" class="form-control" v-model="form.fecha_reclamo" /></td>
              <td><InputMonto class="form-control pg-num" v-model="form.monto_solicitado" placeholder="0,00" /></td>
              <td><InputMonto class="form-control pg-num" v-model="form.monto_pagado" placeholder="0,00" /></td>
              <td><input type="text" class="form-control" maxlength="60" v-model="form.numero_sap" placeholder="N° de SAP" /></td>
              <td><input type="text" class="form-control" maxlength="60" v-model="form.numero_proforma" placeholder="N° de proforma" /></td>
              <td><input type="text" class="form-control" maxlength="40" v-model="form.factura_marca" placeholder="N° de factura" /></td>
              <td></td>
              <td class="pg-acciones">
                <button class="btn btn-success btn-sm" :disabled="guardando" @click="guardar(f)">{{ guardando ? 'Guardando...' : 'Guardar' }}</button>
                <button class="btn btn-outline btn-sm" :disabled="guardando" @click="cancelar">Cancelar</button>
              </td>
            </template>

            <!-- Modo lectura -->
            <template v-else>
              <td>{{ fmtFechaReclamo(f.fecha_reclamo) }}</td>
              <td>{{ fmtMoneda(f.monto_solicitado, true) }}</td>
              <td>{{ fmtMoneda(f.monto_pagado, true) }}<br v-if="difDe(f)" /><small v-if="difDe(f)" :class="'pg-dif pg-dif--' + difDe(f).clase">{{ difDe(f).texto }}</small></td>
              <td>{{ f.numero_sap || '—' }}</td>
              <td>{{ f.numero_proforma || '—' }}</td>
              <td>{{ f.factura_marca || '—' }}</td>
              <td><span class="badge pg-estado" :class="'pg-estado--' + estadoDe(f).clase" :title="estadoDe(f).causa || ''">{{ estadoDe(f).texto }}</span><div v-if="chipPlazo(f.plazos)" class="pg-plazo" :class="'pg-plazo--' + chipPlazo(f.plazos).clase">{{ chipPlazo(f.plazos).texto }}</div><div v-if="estadoDe(f).causa" class="pg-causa">{{ estadoDe(f).causa }}</div></td>
              <td class="pg-acciones">
                <button class="btn btn-outline btn-sm" v-can="'ot_editar'" @click="editar(f)">
                  {{ estadoDe(f).clase === 'vacio' ? 'Cargar reclamo' : 'Editar' }}
                </button>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import InputMonto from '../common/InputMonto.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { chipPlazo, resumenAlertas } from '../../utils/plazosGarantia'

const { fetchJSON } = useApi()
const toast = useToast()

const filas = ref([])
const avisos = computed(() => resumenAlertas(filas.value))
const colsExport = [
  { t: 'OT (garantía)', v: 'ot' }, { t: 'Cliente', v: 'cliente' }, { t: 'Patente', v: 'patente' }, { t: 'Unidad', v: 'unidad' }, { t: 'Cierre', v: 'fecha_cierre', tipo: 'fecha' },
  { t: 'N° SAP', v: 'numero_sap' }, { t: 'Proforma', v: 'numero_proforma' }, { t: 'Factura de la marca', v: 'factura_marca' }, { t: 'Fecha del reclamo', v: 'fecha_reclamo', tipo: 'fecha' }, { t: 'Monto de la OT', v: 'monto_ot_garantia', tipo: 'moneda' },
  { t: 'Monto solicitado', v: 'monto_solicitado', tipo: 'moneda' }, { t: 'Monto pagado', v: 'monto_pagado', tipo: 'moneda' }
]
const total = ref(0)
const limite = ref(30)
const loading = ref(true)
const busqueda = ref('')

const editando = ref(null)   // N° de OT de la fila en edición
const guardando = ref(false)
const form = ref({ fecha_reclamo: '', monto_solicitado: '', monto_pagado: '', numero_proforma: '', numero_sap: '', factura_marca: '' })

let timer = null
let pedido = 0               // descarta respuestas viejas si se escribe más rápido de lo que responde el servidor

const cargar = async () => {
  const mio = ++pedido
  loading.value = true
  try {
    const q = busqueda.value.trim()
    const r = await fetchJSON(`/ordenes/garantias/reclamos${q ? `?busqueda=${encodeURIComponent(q)}` : ''}`)
    if (mio !== pedido) return
    filas.value = r.data || []
    total.value = r.total || 0
    limite.value = r.limite || 30
    editando.value = null
  } catch (err) {
    if (mio === pedido) toast.error('Error cargando garantías: ' + errMsg(err))
  } finally {
    if (mio === pedido) loading.value = false
  }
}

const onBuscar = () => {
  clearTimeout(timer)
  timer = setTimeout(cargar, 350)
}

onMounted(cargar)
onUnmounted(() => clearTimeout(timer))

const resumen = computed(() => {
  if (busqueda.value.trim()) return `${total.value} resultado(s) — la búsqueda abarca todas las garantías finalizadas.`
  if (total.value > filas.value.length) return `Mostrando las últimas ${filas.value.length} de ${total.value} garantías finalizadas. Usá el buscador para ver las anteriores.`
  return `${total.value} garantía(s) / PDI finalizada(s).`
})

// ── Edición ──
const editar = (f) => {
  editando.value = f.ot
  form.value = {
    fecha_reclamo: f.fecha_reclamo || '',
    monto_solicitado: f.monto_solicitado ?? '',
    monto_pagado: f.monto_pagado ?? '',
    numero_proforma: f.numero_proforma || '',
    numero_sap: f.numero_sap || '',
    factura_marca: f.factura_marca || ''
  }
}
const cancelar = () => { editando.value = null }

const guardar = async (f) => {
  const { monto_solicitado, monto_pagado } = form.value
  for (const [v, nombre] of [[monto_solicitado, 'monto solicitado'], [monto_pagado, 'monto pagado']]) {
    if (v !== '' && v !== null && (!Number.isFinite(Number(v)) || Number(v) < 0)) return toast.error(`El ${nombre} debe ser un número mayor o igual a 0`)
  }
  guardando.value = true
  try {
    const r = await fetchJSON(`/ordenes/garantias/reclamos/${encodeURIComponent(f.ot)}`, { method: 'PUT', body: JSON.stringify(form.value) })
    // Se actualiza la fila en su lugar (sin recargar la lista: no se pierde el lugar ni la búsqueda)
    Object.assign(f, {
      fecha_reclamo: r.fecha_reclamo, monto_solicitado: r.monto_solicitado,
      monto_pagado: r.monto_pagado, numero_proforma: r.numero_proforma, numero_sap: r.numero_sap, factura_marca: r.factura_marca
    })
    editando.value = null
    toast.success(`Reclamo de la OT ${f.ot} guardado`)
  } catch (err) { toast.error(errMsg(err)) }
  finally { guardando.value = false }
}

// ── Presentación ──
// Indicador: lo que pagó la marca contra lo reclamado (más / menos / igual).
const difDe = (f) => {
  if (f.monto_pagado === null || f.monto_pagado === undefined || f.monto_solicitado === null || f.monto_solicitado === undefined) return null
  const d = Math.round((Number(f.monto_pagado) - Number(f.monto_solicitado)) * 100) / 100
  if (d === 0) return { clase: 'igual', texto: 'Pagó lo reclamado' }
  return d > 0 ? { clase: 'mas', texto: `Pagó ${moneda.format(d)} de más` } : { clase: 'menos', texto: `Pagó ${moneda.format(-d)} de menos` }
}
const estadoDe = (f) => {
  if (f.rechazo_en) return { clase: 'rechazado', texto: 'Rechazado', causa: f.rechazo_causa }
  if (f.monto_pagado !== null && f.monto_pagado !== undefined) return { clase: 'pagado', texto: 'Pagado' }
  if (f.fecha_reclamo || f.numero_proforma || (f.monto_solicitado !== null && f.monto_solicitado !== undefined)) return { clase: 'reclamado', texto: 'Reclamado' }
  return { clase: 'vacio', texto: 'Sin cargar' }
}

const moneda = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' })
const fmtMoneda = (v, guion = false) => (v === null || v === undefined) ? (guion ? '—' : moneda.format(0)) : moneda.format(v)

// fecha_reclamo es un día calendario (AAAA-MM-DD): se formatea sin pasar por Date, para que
// la zona horaria no la corra un día.
const fmtFechaReclamo = (d) => { if (!d) return '—'; const [a, m, dia] = d.split('-'); return `${dia}/${m}/${a}` }
const fmtFechaHora = (s) => {
  if (!s) return '—'
  const utc = s.includes('T') ? s : s.replace(' ', 'T') + 'Z'
  return new Date(utc).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
}
</script>

<style scoped>
.pg-barra { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.pg-barra .search-input { flex: 1; min-width: 240px; }
.pg-avisos { background: rgba(250, 204, 21, .13); border-radius: 6px; padding: 8px 12px; font-size: .88rem; margin: 0 0 10px; }
.pg-plazo { font-size: .74rem; margin-top: 4px; font-weight: 600; }
.pg-plazo--critica { color: #f87171; }
.pg-plazo--alta { color: #fb923c; }
.pg-plazo--media, .pg-plazo--info { color: var(--muted); }
.pg-plazo--ok { color: #4ade80; }
.pg-resumen { font-size: 0.85rem; color: var(--muted); margin: 0 0 10px; }
.pg-tabla td, .pg-tabla th { vertical-align: middle; }
.pg-sub { color: var(--muted); }
.pg-num { min-width: 110px; }
.pg-acciones { white-space: nowrap; }
.pg-acciones .btn + .btn { margin-left: 6px; }
.pg-editando { background: var(--border-soft); }
.pg-estado--pagado { background: var(--status-progress-bg); color: var(--status-progress-text); }
.pg-estado--reclamado { background: var(--status-warn-bg); color: var(--status-warn-text); }
.pg-dif--igual { color: var(--status-progress-text); }
.pg-dif--mas { color: #38bdf8; }
.pg-dif--menos { color: #f87171; font-weight: 600; }
.pg-estado--rechazado { background: rgba(239, 68, 68, .18); color: #f87171; }
.pg-causa { font-size: .75rem; color: var(--muted); max-width: 220px; margin-top: 2px; }
.pg-estado--vacio { background: var(--status-wait-bg); color: var(--status-wait-text); }
</style>
