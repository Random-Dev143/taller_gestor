<template>
  <div class="modal-overlay" @click.self="cerrar">
    <div class="modal-content modal-large ce">
      <button class="close-btn" @click="cerrar">&times;</button>
      <h2>{{ titulo }}</h2>
      <p v-if="cargando" class="sub">Cargando…</p>
      <template v-else>
        <div class="ce__cab">
          <label class="ce__cli">Cliente *
            <ClienteBuscador v-model="form.cliente_nombre" :disabled="!editable || !!form.id" @elegir="alElegirCliente" />
          </label>
          <label>Tipo
            <select v-model="form.tipo" class="form-control" :disabled="!editable || !!form.id" @change="alCambiarTipo">
              <option v-for="t in TIPOS_LISTA" :key="t.id" :value="t.id">{{ t.nombre }}</option>
            </select>
          </label>
          <label v-if="form.tipo !== 'X' && puntos.length > 1">Punto de venta
            <select v-model.number="form.pto_vta" class="form-control" :disabled="!editable"><option v-for="p in puntos" :key="p.nro" :value="p.nro">{{ String(p.nro).padStart(4, '0') }} {{ p.descripcion }}</option></select>
          </label>
          <label>Fecha <input v-model="form.fecha" type="date" class="form-control" :disabled="!editable" /></label>
          <label>Vence <input v-model="form.vencimiento" type="date" class="form-control" :disabled="!editable" /></label>
          <label>CUIT <input v-model="form.cuit" class="form-control" :disabled="!editable" /></label>
          <label v-if="form.tipo !== 'X'">Condición frente al IVA
            <select v-model="form.condicion_iva" class="form-control" :disabled="!editable"><option :value="null">Sin informar</option><option v-for="(t, k) in condiciones" :key="k" :value="Number(k)">{{ t }}</option></select>
          </label>
        </div>
        <p v-if="form.tipo === 'X'" class="ce__nota">Comprobante X: <strong>no es fiscal</strong> (no pasa por ARCA ni entra al Libro IVA). Suma a la cuenta corriente del cliente y después se puede facturar todo junto.</p>
        <p v-if="avisoCondicion" class="ce__aviso">{{ avisoCondicion }}</p>

        <label v-if="esNota && editable && !form.id" class="ce__asoc">Comprobante que corrige *
          <select v-model="form.comprobante_asoc_id" class="form-control"><option :value="null">Elegí…</option><option v-for="a in asociables" :key="a.id" :value="a.id">{{ a.nombre_tipo }} {{ a.numero_mostrar }} · {{ fechaCorta(a.fecha) }} · {{ plata(a.total) }}</option></select>
        </label>
        <p v-else-if="form.comprobante_asoc_id && form.id" class="sub">Corrige el comprobante #{{ form.comprobante_asoc_id }}.</p>

        <div v-if="editable" class="ce__agregar">
          <BuscadorRepuestos class="ce__bus" placeholder="Agregar un repuesto del catálogo…" @elegir="agregarPieza" />
          <button type="button" class="btn btn-outline btn-sm" @click="agregarLinea">+ Línea libre</button>
        </div>

        <div class="table-wrapper ce__tabla">
          <table>
            <thead><tr><th>Descripción</th><th class="num">Cant.</th><th class="num">Precio s/IVA</th><th class="num">IVA %</th><th class="num">Subtotal s/IVA</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(it, i) in form.items" :key="i">
                <td><input v-model="it.descripcion" class="form-control" :disabled="!editable" placeholder="Descripción" /></td>
                <td class="num"><input v-model="it.cantidad" class="form-control ce__n" inputmode="decimal" :disabled="!editable" /></td>
                <td class="num"><input v-model="it.precio_unitario" class="form-control ce__n" inputmode="decimal" :disabled="!editable" /></td>
                <td class="num"><select v-model.number="it.alicuota" class="form-control ce__ali" :disabled="!editable"><option v-for="a in alicuotas" :key="a" :value="a">{{ a }}</option></select></td>
                <td class="num">{{ plata((Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0)) }}</td>
                <td><button v-if="editable" class="btn btn-ghost btn-sm" @click="form.items.splice(i, 1)">✕</button></td>
              </tr>
              <tr v-if="!form.items.length"><td colspan="6" class="empty-state">Agregá al menos un ítem.</td></tr>
            </tbody>
            <tfoot v-if="form.items.length">
              <tr><td colspan="4" class="num">Neto</td><td class="num">{{ plata(tot.neto) }}</td><td></td></tr>
              <tr><td colspan="4" class="num">IVA</td><td class="num">{{ plata(tot.iva) }}</td><td></td></tr>
              <tr><td colspan="4" class="num"><strong>Total</strong></td><td class="num"><strong>{{ plata(tot.total) }}</strong></td><td></td></tr>
            </tfoot>
          </table>
        </div>

        <label class="ce__obs">Observaciones <input v-model="form.observaciones" class="form-control" :disabled="!editable" /></label>
        <p v-if="form.id && form.estado !== 'borrador'" class="sub">
          {{ ESTADO_TXT[form.estado] }}<template v-if="form.numero_mostrar"> · N.º {{ form.numero_mostrar }}</template><template v-if="form.cae"> · CAE {{ form.cae }}</template>
          <template v-if="form.estado === 'emitido' && form.tipo !== 'X' && !form.cae"> · cargado a mano (sin CAE)</template>
          <template v-if="form.estado === 'emitido'"> · saldo <strong>{{ plata(form.saldo) }}</strong></template>
          <template v-if="form.anulado_motivo"> · {{ form.anulado_motivo }}</template>
        </p>
        <p v-if="error" class="ce__error">{{ error }}</p>

        <div class="ce__acc">
          <template v-if="editable">
            <button class="btn btn-outline" :disabled="enviando" @click="guardar(false)">Guardar borrador</button>
            <button v-if="form.tipo === 'X'" class="btn btn-success" :disabled="enviando" @click="guardar(true)">Emitir comprobante X</button>
            <template v-else>
              <input v-model="numeroExterno" class="form-control ce__num" placeholder="N.º de la factura ya emitida" />
              <button class="btn btn-success" :disabled="enviando || !numeroExterno.trim()" @click="guardar(true)">Registrar como emitida</button>
            </template>
          </template>
          <button v-if="form.id && form.estado !== 'anulado' && form.estado !== 'facturado'" class="btn btn-ghost" @click="anulando = true">Anular</button>
        </div>
        <div v-if="anulando" class="ce__anular">
          <input v-model="motivo" class="form-control" placeholder="Motivo (obligatorio)" />
          <button class="btn btn-danger btn-sm" :disabled="enviando" @click="anular">Confirmar anulación</button>
          <button class="btn btn-ghost btn-sm" @click="anulando = false">Cancelar</button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { parseNumero } from '../../utils/numeros'
import { plata, fechaCorta, hoyIso, ESTADO_TXT, totalesItems } from '../../utils/finanzasFmt'
import ClienteBuscador from './ClienteBuscador.vue'
import BuscadorRepuestos from '../common/BuscadorRepuestos.vue'

const props = defineProps({ id: { type: Number, default: null }, inicial: { type: Object, default: null } })
const emit = defineEmits(['close', 'hecho'])
const { fetchJSON } = useApi()
const toast = useToast()

const cargando = ref(true); const enviando = ref(false); const error = ref(''); const anulando = ref(false); const motivo = ref(''); const numeroExterno = ref('')
const cfg = ref(null); const asociables = ref([])
const form = reactive({ id: null, cliente_id: null, cliente_nombre: '', tipo: 'X', pto_vta: 1, fecha: hoyIso(), vencimiento: '', cuit: '', condicion_iva: null, comprobante_asoc_id: null, observaciones: '', estado: 'borrador', items: [], saldo: 0 })

const TIPOS_LISTA = computed(() => Object.entries(cfg.value?.tipos || {}).map(([id, t]) => ({ id, nombre: t.nombre })))
const condiciones = computed(() => cfg.value?.condiciones_iva || {})
const puntos = computed(() => (cfg.value?.config.puntos_venta || []).filter((p) => p.activo))
const alicuotas = computed(() => cfg.value?.config.alicuotas || [21])
const esNota = computed(() => ['NCA', 'NCB', 'NDA', 'NDB'].includes(form.tipo))
const editable = computed(() => form.estado === 'borrador')
const tot = computed(() => totalesItems(form.items.map((i) => ({ cantidad: parseNumero(i.cantidad), precio_unitario: parseNumero(i.precio_unitario), alicuota: i.alicuota }))))
const titulo = computed(() => (form.id ? `${cfg.value?.tipos[form.tipo]?.nombre || 'Comprobante'} ${form.numero_mostrar || '(borrador)'}` : 'Nuevo comprobante'))
const clase = (t) => cfg.value?.tipos[t]?.clase
const avisoCondicion = computed(() => {
  if (!editable.value || form.tipo === 'X' || form.condicion_iva === null || form.condicion_iva === '') return ''
  const aTipo = [1, 6, 13, 16].includes(Number(form.condicion_iva))
  if (clase(form.tipo) === 'A' && !aTipo) return 'Esa condición frente al IVA normalmente se factura con clase B. Revisalo con el contador.'
  if (clase(form.tipo) === 'B' && aTipo) return 'Un responsable inscripto o monotributista normalmente recibe clase A. Revisalo con el contador.'
  return ''
})

const itemNuevo = () => ({ descripcion: '', cantidad: '1', precio_unitario: '', alicuota: cfg.value?.config.iva_defecto ?? 21, catalogo_id: null })
const agregarLinea = () => form.items.push(itemNuevo())
// Los precios del catálogo se manejan sin IVA, igual que en presupuestos.
const agregarPieza = (p) => form.items.push({ ...itemNuevo(), descripcion: `${p.np} ${p.descripcion}`.trim(), precio_unitario: String(p.precio_venta_actual || ''), catalogo_id: p.id })

const alElegirCliente = (c) => {
  form.cliente_id = c.id; form.cuit = c.cuit || form.cuit; form.condicion_iva = c.condicion_iva ?? null
  if (form.tipo !== 'X' && !esNota.value) form.tipo = `F${[1, 6, 13, 16].includes(Number(c.condicion_iva)) || c.condicion_iva === null || c.condicion_iva === undefined ? 'A' : 'B'}`
  cargarAsociables()
}
const alCambiarTipo = () => { form.comprobante_asoc_id = null; cargarAsociables() }
const cargarAsociables = async () => {
  asociables.value = []
  if (!esNota.value || !form.cliente_id) return
  const t = clase(form.tipo) === 'A' ? 'FA' : 'FB'
  try { asociables.value = (await fetchJSON(`/finanzas/comprobantes?cliente_id=${form.cliente_id}&estado=emitido&tipo=${t}`)) } catch { asociables.value = [] }
}

const cuerpo = () => ({
  cliente_id: form.cliente_id, cliente_nombre: form.cliente_nombre, tipo: form.tipo, pto_vta: form.pto_vta, fecha: form.fecha, vencimiento: form.vencimiento || undefined, cuit: form.cuit,
  condicion_iva: form.condicion_iva, comprobante_asoc_id: form.comprobante_asoc_id || undefined, observaciones: form.observaciones,
  items: form.items.map((i) => ({ descripcion: i.descripcion, cantidad: parseNumero(i.cantidad), precio_unitario: parseNumero(i.precio_unitario), alicuota: i.alicuota, catalogo_id: i.catalogo_id || undefined }))
})
const llenar = (c) => {
  Object.assign(form, { id: c.id, cliente_id: c.cliente_id, cliente_nombre: c.cliente_nombre, tipo: c.tipo, pto_vta: c.pto_vta, fecha: c.fecha, vencimiento: c.vencimiento || '', cuit: c.cuit || '', condicion_iva: c.condicion_iva ?? null,
    comprobante_asoc_id: c.comprobante_asoc_id, observaciones: c.observaciones || '', estado: c.estado, saldo: c.saldo, numero_mostrar: c.numero_mostrar, cae: c.cae, anulado_motivo: c.anulado_motivo,
    items: c.items.map((i) => ({ descripcion: i.descripcion, cantidad: String(i.cantidad), precio_unitario: String(i.precio_unitario), alicuota: i.alicuota, catalogo_id: i.catalogo_id })) })
}

const guardar = async (emitir) => {
  error.value = ''; enviando.value = true
  try {
    let c
    if (form.id) c = await fetchJSON(`/finanzas/comprobantes/${form.id}`, { method: 'PUT', body: JSON.stringify(cuerpo()) })
    else if (emitir && form.tipo === 'X') c = await fetchJSON('/finanzas/comprobantes', { method: 'POST', body: JSON.stringify({ ...cuerpo(), emitir: true }) })
    else if (emitir) c = await fetchJSON('/finanzas/comprobantes', { method: 'POST', body: JSON.stringify({ ...cuerpo(), registrar_externo: true, numero_texto: numeroExterno.value }) })
    else c = await fetchJSON('/finanzas/comprobantes', { method: 'POST', body: JSON.stringify(cuerpo()) })
    if (emitir && c.estado === 'borrador') c = await fetchJSON(`/finanzas/comprobantes/${c.id}/emitir`, { method: 'POST', body: JSON.stringify({ numero_texto: numeroExterno.value }) })
    llenar(c); toast.success(emitir ? 'Comprobante emitido.' : 'Borrador guardado.'); emit('hecho')
    if (emitir) emit('close')
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
const anular = async () => {
  error.value = ''; enviando.value = true
  try { llenar(await fetchJSON(`/finanzas/comprobantes/${form.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo: motivo.value }) })); anulando.value = false; toast.success('Comprobante anulado.'); emit('hecho') }
  catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
const cerrar = () => emit('close')

onMounted(async () => {
  try {
    cfg.value = await fetchJSON('/finanzas/config')
    form.pto_vta = cfg.value.config.pto_vta_defecto
    if (props.id) llenar(await fetchJSON(`/finanzas/comprobantes/${props.id}`))
    else {
      if (props.inicial) Object.assign(form, props.inicial)
      if (!form.items.length) agregarLinea()
    }
  } catch (e) { error.value = errMsg(e) } finally { cargando.value = false }
})
watch(() => form.tipo, cargarAsociables)
</script>

<style scoped>
.ce__cab { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 8px; }
.ce__cab label, .ce__asoc, .ce__obs { display: grid; gap: 3px; font-size: .88rem; }
.ce__cli { grid-column: span 2; }
.ce__nota { margin: 4px 0 8px; padding: 8px 12px; border-radius: 8px; background: var(--chip-bg); font-size: .88rem; }
.ce__aviso { margin: 4px 0 8px; color: var(--status-warn-text); font-size: .85rem; }
.ce__agregar { display: flex; gap: 10px; align-items: center; margin: 8px 0; }
.ce__bus { flex: 1; }
.ce__tabla { margin-bottom: 8px; }
.ce__n { max-width: 100px; text-align: right; margin-left: auto; }
.ce__ali { max-width: 80px; margin-left: auto; }
.ce__acc { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 12px; }
.ce__num { max-width: 240px; }
.ce__anular { display: flex; gap: 8px; margin-top: 8px; }
.ce__error { color: var(--danger-solid); font-size: .88rem; margin: 6px 0; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
