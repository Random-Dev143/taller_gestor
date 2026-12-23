<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content cm">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>Registrar cobranza</h2>
      <label>Cliente *<ClienteBuscador v-model="nombre" :disabled="!!clienteIdFijo" @elegir="elegirCliente" /></label>
      <template v-if="clienteId">
        <p v-if="cuenta" class="sub">Saldo: <strong>{{ plata(cuenta.saldo) }}</strong><template v-if="cuenta.saldo_a_favor"> · a favor {{ plata(cuenta.saldo_a_favor) }}</template></p>
        <div class="cm__fila">
          <label>Importe *<input v-model="importe" class="form-control" inputmode="decimal" /></label>
          <label>Medio<select v-model="medio" class="form-control"><option v-for="(t, k) in MEDIO_TXT" :key="k" :value="k">{{ t }}</option></select></label>
          <label>Fecha<input v-model="fecha" type="date" class="form-control" /></label>
        </div>
        <div v-if="medio === 'efectivo' || medio === 'transferencia' || medio === 'otro'" class="cm__fila cm__fila2">
          <label>{{ medio === 'transferencia' ? 'Se acredita en' : 'Entra a la caja' }}
            <select v-model="tesoreriaId" class="form-control"><option :value="null">Por defecto</option><option v-for="t in tesFiltradas" :key="t.id" :value="t.id">{{ t.nombre }}</option></select></label>
        </div>
        <div v-if="medio === 'cheque'" class="cm__fila">
          <label>N.º de cheque *<input v-model="cheque.numero" class="form-control" /></label><label>Banco<input v-model="cheque.banco" class="form-control" /></label><label>Fecha de cobro<input v-model="cheque.fecha_pago" type="date" class="form-control" /></label>
          <label class="cm__todo">Librador (si no es el cliente)<input v-model="cheque.librador" class="form-control" /></label>
        </div>
        <label>Referencia (N.º de transferencia, comprobante…)<input v-model="referencia" class="form-control" /></label>
        <div v-if="cuenta?.abiertos?.length" class="cm__imp">
          <label class="cm__auto"><input v-model="auto" type="checkbox" /> Imputar automáticamente a las más viejas</label>
          <table v-if="!auto"><thead><tr><th>Comprobante</th><th>Vence</th><th class="num">Saldo</th><th class="num">Aplicar</th></tr></thead>
            <tbody><tr v-for="c in cuenta.abiertos" :key="c.id"><td>{{ c.tipo }} {{ c.numero_texto || c.numero }}</td><td>{{ fechaCorta(c.vencimiento || c.fecha) }}</td><td class="num">{{ plata(c.saldo) }}</td>
              <td class="num"><input v-model="aplicar[c.id]" class="form-control cm__n" inputmode="decimal" /></td></tr></tbody></table>
        </div>
        <p v-else class="sub">No hay comprobantes abiertos: todo queda como saldo a favor.</p>
      </template>
      <p v-if="error" class="cm__error">{{ error }}</p>
      <div class="cm__acc"><button class="btn btn-ghost" @click="$emit('close')">Cancelar</button><button class="btn btn-success" :disabled="enviando || !clienteId || !importe" @click="guardar">Registrar cobranza</button></div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { parseNumero } from '../../utils/numeros'
import { plata, fechaCorta, hoyIso, MEDIO_TXT } from '../../utils/finanzasFmt'
import ClienteBuscador from './ClienteBuscador.vue'

const props = defineProps({ clienteIdFijo: { type: Number, default: null }, nombreInicial: { type: String, default: '' } })
const emit = defineEmits(['close', 'hecho'])
const { fetchJSON } = useApi(); const toast = useToast()
const tesorerias = ref([]); const tesoreriaId = ref(null); const cheque = reactive({ numero: '', banco: '', fecha_pago: hoyIso(), librador: '' })
const nombre = ref(props.nombreInicial); const clienteId = ref(props.clienteIdFijo); const cuenta = ref(null)
const importe = ref(''); const medio = ref('efectivo'); const fecha = ref(hoyIso()); const referencia = ref(''); const auto = ref(true); const aplicar = reactive({})
const error = ref(''); const enviando = ref(false)
const tesFiltradas = computed(() => tesorerias.value.filter((t) => (medio.value === 'transferencia' ? t.tipo === 'banco' : true)))
watch(medio, () => { tesoreriaId.value = null })

const cargarCuenta = async () => { try { cuenta.value = await fetchJSON(`/finanzas/clientes/${clienteId.value}/cuenta`) } catch (e) { error.value = errMsg(e) } }
const elegirCliente = (c) => { clienteId.value = c.id; cargarCuenta() }
const guardar = async () => {
  error.value = ''; enviando.value = true
  try {
    const cuerpo = { cliente_id: clienteId.value, importe: parseNumero(importe.value), medio: medio.value, fecha: fecha.value, referencia: referencia.value }
    if (tesoreriaId.value) cuerpo.tesoreria_id = tesoreriaId.value
    if (medio.value === 'cheque') cuerpo.cheque = { ...cheque }
    if (!auto.value) cuerpo.imputaciones = Object.entries(aplicar).map(([id, v]) => ({ comprobante_id: Number(id), importe: parseNumero(v) })).filter((i) => i.importe > 0)
    const c = await fetchJSON('/finanzas/cobranzas', { method: 'POST', body: JSON.stringify(cuerpo) })
    toast.success(`Cobranza ${c.numero_mostrar} registrada.`); emit('hecho', c); emit('close')
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
onMounted(async () => {
  if (clienteId.value) cargarCuenta()
  try { tesorerias.value = await fetchJSON('/tesoreria') } catch { /* sin permiso de tesorería: se usan la caja y el banco por defecto */ }
})
</script>

<style scoped>
.cm label { display: grid; gap: 3px; font-size: .88rem; margin-top: 8px; }
.cm__fila { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.cm__fila2 { grid-template-columns: 1fr; } .cm__todo { grid-column: 1 / -1; }
.cm__imp { margin-top: 10px; } .cm__auto { display: flex !important; align-items: center; gap: 8px; }
.cm__n { max-width: 110px; margin-left: auto; text-align: right; }
.cm__acc { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
.cm__error { color: var(--danger-solid); font-size: .88rem; }
.sub { font-size: .85rem; color: var(--muted); } .num { text-align: right; }
table { width: 100%; border-collapse: collapse; font-size: .85rem; } th, td { padding: 4px 6px; text-align: left; } th.num, td.num { text-align: right; }
</style>
