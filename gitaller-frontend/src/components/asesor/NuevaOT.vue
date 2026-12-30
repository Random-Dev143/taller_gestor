<template>
  <div class="card form-card">
    <h2>Nueva orden de trabajo</h2>

    <form @submit.prevent="crearOT">
      <section class="form-section">
        <h3>Datos de la orden</h3>
        <div class="form-grid">
          <div class="form-group">
            <label>Número de OT *</label>
            <input type="text" v-model="form.ot" required />
          </div>
          <div class="form-group">
            <label>Fecha de apertura</label>
            <input type="datetime-local" v-model="form.fecha_apertura" />
          </div>
          <div class="form-group">
            <label>Asesor (legajo) *</label>
            <input type="text" v-model="form.asesor_legajo" required />
          </div>
          <div class="form-group">
            <label>Kilometraje</label>
            <input type="text" v-model="form.kilometraje" placeholder="Ej: 45000" />
          </div>
          <div class="form-group" style="grid-column: 1 / -1">
            <label>Tipo de servicio<span v-if="tipoServicioObligatorio"> *</span></label>
            <SelectorTiposServicio v-model="form.tipos_servicio" :marca="marcaNombre" :obligatorio="tipoServicioObligatorio" />
          </div>
          <div class="form-group">
            <label>Horas de motor</label>
            <input type="text" inputmode="numeric" v-model="form.horas_motor" placeholder="Opcional" />
          </div>
        </div>
      </section>

      <section class="form-section">
        <h3>Cliente y unidad</h3>
        <div class="form-grid">
          <div class="form-group">
            <label>Patente *</label>
            <input type="text" v-model="form.patente" @blur="buscarPatente" required placeholder="Ej: AB123CD" />
          </div>
          <div class="form-group" style="position: relative;">
            <label>Cliente *</label>
            <input type="text" v-model="form.cliente" @input="buscarClientes" required style="text-transform: uppercase;" autocomplete="off" />
            <ul v-if="clientesSugeridos.length > 0" class="autocomplete-list">
              <li v-for="c in clientesSugeridos" :key="c.id" @click="seleccionarCliente(c)">
                <strong>{{ c.nombre }}</strong> <span class="sub">{{ c.telefono || '' }}</span>
              </li>
            </ul>
          </div>
          <!-- Vehículos ya registrados a nombre del cliente elegido. Celda propia y siempre
               visible (deshabilitada hasta elegir cliente) con alto fijo, para que el formulario
               no se desplace. Elegir uno autocompleta patente, unidad y km; si el vehículo es
               nuevo se ignora y se completa a mano como siempre. -->
          <div class="form-group">
            <label>Vehículos del cliente</label>
            <select v-model="unidadElegida" :disabled="unidadesCliente.length === 0" @change="onElegirUnidad($event.target.value)">
              <option value="">{{ unidadesCliente.length === 0 ? 'Elegí un cliente de la lista' : `${unidadesCliente.length} vehículo(s) registrados` }}</option>
              <option v-for="u in unidadesCliente" :key="u.patente" :value="u.patente">{{ u.patente }} · {{ $modelo(u.unidad) }}</option>
            </select>
          </div>
          <div class="form-group">
            <label>Unidad *</label>
            <input type="text" v-model="form.unidad" required placeholder="Marca TIPO, MODELO" />
          </div>
        </div>
      </section>

      <section class="form-section">
        <h3>Falla informada <small>(obligatoria para cerrar garantías y PDI; se puede completar después en «Datos y documentos»)</small></h3>
        <div class="form-grid">
          <div class="form-group" style="grid-column: 1 / -1">
            <label>Falla expresada por el cliente</label>
            <textarea v-model="form.falla_cliente" rows="2" class="form-control" maxlength="1500" placeholder="Tal como la dijo el cliente"></textarea>
          </div>
          <div class="form-group">
            <label>Fecha de la falla</label>
            <input v-model="form.fecha_falla" type="date" class="form-control" />
          </div>
        </div>
      </section>

      <section class="form-section">
        <h3>Clasificación y tiempos</h3>
        <div class="form-grid">
          <div class="form-group">
            <label>¿Es garantía?</label>
            <select v-model="form.es_garantia">
              <option :value="0">No</option>
              <option :value="1">Sí</option>
            </select>
          </div>
          <div class="form-group">
            <label>¿Es retrabajo?</label>
            <select v-model="form.es_retrabajo">
              <option :value="0">No</option>
              <option :value="1">Sí, repite un trabajo anterior</option>
            </select>
          </div>
          <div v-if="form.es_retrabajo === 1" class="form-group">
            <label>OT original <small class="sub">(opcional)</small></label>
            <input type="text" v-model="form.ot_retrabajo_origen" placeholder="Ej: 12345" />
          </div>
          <div v-if="marcaNombre" class="form-group">
            <label>¿Es otra marca (no {{ marcaNombre }})?</label>
            <select v-model="form.es_no_iveco">
              <option :value="0">No, es {{ marcaNombre }}</option>
              <option :value="1">Sí, otra marca</option>
            </select>
          </div>
          <div class="form-group">
            <label>Horas asignadas</label>
            <input type="number" step="0.5" min="0" v-model="form.tiempo_asignado_horas" />
          </div>
        </div>
      </section>

      <section class="form-section">
        <h3>Facturación</h3>
        <div class="form-grid">
          <div class="form-group">
            <label>Repuestos facturables ($)</label>
            <input type="number" step="0.01" min="0" v-model="form.monto_repuestos" />
          </div>
          <div class="form-group">
            <label>Mano de obra facturable ($)</label>
            <input type="number" step="0.01" min="0" v-model="form.monto_mano_obra" />
          </div>
          <template v-if="form.es_garantia === 1">
            <div class="form-group">
              <label>Repuestos en garantía ($)</label>
              <input type="number" step="0.01" min="0" v-model="form.monto_repuestos_garantia" />
            </div>
            <div class="form-group">
              <label>Mano de obra en garantía ($)</label>
              <input type="number" step="0.01" min="0" v-model="form.monto_mano_obra_garantia" />
            </div>
          </template>
        </div>

        <div class="callout">
          <label class="callout__check">
            <input type="checkbox" v-model="tieneBonificacion" />
            <strong>Aplicar bonificación o descuento al cliente</strong>
          </label>
          <template v-if="tieneBonificacion">
            <div class="callout__fields">
              <div class="form-group">
                <label>Porcentaje (%)</label>
                <input type="number" step="1" min="0" max="100" v-model.number="porcentajeDescuento" />
              </div>
              <div class="form-group">
                <label>Monto a descontar ($)</label>
                <input type="text" :value="formatCurrency(montoDescuentoCalculado)" readonly />
              </div>
              <div class="form-group callout__motivo">
                <label>Motivo del descuento *</label>
                <input type="text" v-model="descuentoMotivo" placeholder="Ej: reclamo, cliente frecuente, acuerdo comercial" required />
              </div>
            </div>
            <p class="callout__nota">El descuento queda <strong>pendiente de autorización</strong> del administrador y no se resta de la facturación de los informes hasta que sea aprobado.</p>
          </template>
        </div>
      </section>

      <div class="form-actions">
        <div class="total">
          <small>Total de la OT (cliente + garantía{{ tieneBonificacion ? ' − bonificación' : '' }})</small>
          <strong>{{ formatCurrency((form.monto_repuestos || 0) + (form.monto_mano_obra || 0) + (form.monto_repuestos_garantia || 0) + (form.monto_mano_obra_garantia || 0) - (tieneBonificacion ? montoDescuentoCalculado : 0)) }}</strong>
        </div>
        <button type="submit" class="btn" :disabled="enviando">{{ enviando ? 'Creando...' : 'Crear OT' }}</button>
      </div>
    </form>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useModulos } from '../../composables/useModulos'
import SelectorTiposServicio from './SelectorTiposServicio.vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const emit = defineEmits(['ot-creada'])
const { marcaNombre, tipoServicioObligatorio } = useModulos()
const { fetchJSON } = useApi()
const toast = useToast()

const formatCurrency = (val) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(val || 0)

const formBase = {
  ot: '', patente: '', cliente: '', unidad: '', kilometraje: '', tipos_servicio: [], horas_motor: '',
  asesor_legajo: '', fecha_apertura: '', falla_cliente: '', fecha_falla: '', tiempo_asignado_horas: 0,
  tiempo_facturado_horas: 0, es_garantia: 0, es_no_iveco: 0, es_retrabajo: 0, ot_retrabajo_origen: '',
  monto_repuestos: 0, monto_mano_obra: 0, monto_repuestos_garantia: 0, monto_mano_obra_garantia: 0
}

const form = ref({ ...formBase })
const tieneBonificacion = ref(false)
const porcentajeDescuento = ref(0)
const descuentoMotivo = ref('')
const montoDescuentoCalculado = computed(() => {
  const subtotal = (Number(form.value.monto_repuestos) || 0) + (Number(form.value.monto_mano_obra) || 0)
  return Math.round(subtotal * ((Number(porcentajeDescuento.value) || 0) / 100) * 100) / 100
})
const enviando = ref(false)
const clientesSugeridos = ref([])
const unidadesCliente = ref([])
const unidadElegida = ref('') // patente elegida en el desplegable ('' = ninguna)
let searchTimeout = null

const normalizarPatente = (pat) => pat.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()

const buscarPatente = async () => {
  form.value.patente = normalizarPatente(form.value.patente)
  if (form.value.patente.length < 3) return

  try {
    const unidadData = await fetchJSON(`/unidades/${encodeURIComponent(form.value.patente)}`)
    if (unidadData) {
      form.value.cliente = unidadData.cliente || ''
      form.value.unidad = unidadData.unidad || ''
      toast.info(`Datos autocompletados para ${form.value.patente}`, 2500)
    }
  } catch (err) {}
}

const buscarClientes = () => {
  form.value.cliente = form.value.cliente.toUpperCase()
  unidadesCliente.value = []
  unidadElegida.value = ''
  clearTimeout(searchTimeout)
  if (form.value.cliente.length < 2) {
    clientesSugeridos.value = []
    return
  }
  searchTimeout = setTimeout(async () => {
    try {
      clientesSugeridos.value = await fetchJSON(`/unidades/clientes/buscar?q=${encodeURIComponent(form.value.cliente)}`)
    } catch (e) { }
  }, 300)
}

const seleccionarCliente = async (cliente) => {
  form.value.cliente = cliente.nombre
  clientesSugeridos.value = []
  unidadElegida.value = ''
  try {
    unidadesCliente.value = await fetchJSON(`/unidades/cliente/${cliente.id}`)
  } catch (e) {
    unidadesCliente.value = []
  }
}

const seleccionarUnidad = (unidad) => {
  form.value.patente = unidad.patente
  form.value.unidad = unidad.unidad
  if (unidad.ultimo_kilometraje) form.value.kilometraje = unidad.ultimo_kilometraje
  toast.info(`Vehículo ${unidad.patente} cargado`, 2000)
}

// Al elegir en el desplegable. Volver a "— vehículos registrados —" no hace nada
// (los campos ya cargados se editan a mano, como siempre).
const onElegirUnidad = (patente) => {
  const unidad = unidadesCliente.value.find(u => u.patente === patente)
  if (unidad) seleccionarUnidad(unidad)
}

// Si después de elegir un vehículo la persona edita la patente a mano, el
// desplegable deja de mostrar un vehículo que ya no es el cargado.
watch(() => form.value.patente, (p) => {
  if (unidadElegida.value && p !== unidadElegida.value) unidadElegida.value = ''
})

const crearOT = async () => {
  if (tipoServicioObligatorio.value && !form.value.tipos_servicio.length) {
    toast.error('Elegí al menos un tipo de servicio')
    return
  }
  if (tieneBonificacion.value && !descuentoMotivo.value.trim()) {
    toast.error('Indicá el motivo de la bonificación/descuento')
    return
  }

  enviando.value = true
  try {
    form.value.patente = normalizarPatente(form.value.patente)
    // La hora tipeada es local: se envía como instante UTC explícito (con "Z") para que no dependa
    // del huso horario del servidor.
    form.value.fecha_apertura = form.value.fecha_apertura
      ? new Date(form.value.fecha_apertura).toISOString()
      : new Date().toISOString()

    // Si desmarcan garantía, forzamos los montos de garantía a 0 para no arrastrar basura
    if (form.value.es_garantia === 0) {
      form.value.monto_repuestos_garantia = 0
      form.value.monto_mano_obra_garantia = 0
    }

    const payload = {
      ...form.value,
      monto_descuento: tieneBonificacion.value ? montoDescuentoCalculado.value : 0,
      descuento_motivo: tieneBonificacion.value ? descuentoMotivo.value.trim() : ''
    }

    await fetchJSON('/ordenes', { method: 'POST', body: JSON.stringify(payload) })
    toast.success('OT creada correctamente' + (tieneBonificacion.value ? ' (bonificación pendiente de autorización)' : ''))
    form.value = { ...formBase }
    tieneBonificacion.value = false
    porcentajeDescuento.value = 0
    descuentoMotivo.value = ''
    unidadesCliente.value = []
    unidadElegida.value = ''
    emit('ot-creada')
  } catch (err) { toast.error('Error al crear la OT: ' + errMsg(err)) } 
  finally { enviando.value = false }
}
</script>

<style scoped>
.autocomplete-list {
  position: absolute; top: 100%; left: 0; right: 0;
  background: var(--surface); border: 1px solid var(--border); border-radius: 4px;
  box-shadow: var(--shadow-sm); list-style: none; padding: 0; margin: 4px 0 0 0;
  z-index: 1000; max-height: 180px; overflow-y: auto;
}
.autocomplete-list li { padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border-soft); display: flex; justify-content: space-between;}
.autocomplete-list li:hover { background: var(--primary-light); color: var(--primary-text); }
.sub { font-size: 0.8rem; color: var(--text-soft); font-weight: normal; }
</style>
