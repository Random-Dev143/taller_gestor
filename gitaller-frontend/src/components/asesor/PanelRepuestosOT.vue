<template>
  <section v-if="visible" class="rep">
    <div class="rep__cab">
      <h3>Repuestos y materiales</h3>
      <button v-if="puedeSolicitar && !finalizada && !formAbierto" class="btn btn-outline btn-sm" @click="abrirForm"><AppIcon name="plus" /> {{ conConfirmacion ? 'Pedir repuesto' : 'Registrar repuesto usado' }}</button>
    </div>

    <!-- ── Pedir ── -->
    <div v-if="formAbierto" class="rep__form card">
      <div class="rep__modo">
        <label><input type="radio" v-model="modo" value="Catalogo" /> Del catálogo</label>
        <label title="Escribí qué necesitás; repuestos le pone el código"><input type="radio" v-model="modo" value="Criollo" /> Lo escribo yo (sin código)</label>
        <label><input type="radio" v-model="modo" value="Compra_Directa" /> Cargo directo: compra</label>
        <label><input type="radio" v-model="modo" value="Servicio_Tercero" /> Cargo directo: servicio de terceros</label>
      </div>

      <template v-if="modo === 'Catalogo'">
        <BuscadorRepuestos v-if="!elegida" @elegir="elegida = $event" />
        <div v-else class="rep__pieza">
          <div>
            <strong class="np">{{ elegida.np }}</strong> {{ elegida.descripcion }}
            <div class="sub"><template v-if="controlStock">{{ elegida.stock_actual > 0 ? `Stock ${elegida.stock_actual}` : 'Sin stock: igual se puede pedir, repuestos lo ve en su cola' }} · </template><template v-if="elegida.ubicacion_fisica">{{ elegida.ubicacion_fisica }} · </template>{{ moneda(elegida.precio_venta_actual) }} c/u</div>
          </div>
          <button class="btn btn-ghost btn-sm" @click="elegida = null">Cambiar</button>
        </div>
      </template>
      <template v-else-if="modo === 'Criollo'">
        <input v-model="f.descripcion_cargo" class="form-control" placeholder="Qué repuesto necesitás (ej. filtro de aceite del Daily 2019)" />
        <p class="sub">No hace falta el número de parte: repuestos lo busca y le pone el código antes de entregarlo.</p>
      </template>
      <template v-else>
        <input v-model="f.descripcion_cargo" class="form-control" placeholder="Descripción (ej. Rectificación de tapa de cilindros)" />
        <div class="rep__fila">
          <label class="rep__campo">Comprobante N.º <input v-model="f.factura" class="form-control" maxlength="60" placeholder="Factura o remito del proveedor" /></label>
          <label class="rep__campo">Precio de compra $ <small>(lo que nos costó, sin IVA)</small><input v-model="f.costo" class="form-control" inputmode="decimal" /></label>
          <label class="rep__campo">Precio de venta $ <small>(lo que paga el cliente, sin IVA)</small><input v-model="f.venta" class="form-control" inputmode="decimal" /></label>
        </div>
        <p class="sub">Los importes son totales (por toda la cantidad) y siempre sin IVA.<template v-if="margenCargo !== null"> Margen: <strong>{{ moneda(margenCargo) }}</strong>.</template></p>
      </template>

      <div class="rep__fila">
        <label class="rep__campo">Cantidad <input v-model="f.cantidad" class="form-control" inputmode="decimal" /></label>
        <label v-if="actividades.length" class="rep__campo rep__campo--ancho">Para la tarea
          <select v-model="f.actividad_id" class="form-control">
            <option value="">— Sin tarea en particular —</option>
            <option v-for="a in actividades" :key="a.id" :value="a.id">{{ a.descripcion }}</option>
          </select>
        </label>
        <label class="rep__check"><input type="checkbox" v-model="f.es_garantia" /> Es de garantía</label>
      </div>
      <input v-model="f.nota" class="form-control" :placeholder="conConfirmacion ? 'Nota para repuestos (opcional)' : 'Nota (opcional)'" />
      <p v-if="error" class="rep__error">{{ error }}</p>
      <div class="rep__acc">
        <button class="btn btn-ghost btn-sm" @click="cerrarForm">Cancelar</button>
        <button class="btn btn-primary btn-sm" :disabled="enviando" @click="pedir">{{ conConfirmacion ? 'Enviar pedido a repuestos' : 'Registrar' }}</button>
      </div>
    </div>

    <!-- ── Lista ── -->
    <p v-if="cargando" class="sub">Cargando…</p>
    <p v-else-if="!cargos.length" class="vacio">{{ conConfirmacion ? 'Todavía no se pidió ningún repuesto para esta OT.' : 'Todavía no se registró ningún repuesto en esta OT.' }}</p>
    <div v-else class="table-wrapper">
      <table>
        <thead><tr><th>Pieza</th><th class="num">Cant.</th><th>Estado</th><th class="num">Importe</th><th>Quién</th><th></th></tr></thead>
        <tbody>
          <tr v-for="c in cargos" :key="c.id" :class="{ 'rep__baja': ['anulado', 'rechazado'].includes(c.estado) }">
            <td>
              <strong v-if="c.np_referencia" class="np">{{ c.np_referencia }}</strong> {{ c.descripcion_cargo }}
              <span v-if="c.es_garantia" class="etiqueta">Garantía</span>
              <span v-if="sinCodigo(c)" class="etiqueta etiqueta--aviso" title="Repuestos todavía tiene que ponerle el código">Sin código</span>
              <span v-if="c.tipo_cargo !== 'Catalogo'" class="etiqueta">{{ c.tipo_cargo === 'Compra_Directa' ? 'Cargo directo · compra' : 'Cargo directo · terceros' }}</span>
              <span v-if="c.nro_factura_tercero" class="sub"> · comp. {{ c.nro_factura_tercero }}</span>
              <div v-if="c.actividad_descripcion" class="sub">Tarea: {{ c.actividad_descripcion }}</div>
              <div v-if="c.nota" class="sub">«{{ c.nota }}»</div>
              <div v-if="c.motivo_cierre" class="sub">{{ c.estado === 'anulado' ? 'Anulado' : c.estado === 'rechazado' ? 'Rechazado' : 'Cierre' }}: {{ c.motivo_cierre }}</div>
            </td>
            <td class="num">{{ c.cantidad_entregada }}<template v-if="c.cantidad_entregada !== c.cantidad"> / {{ c.cantidad }}</template></td>
            <td><span class="status-tag" :class="estadoCargo(c.estado).clase" :title="estadoCargo(c.estado).ayuda">{{ estadoCargo(c.estado).texto }}</span></td>
            <td class="num">{{ ['parcial', 'entregado'].includes(c.estado) ? moneda(c.venta_total) : (c.estado === 'solicitado' ? '≈ ' + moneda(estimadoPendiente(c)) : '—') }}</td>
            <td class="sub">Pidió {{ c.solicitado_por }}<template v-if="c.confirmado_por"><br />Entregó {{ c.confirmado_por }}</template></td>
            <td class="rep__botones">
              <template v-if="puedeConfirmar && ['solicitado', 'parcial'].includes(c.estado)">
                <button v-if="sinCodigo(c)" class="btn btn-primary btn-sm" @click="abrirAccion('codigo', c)">Poner código</button>
                <button v-else class="btn btn-success btn-sm" @click="abrirAccion('confirmar', c)">Entregar</button>
                <button class="btn btn-secondary btn-sm" @click="abrirAccion('rechazar', c)">Rechazar</button>
              </template>
              <button v-if="puedeAnular(c, { esSolicitante: c.solicitado_por_id === usuarioId, puedeConfirmar })" class="btn btn-ghost btn-sm" @click="abrirAccion('anular', c)">Anular</button>
            </td>
          </tr>
        </tbody>
        <tfoot v-if="totales.venta || totales.venta_garantia">
          <tr><td colspan="3">Total entregado</td><td class="num"><strong>{{ moneda(totales.venta) }}</strong><template v-if="totales.venta_garantia"><br /><span class="sub">+ {{ moneda(totales.venta_garantia) }} garantía</span></template></td><td colspan="2"></td></tr>
        </tfoot>
      </table>
    </div>

    <ModalAccionRepuesto v-if="accion" :tipo="accion.tipo" :cargo="accion.cargo" @close="accion = null" @hecho="accionHecha" />
  </section>
</template>

<script setup>
import { parseNumero } from '../../utils/numeros.js'
import { ref, computed, onMounted, watch } from 'vue'
import BuscadorRepuestos from '../common/BuscadorRepuestos.vue'
import ModalAccionRepuesto from './ModalAccionRepuesto.vue'
import { useApi } from '../../composables/useApi'
import { useAuthStore } from '../../stores/useAuthStore'
import { useToast, errMsg } from '../../composables/useToast'
import { moneda } from '../../utils/formato'
import { useModulos } from '../../composables/useModulos'
import { estadoCargo, estimadoPendiente, puedeAnular, sinCodigo } from '../../utils/repuestos'

// Pedidos de repuestos de una OT. El asesor / jefe de taller PIDE; repuestos ENTREGA (descuenta el stock) o rechaza.
const props = defineProps({
  ot: { type: String, required: true },
  esGarantia: { type: Boolean, default: false },
  finalizada: { type: Boolean, default: false },
  actividades: { type: Array, default: () => [] }
})
const emit = defineEmits(['cambio'])
const { fetchJSON } = useApi()
const authStore = useAuthStore()
const toast = useToast()

const permisos = computed(() => authStore.usuario?.permisos || [])
const usuarioId = computed(() => authStore.usuario?.id)
const { repuestosActivo, conConfirmacion, controlStock } = useModulos()
const visible = computed(() => repuestosActivo.value && ['repuesto_ver', 'repuesto_solicitar', 'repuesto_confirmar', 'repuesto_gestionar'].some(p => permisos.value.includes(p)))
const puedeSolicitar = computed(() => permisos.value.includes('repuesto_solicitar'))
const puedeConfirmar = computed(() => permisos.value.includes('repuesto_confirmar'))

const cargos = ref([]); const totales = ref({ venta: 0, venta_garantia: 0 }); const cargando = ref(false)
const cargar = async () => {
  if (!visible.value) return
  cargando.value = true
  try { const r = await fetchJSON(`/repuestos/ot/${encodeURIComponent(props.ot)}`); cargos.value = r.cargos; totales.value = r.totales }
  catch (e) { toast.error(errMsg(e)) }
  finally { cargando.value = false }
}
onMounted(cargar)
watch(() => props.ot, cargar)

// ── Pedido ──
const formAbierto = ref(false); const modo = ref('Catalogo'); const elegida = ref(null); const error = ref(''); const enviando = ref(false)
const f = ref({})
const num = (v) => (String(v ?? '').trim() === '' ? 0 : parseNumero(v))
const margenCargo = computed(() => (f.value.costo !== '' && f.value.venta !== '' && Number.isFinite(num(f.value.costo)) && Number.isFinite(num(f.value.venta))) ? num(f.value.venta) - num(f.value.costo) : null)
const abrirForm = () => {
  f.value = { cantidad: '1', nota: '', actividad_id: '', es_garantia: props.esGarantia, descripcion_cargo: '', costo: '', venta: '', factura: '' }
  modo.value = 'Catalogo'; elegida.value = null; error.value = ''; formAbierto.value = true
}
const cerrarForm = () => { formAbierto.value = false }
const pedir = async () => {
  error.value = ''
  const cantidad = num(f.value.cantidad)
  if (!(cantidad > 0)) { error.value = 'La cantidad tiene que ser mayor a 0.'; return }
  const body = { tipo_cargo: modo.value === 'Criollo' ? 'Catalogo' : modo.value, ...(modo.value === 'Criollo' ? { sin_codigo: true, descripcion_cargo: f.value.descripcion_cargo } : {}), cantidad, nota: f.value.nota, es_garantia: !!f.value.es_garantia, actividad_id: f.value.actividad_id || undefined }
  if (modo.value === 'Catalogo') {
    if (!elegida.value) { error.value = 'Buscá y elegí la pieza.'; return }
    body.catalogo_id = elegida.value.id
  } else if (modo.value === 'Criollo') {
    if (!f.value.descripcion_cargo.trim()) { error.value = 'Escribí qué repuesto necesitás.'; return }
  } else {
    if (!f.value.descripcion_cargo.trim()) { error.value = 'Falta la descripción.'; return }
    if (!f.value.factura.trim()) { error.value = 'Cargá el N.º del comprobante (factura o remito del proveedor).'; return }
    if (!Number.isFinite(num(f.value.costo)) || f.value.costo === '' || !Number.isFinite(num(f.value.venta)) || f.value.venta === '') { error.value = 'Indicá el precio de compra y el precio de venta (sin IVA).'; return }
    Object.assign(body, { descripcion_cargo: f.value.descripcion_cargo, costo_interno_total: num(f.value.costo), venta_total: num(f.value.venta), nro_factura_tercero: f.value.factura })
  }
  enviando.value = true
  try {
    await fetchJSON(`/repuestos/ot/${encodeURIComponent(props.ot)}/solicitar`, { method: 'POST', body: JSON.stringify(body) })
    toast.success(conConfirmacion.value ? 'Pedido enviado a repuestos.' : 'Repuesto registrado en la OT.')
    formAbierto.value = false; await cargar(); emit('cambio')
  } catch (e) { error.value = errMsg(e) }
  finally { enviando.value = false }
}

// ── Acciones de repuestos (entregar / rechazar / anular) ──
const accion = ref(null)
const abrirAccion = (tipo, cargo) => { accion.value = { tipo, cargo } }
const accionHecha = async () => { accion.value = null; await cargar(); emit('cambio') }
defineExpose({ recargar: cargar })
</script>

<style scoped>
.rep { margin-top: 18px; }
.rep__cab { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.rep__cab h3 { margin: 0; }
.rep__form { display: grid; gap: 10px; margin: 10px 0; }
.rep__modo { display: flex; gap: 16px; flex-wrap: wrap; font-size: .9rem; }
.rep__pieza { display: flex; justify-content: space-between; gap: 10px; align-items: center; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; }
.rep__fila { display: flex; gap: 10px; flex-wrap: wrap; align-items: end; }
.rep__fila > .form-control { flex: 1 1 140px; }
.rep__campo { display: grid; gap: 4px; font-size: .82rem; color: var(--muted); }
.rep__campo--ancho { flex: 1 1 220px; }
.rep__check { display: flex; gap: 6px; align-items: center; font-size: .9rem; padding-bottom: 8px; }
.rep__acc { display: flex; justify-content: flex-end; gap: 8px; }
.rep__error { margin: 0; color: var(--danger-solid); font-size: .88rem; }
.rep__aviso { margin: 8px 0; font-size: .86rem; color: var(--status-warn-text); }
.rep__botones { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
.rep__baja td { opacity: .6; }
.sub { font-size: .8rem; color: var(--muted); }
.np { font-variant-numeric: tabular-nums; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.etiqueta { margin-left: 6px; padding: 1px 8px; border-radius: 999px; font-size: .72rem; font-weight: 650; background: var(--chip-bg); color: var(--text-soft); }
.etiqueta--aviso { white-space: nowrap; background: var(--status-warn-bg); color: var(--status-warn-text); }
.vacio { color: var(--muted); font-size: .9rem; }
</style>
