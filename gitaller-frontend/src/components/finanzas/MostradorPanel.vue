<template>
  <section class="card mo">
    <div class="mo__barra">
      <h3>Ventas de mostrador</h3>
      <input v-model="desde" type="date" class="form-control mo__f" aria-label="Desde" @change="cargar" />
      <input v-model="hasta" type="date" class="form-control mo__f" aria-label="Hasta" @change="cargar" />
      <button v-if="puedeVender" class="btn btn-primary" @click="nueva">+ Nueva venta</button>
    </div>
    <p v-if="error" class="mo__error">{{ error }}</p>
    <p v-if="!ventas.length" class="empty-state">No hay ventas en el período.</p>
    <div v-else class="table-wrapper"><table>
      <thead><tr><th>Fecha</th><th>Cliente</th><th>Pago</th><th class="num">Total</th><th class="num">Costo</th><th class="num">Margen</th><th>Estado</th><th></th></tr></thead>
      <tbody><tr v-for="v in ventas" :key="v.id">
        <td>{{ fechaCorta(v.fecha) }}</td><td>{{ v.cliente_nombre }}</td><td>{{ v.forma_pago === 'contado' ? 'Contado' : 'Cuenta corriente' }}</td>
        <td class="num">{{ plata(v.total) }}</td><td class="num">{{ plata(v.costo_total) }}</td><td class="num">{{ plata(v.margen) }}</td>
        <td><span class="status-tag" :class="v.estado === 'anulada' ? 'status-danger' : 'status-done'">{{ v.estado === 'anulada' ? 'Anulada' : 'Emitida' }}</span></td>
        <td class="mo__fin"><button v-if="v.estado === 'emitida' && puedeVender" class="btn btn-ghost btn-sm" @click="anular(v)">Anular</button></td></tr></tbody></table></div>

    <div v-if="form" class="modal-overlay" @click.self="form = null">
      <div class="modal-content mo__modal">
        <button class="close-btn" aria-label="Cerrar" @click="form = null">&times;</button>
        <h2>Venta de mostrador</h2>
        <label class="mo__campo">Cliente (vacío = consumidor final)
          <ClienteBuscador v-model="form.cliente_nombre" @elegir="(c) => { form.cliente_id = c.id; form.cliente_nombre = c.nombre; avisoDeuda(c.id) }" />
        </label>
        <p v-if="deuda?.bloqueado" class="mo__error">Cliente bloqueado por deuda{{ deuda.bloqueo_motivo ? ': ' + deuda.bloqueo_motivo : '' }}.</p>
        <p v-else-if="deuda?.aviso" class="mo__aviso">Aviso: {{ deuda.motivos.join(' · ') }}</p>
        <div class="mo__item mo__cab"><span>Cant.</span><span>Detalle</span><span>Precio unit. $</span><span class="num">Importe</span><span></span></div>
        <div v-for="(it, i) in form.items" :key="i" class="mo__item">
          <input v-model="it.cantidad" class="form-control" inputmode="decimal" :aria-label="`Cantidad del renglón ${i + 1}`" />
          <input v-model="it.descripcion" class="form-control" :aria-label="`Detalle del renglón ${i + 1}`" />
          <input v-model="it.precio_unitario" class="form-control" inputmode="decimal" :aria-label="`Precio del renglón ${i + 1}`" />
          <span class="num">{{ plata(importe(it)) }}</span>
          <button type="button" class="btn btn-ghost btn-sm" :aria-label="`Quitar renglón ${i + 1}`" :disabled="form.items.length === 1" @click="form.items.splice(i, 1)">✕</button>
        </div>
        <div class="mo__agregar">
          <PiezaBuscador class="mo__buscador" @elegir="agregarPieza" />
          <button type="button" class="btn btn-ghost btn-sm" @click="form.items.push(vacio())">+ Renglón libre</button>
        </div>
        <div class="mo__pago">
          <label>Forma de pago<select v-model="form.forma_pago" class="form-control"><option value="contado">Contado</option><option value="cta_cte">Cuenta corriente</option></select></label>
          <label v-if="form.forma_pago === 'contado'">Medio<select v-model="form.medio" class="form-control"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option></select></label>
          <label v-if="form.forma_pago === 'contado' && tesorerias.length">Caja o banco<select v-model="form.tesoreria_id" class="form-control"><option :value="null">Por defecto</option><option v-for="t in tesorerias" :key="t.id" :value="t.id">{{ t.nombre }}</option></select></label>
        </div>
        <p class="mo__total">Total <strong>{{ plata(total) }}</strong> <small class="sub">Comprobante X (no fiscal), sin IVA discriminado.</small></p>
        <p v-if="errorForm" class="mo__error">{{ errorForm }}</p>
        <button class="btn btn-primary w-100" :disabled="enviando || deuda?.bloqueado" @click="vender">Cobrar y emitir</button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useAuthStore } from '../../stores/useAuthStore'
import { parseNumero } from '../../utils/numeros'
import { plata, fechaCorta } from '../../utils/finanzasFmt'
import ClienteBuscador from './ClienteBuscador.vue'
import PiezaBuscador from './PiezaBuscador.vue'

const emit = defineEmits(['hecho'])
const { fetchJSON } = useApi(); const toast = useToast(); const auth = useAuthStore()
const puedeVender = computed(() => ['mostrador_vender', 'finanzas_gestionar'].some((p) => (auth.usuario?.permisos || []).includes(p)))
const ventas = ref([]); const error = ref(''); const desde = ref(''); const hasta = ref('')
const form = ref(null); const errorForm = ref(''); const enviando = ref(false); const deuda = ref(null); const tesorerias = ref([])
const vacio = () => ({ catalogo_id: null, cantidad: '1', descripcion: '', precio_unitario: '' })
const importe = (it) => (parseNumero(it.cantidad) || 0) * (parseNumero(it.precio_unitario) || 0)
const total = computed(() => (form.value?.items || []).reduce((s, it) => s + importe(it), 0))

const cargar = async () => {
  const p = new URLSearchParams(); if (desde.value) p.set('desde', desde.value); if (hasta.value) p.set('hasta', hasta.value)
  try { ventas.value = await fetchJSON(`/finanzas/mostrador?${p}`); error.value = '' } catch (e) { error.value = errMsg(e) }
}
const nueva = async () => {
  errorForm.value = ''; deuda.value = null
  form.value = { cliente_id: null, cliente_nombre: '', forma_pago: 'contado', medio: 'efectivo', tesoreria_id: null, items: [vacio()] }
  if (!tesorerias.value.length) { try { tesorerias.value = (await fetchJSON('/tesoreria')).filter((t) => t.activa !== 0 && t.activa !== false) } catch { tesorerias.value = [] } }
}
const avisoDeuda = async (id) => { try { deuda.value = await fetchJSON(`/finanzas/clientes/${id}/deuda`) } catch { deuda.value = null } }
const agregarPieza = (p) => {
  const hueco = form.value.items.findIndex((it) => !it.catalogo_id && !it.descripcion.trim() && !it.precio_unitario)
  const fila = { catalogo_id: p.id, cantidad: '1', descripcion: `${p.np} ${p.descripcion}`, precio_unitario: String(p.precio_venta_actual) }
  if (hueco >= 0) form.value.items.splice(hueco, 1, fila); else form.value.items.push(fila)
}
const vender = async () => {
  errorForm.value = ''; enviando.value = true
  try {
    const f = form.value
    const body = { cliente_id: f.cliente_id || undefined, cliente_nombre: f.cliente_id ? undefined : f.cliente_nombre, forma_pago: f.forma_pago, medio: f.medio, tesoreria_id: f.tesoreria_id || undefined,
      items: f.items.filter((it) => it.descripcion.trim() || it.catalogo_id).map((it) => ({ catalogo_id: it.catalogo_id || undefined, descripcion: it.descripcion, cantidad: parseNumero(it.cantidad), precio_unitario: parseNumero(it.precio_unitario) })) }
    await fetchJSON('/finanzas/mostrador', { method: 'POST', body: JSON.stringify(body) })
    toast.success('Venta registrada.'); form.value = null; await cargar(); emit('hecho')
  } catch (e) { errorForm.value = errMsg(e) } finally { enviando.value = false }
}
const anular = async (v) => {
  const motivo = window.prompt('Motivo para anular la venta (se devuelve el stock):')
  if (!motivo) return
  try { await fetchJSON(`/finanzas/mostrador/${v.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo }) }); toast.success('Venta anulada.'); cargar(); emit('hecho') } catch (e) { error.value = errMsg(e) }
}
onMounted(cargar)
</script>

<style scoped>
.mo__barra { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; } .mo__barra h3 { margin: 0 auto 0 0; }
.mo__f { max-width: 150px; } .mo__fin { text-align: right; white-space: nowrap; }
.mo__modal { max-width: 760px; } .mo__campo { display: grid; gap: 3px; font-size: .88rem; margin-bottom: 8px; }
.mo__item { display: grid; grid-template-columns: 70px 1fr 120px 110px 34px; gap: 6px; align-items: center; margin-bottom: 4px; }
.mo__cab { font-size: .75rem; color: var(--muted); }
.mo__agregar { display: flex; gap: 8px; align-items: center; margin: 8px 0; } .mo__buscador { flex: 1; }
.mo__pago { display: flex; gap: 10px; flex-wrap: wrap; margin: 8px 0; } .mo__pago label { display: grid; gap: 3px; font-size: .85rem; }
.mo__total { font-size: 1.1rem; margin: 8px 0; } .mo__error { color: var(--danger-solid); } .mo__aviso { color: var(--status-warn-text); }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .sub { color: var(--muted); }
@media (max-width: 720px) { .mo__item { grid-template-columns: 1fr 1fr; } .mo__cab { display: none; } }
</style>
