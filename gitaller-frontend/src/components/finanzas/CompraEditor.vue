<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content modal-large cp">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>{{ id ? `${tipos[form.tipo] || 'Comprobante'} ${form.numero_texto}` : 'Cargar comprobante de compra' }}</h2>
      <p v-if="cargando" class="sub">Cargando…</p>
      <template v-else>
        <div class="cp__cab">
          <label class="cp__prov">Proveedor *<ProveedorSelect v-model="form.proveedor_id" :disabled="!!id" /></label>
          <label>Tipo<select v-model="form.tipo" class="form-control" :disabled="!!id"><option v-for="(t, k) in tipos" :key="k" :value="k">{{ t }}</option></select></label>
          <label>Número *<input v-model="form.numero_texto" class="form-control" placeholder="0001-00001234" :disabled="!!id" /></label>
          <label>Fecha<input v-model="form.fecha" type="date" class="form-control" :disabled="!!id" /></label>
          <label>Mes del Libro IVA<input v-model="form.fecha_imputacion" type="date" class="form-control" :disabled="!!id" /></label>
          <label>Vence<input v-model="form.vencimiento" type="date" class="form-control" :disabled="!!id" /></label>
        </div>
        <template v-if="!id">
          <div v-if="conIva" class="cp__ali">
            <h4>Neto gravado e IVA</h4>
            <div v-for="(a, i) in form.alicuotas" :key="i" class="cp__fila">
              <select v-model.number="a.alicuota" class="form-control"><option v-for="x in ALICUOTAS" :key="x" :value="x">{{ x }} %</option></select>
              <input v-model="a.neto" class="form-control" inputmode="decimal" placeholder="Neto" />
              <span class="cp__iva">IVA {{ plata(ivaDe(a)) }}</span>
              <button v-if="form.alicuotas.length > 1" class="btn btn-ghost btn-sm" @click="form.alicuotas.splice(i, 1)">✕</button>
            </div>
            <button class="btn btn-outline btn-sm" @click="form.alicuotas.push({ alicuota: 21, neto: '' })">+ Otra alícuota</button>
          </div>
          <div v-else class="cp__ali"><label>{{ form.tipo === 'R' ? 'Importe total' : 'Importe (sin IVA discriminado)' }}<input v-model="form.neto" class="form-control" inputmode="decimal" /></label></div>
          <div class="cp__cab">
            <label>No gravado / exento<input v-model="form.no_gravado" class="form-control" inputmode="decimal" /></label>
            <label>Percepción de IVA<input v-model="form.perc_iva" class="form-control" inputmode="decimal" /></label>
            <label>Percepción de IIBB<input v-model="form.perc_iibb" class="form-control" inputmode="decimal" /></label>
            <label>Otros tributos<input v-model="form.otros_tributos" class="form-control" inputmode="decimal" /></label>
            <label class="cp__prov">Cuenta de gasto o compra
              <select v-model="form.cuenta_id" class="form-control"><option :value="null">Compras de repuestos (por defecto)</option><option v-for="c in cuentas" :key="c.id" :value="c.id">{{ c.codigo }} {{ c.nombre }}</option></select></label>
            <label v-if="esNota">Comprobante que corrige
              <select v-model="form.comprobante_asoc_id" class="form-control"><option :value="null">— ninguno —</option><option v-for="a in asociables" :key="a.id" :value="a.id">{{ a.numero_texto }} · {{ plata(a.saldo) }}</option></select></label>
          </div>
          <p class="cp__total">Total: <strong>{{ plata(total) }}</strong></p>
        </template>
        <template v-else>
          <table class="cp__tabla"><thead><tr><th>Alícuota</th><th class="num">Neto</th><th class="num">IVA</th></tr></thead>
            <tbody><tr v-for="a in det.alicuotas" :key="a.alicuota"><td>{{ a.alicuota }} %</td><td class="num">{{ plata(a.neto) }}</td><td class="num">{{ plata(a.iva) }}</td></tr></tbody></table>
          <p class="sub">Neto {{ plata(det.neto) }} · IVA {{ plata(det.iva) }} · No gravado {{ plata(det.no_gravado) }} · Percepciones {{ plata(det.perc_iva + det.perc_iibb) }} · Otros {{ plata(det.otros_tributos) }}</p>
          <p>Total <strong>{{ plata(det.total) }}</strong> · Saldo <strong>{{ plata(det.saldo) }}</strong> <span v-if="det.estado === 'anulado'" class="status-tag status-danger">Anulado</span></p>
        </template>
        <label class="cp__obs">Observaciones<input v-model="form.observaciones" class="form-control" :disabled="!!id" /></label>
        <p v-if="error" class="cp__error">{{ error }}</p>
        <div class="cp__acc">
          <button v-if="!id" class="btn btn-success" :disabled="enviando" @click="guardar">Cargar comprobante</button>
          <template v-else-if="det.estado === 'emitido'"><input v-model="motivo" class="form-control cp__mot" placeholder="Motivo para anular" /><button class="btn btn-danger" :disabled="enviando || !motivo" @click="anular">Anular</button></template>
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
import { plata, hoyIso } from '../../utils/finanzasFmt'
import ProveedorSelect from './ProveedorSelect.vue'

const props = defineProps({ id: { type: Number, default: null } })
const emit = defineEmits(['close', 'hecho'])
const { fetchJSON } = useApi(); const toast = useToast()
const ALICUOTAS = [0, 2.5, 5, 10.5, 21, 27]
const tipos = ref({}); const cuentas = ref([]); const asociables = ref([]); const det = ref({}); const cargando = ref(true); const enviando = ref(false); const error = ref(''); const motivo = ref('')
const form = reactive({ tipo: 'FA', proveedor_id: null, numero_texto: '', fecha: hoyIso(), fecha_imputacion: hoyIso(), vencimiento: hoyIso(), alicuotas: [{ alicuota: 21, neto: '' }], neto: '', no_gravado: '', perc_iva: '', perc_iibb: '', otros_tributos: '', cuenta_id: null, comprobante_asoc_id: null, observaciones: '' })
const conIva = computed(() => !['FC', 'NCC', 'NDC', 'R'].includes(form.tipo))
const esNota = computed(() => form.tipo.startsWith('NC'))
const n = (v) => { const x = parseNumero(v); return Number.isFinite(x) ? x : 0 }
const ivaDe = (a) => Math.round(n(a.neto) * a.alicuota) / 100
const total = computed(() => {
  const neto = conIva.value ? form.alicuotas.reduce((s, a) => s + n(a.neto), 0) : (form.tipo === 'R' ? 0 : n(form.neto))
  const iva = conIva.value ? form.alicuotas.reduce((s, a) => s + ivaDe(a), 0) : 0
  return Math.round((neto + iva + n(form.no_gravado) + (form.tipo === 'R' ? n(form.neto) : 0) + n(form.perc_iva) + n(form.perc_iibb) + n(form.otros_tributos)) * 100) / 100
})
watch(() => form.fecha, (f) => { if (!props.id) { form.fecha_imputacion = f; form.vencimiento = f } })
watch(() => [form.proveedor_id, form.tipo], async () => {
  asociables.value = []
  if (props.id || !esNota.value || !form.proveedor_id) return
  try { asociables.value = await fetchJSON(`/compras/comprobantes?proveedor_id=${form.proveedor_id}&pendientes=1`) } catch { asociables.value = [] }
})

const guardar = async () => {
  error.value = ''; enviando.value = true
  try {
    const cuerpo = { tipo: form.tipo, proveedor_id: form.proveedor_id, numero_texto: form.numero_texto, fecha: form.fecha, fecha_imputacion: form.fecha_imputacion, vencimiento: form.vencimiento, no_gravado: n(form.no_gravado), perc_iva: n(form.perc_iva), perc_iibb: n(form.perc_iibb),
      otros_tributos: n(form.otros_tributos), cuenta_id: form.cuenta_id || undefined, comprobante_asoc_id: form.comprobante_asoc_id || undefined, observaciones: form.observaciones }
    if (conIva.value) cuerpo.alicuotas = form.alicuotas.filter((a) => n(a.neto) > 0).map((a) => ({ alicuota: a.alicuota, neto: n(a.neto) })); else cuerpo.neto = n(form.neto)
    await fetchJSON('/compras/comprobantes', { method: 'POST', body: JSON.stringify(cuerpo) })
    toast.success('Comprobante cargado.'); emit('hecho'); emit('close')
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
const anular = async () => {
  error.value = ''; enviando.value = true
  try { det.value = await fetchJSON(`/compras/comprobantes/${props.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo: motivo.value }) }); toast.success('Comprobante anulado.'); emit('hecho') }
  catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
onMounted(async () => {
  try {
    tipos.value = (await fetchJSON('/compras/config')).tipos
    cuentas.value = (await fetchJSON('/contabilidad/plan')).filter((c) => c.imputable && c.activa && c.tipo === 'egreso')
    if (props.id) { det.value = await fetchJSON(`/compras/comprobantes/${props.id}`); Object.assign(form, { tipo: det.value.tipo, proveedor_id: det.value.proveedor_id, numero_texto: det.value.numero_texto, fecha: det.value.fecha, fecha_imputacion: det.value.fecha_imputacion, vencimiento: det.value.vencimiento || '', observaciones: det.value.observaciones || '' }) }
  } catch (e) { error.value = errMsg(e) } finally { cargando.value = false }
})
</script>

<style scoped>
.cp__cab { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 8px; }
.cp label, .cp__ali label { display: grid; gap: 3px; font-size: .88rem; } .cp__prov { grid-column: span 2; }
.cp__ali h4 { margin: 8px 0 4px; } .cp__fila { display: grid; grid-template-columns: 120px 1fr 160px auto; gap: 8px; align-items: center; margin-bottom: 6px; }
.cp__iva { font-size: .85rem; color: var(--muted); } .cp__total { font-size: 1.1rem; margin: 10px 0; text-align: right; }
.cp__acc { display: flex; gap: 10px; align-items: center; margin-top: 10px; } .cp__mot { max-width: 320px; }
.cp__error { color: var(--danger-solid); font-size: .88rem; } .sub { font-size: .85rem; color: var(--muted); }
.cp__tabla { width: 100%; max-width: 420px; border-collapse: collapse; margin: 8px 0; } .cp__tabla th, .cp__tabla td { padding: 4px 6px; text-align: left; } .num { text-align: right !important; }
</style>
