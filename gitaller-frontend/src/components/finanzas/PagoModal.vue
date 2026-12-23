<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content pm">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>Orden de pago a proveedor</h2>
      <label>Proveedor *<ProveedorSelect v-model="proveedorId" :disabled="!!proveedorFijo" /></label>
      <p v-if="cuenta" class="sub">Le debemos: <strong>{{ plata(cuenta.saldo) }}</strong><template v-if="cuenta.anticipo"> · anticipo {{ plata(cuenta.anticipo) }}</template></p>
      <div class="pm__fila">
        <label>Importe que cancela *<input v-model="importe" class="form-control" inputmode="decimal" /></label>
        <label>Retenciones<input v-model="retenciones" class="form-control" inputmode="decimal" placeholder="0" /></label>
        <label>Fecha<input v-model="fecha" type="date" class="form-control" /></label>
      </div>
      <div class="pm__fila">
        <label>Medio<select v-model="medio" class="form-control"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="cheque_propio">Cheque propio</option><option value="cheque_tercero">Cheque de terceros (endoso)</option><option value="otro">Otro</option></select></label>
        <label v-if="medio !== 'cheque_tercero'">{{ medio === 'transferencia' || medio === 'cheque_propio' ? 'Banco' : 'Caja' }}
          <select v-model="tesoreriaId" class="form-control"><option :value="null">Por defecto</option><option v-for="t in tesFiltradas" :key="t.id" :value="t.id">{{ t.nombre }} ({{ plata(t.saldo) }})</option></select></label>
        <label>Referencia<input v-model="referencia" class="form-control" /></label>
      </div>
      <div v-if="medio === 'cheque_propio'" class="pm__fila">
        <label>N.º de cheque *<input v-model="cheque.numero" class="form-control" /></label>
        <label>Fecha de pago<input v-model="cheque.fecha_pago" type="date" class="form-control" /></label>
      </div>
      <label v-if="medio === 'cheque_tercero'">Cheque en cartera (por {{ plata(desembolso) }})
        <select v-model="chequeId" class="form-control"><option :value="null">Elegí…</option><option v-for="c in carteras" :key="c.id" :value="c.id">{{ c.banco }} {{ c.numero }} · {{ plata(c.importe) }} · {{ c.librador }}</option></select></label>
      <div v-if="cuenta?.abiertos?.length" class="pm__imp">
        <label class="pm__auto"><input v-model="auto" type="checkbox" /> Imputar automáticamente a lo que vence primero</label>
        <table v-if="!auto"><thead><tr><th>Comprobante</th><th>Vence</th><th class="num">Saldo</th><th class="num">Aplicar</th></tr></thead>
          <tbody><tr v-for="c in cuenta.abiertos" :key="c.id"><td>{{ c.tipo }} {{ c.numero_texto }}</td><td>{{ fechaCorta(c.vencimiento || c.fecha) }}</td><td class="num">{{ plata(c.saldo) }}</td><td class="num"><input v-model="aplicar[c.id]" class="form-control pm__n" inputmode="decimal" /></td></tr></tbody></table>
      </div>
      <p v-if="error" class="pm__error">{{ error }}</p>
      <div class="pm__acc"><button class="btn btn-ghost" @click="$emit('close')">Cancelar</button><button class="btn btn-success" :disabled="enviando || !proveedorId || !importe" @click="guardar">Registrar pago</button></div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { parseNumero } from '../../utils/numeros'
import { plata, fechaCorta, hoyIso } from '../../utils/finanzasFmt'
import ProveedorSelect from './ProveedorSelect.vue'

const props = defineProps({ proveedorFijo: { type: Number, default: null } })
const emit = defineEmits(['close', 'hecho'])
const { fetchJSON } = useApi(); const toast = useToast()
const proveedorId = ref(props.proveedorFijo); const cuenta = ref(null); const tesorerias = ref([]); const carteras = ref([])
const importe = ref(''); const retenciones = ref(''); const fecha = ref(hoyIso()); const medio = ref('efectivo'); const tesoreriaId = ref(null); const referencia = ref(''); const chequeId = ref(null)
const cheque = reactive({ numero: '', fecha_pago: hoyIso() }); const auto = ref(true); const aplicar = reactive({}); const error = ref(''); const enviando = ref(false)
const num = (v) => { const x = parseNumero(v); return Number.isFinite(x) ? x : 0 }
const desembolso = computed(() => Math.round((num(importe.value) - num(retenciones.value)) * 100) / 100)
const tesFiltradas = computed(() => tesorerias.value.filter((t) => (medio.value === 'transferencia' || medio.value === 'cheque_propio' ? t.tipo === 'banco' : true)))
watch(medio, () => { tesoreriaId.value = null; chequeId.value = null })
watch(proveedorId, async (id) => { cuenta.value = null; if (!id) return; try { cuenta.value = await fetchJSON(`/compras/proveedores/${id}/cuenta`); if (!importe.value && cuenta.value.saldo > 0) importe.value = String(cuenta.value.saldo) } catch (e) { error.value = errMsg(e) } }, { immediate: true })
const guardar = async () => {
  error.value = ''; enviando.value = true
  try {
    const c = { proveedor_id: proveedorId.value, importe: num(importe.value), retenciones: num(retenciones.value), fecha: fecha.value, medio: medio.value, tesoreria_id: tesoreriaId.value || undefined, referencia: referencia.value }
    if (medio.value === 'cheque_propio') c.cheque = { numero: cheque.numero, fecha_pago: cheque.fecha_pago }
    if (medio.value === 'cheque_tercero') c.cheque_id = chequeId.value
    if (!auto.value) c.imputaciones = Object.entries(aplicar).map(([id, v]) => ({ compra_id: Number(id), importe: num(v) })).filter((i) => i.importe > 0)
    const p = await fetchJSON('/compras/pagos', { method: 'POST', body: JSON.stringify(c) })
    toast.success(`Orden de pago ${p.numero_mostrar} registrada.`); emit('hecho'); emit('close')
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
onMounted(async () => {
  try { tesorerias.value = await fetchJSON('/tesoreria'); carteras.value = await fetchJSON('/tesoreria/cheques?tipo=recibido&estado=cartera') } catch { /* sin permiso de tesorería: se usan las cuentas por defecto */ }
})
</script>

<style scoped>
.pm label { display: grid; gap: 3px; font-size: .88rem; margin-top: 8px; } .pm__fila { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.pm__imp { margin-top: 10px; } .pm__auto { display: flex !important; align-items: center; gap: 8px; } .pm__n { max-width: 110px; margin-left: auto; text-align: right; }
.pm__acc { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; } .pm__error { color: var(--danger-solid); font-size: .88rem; }
.sub { font-size: .85rem; color: var(--muted); } table { width: 100%; border-collapse: collapse; font-size: .85rem; } th, td { padding: 4px 6px; text-align: left; } .num { text-align: right !important; }
</style>
