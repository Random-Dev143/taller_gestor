<template>
  <div class="cmp">
    <div class="cmp__cab">
      <h1>Compras y cuentas a pagar</h1>
      <div class="cmp__acc">
        <button v-if="puede(['compras_gestionar'])" class="btn btn-primary" @click="editor = { id: null }">+ Cargar comprobante</button>
        <button v-if="puede(['compras_pagar', 'compras_gestionar'])" class="btn btn-success" @click="pagando = { prov: null }">Registrar pago</button>
      </div>
    </div>
    <div class="cmp__tabs" role="tablist"><button v-for="t in TABS" :key="t.id" role="tab" :class="{ on: tab === t.id }" @click="irTab(t.id)">{{ t.t }}</button></div>
    <p v-if="error" class="cmp__error">{{ error }}</p>

    <template v-if="tab === 'agenda'">
      <div v-if="res" class="cmp__kpis">
        <KpiCard label="Por pagar" :value="plata(res.por_pagar)" /><KpiCard label="Vencido" :value="plata(res.vencido)" tone="danger" /><KpiCard label="Vence en 7 días" :value="plata(res.vence_7d)" tone="warn" />
        <KpiCard label="Comprado en el mes" :value="plata(res.comprado_mes)" /><KpiCard label="Pagado en el mes" :value="plata(res.pagado_mes)" />
      </div>
      <section class="card">
        <div class="cmp__barra"><h3>Agenda de pagos</h3>
          <label>Hasta dentro de <select v-model.number="diasAgenda" class="form-control cmp__sel" @change="cargarAgenda"><option :value="7">7 días</option><option :value="15">15 días</option><option :value="30">30 días</option><option :value="60">60 días</option><option :value="365">1 año</option></select></label>
          <BotonExportar v-if="agenda.length" titulo="Agenda de pagos" :columnas="COLS_AGENDA" :filas="agenda" /></div>
        <p v-if="!agenda.length" class="empty-state">No hay pagos pendientes en ese plazo.</p>
        <div v-else class="table-wrapper"><table>
          <thead><tr><th>Vence</th><th>Proveedor</th><th>Comprobante</th><th class="num">Saldo</th><th class="num">Atraso</th></tr></thead>
          <tbody><tr v-for="c in agenda" :key="c.id" class="cmp__click" @click="editor = { id: c.id }"><td>{{ fechaCorta(c.vencimiento || c.fecha) }}</td><td>{{ c.proveedor_nombre }}</td><td>{{ c.nombre_tipo }} {{ c.numero_texto }}</td>
            <td class="num"><strong>{{ plata(c.saldo) }}</strong></td><td class="num" :class="{ cmp__mal: c.dias_atraso }">{{ c.dias_atraso ? c.dias_atraso + ' d' : '—' }}</td></tr></tbody></table></div>
      </section>
    </template>

    <section v-else-if="tab === 'comprobantes'" class="card">
      <div class="cmp__barra"><input v-model="fc.q" class="form-control cmp__q" placeholder="Proveedor, CUIT o número…" @input="demorar(cargarComprobantes)" />
        <label class="cmp__chk"><input v-model="fc.pendientes" type="checkbox" @change="cargarComprobantes" /> Solo con saldo</label>
        <BotonExportar v-if="comprobantes.length" titulo="Comprobantes de compra" :columnas="COLS_COMP" :filas="comprobantes" /></div>
      <p v-if="!comprobantes.length" class="empty-state">No hay comprobantes de compra.</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Número</th><th>Proveedor</th><th class="num">Neto</th><th class="num">IVA</th><th class="num">Total</th><th class="num">Saldo</th><th>Estado</th></tr></thead>
        <tbody><tr v-for="c in comprobantes" :key="c.id" class="cmp__click" @click="editor = { id: c.id }"><td>{{ fechaCorta(c.fecha) }}</td><td>{{ c.nombre_tipo }}</td><td>{{ c.numero_texto }}</td><td>{{ c.proveedor_nombre }}</td>
          <td class="num">{{ plata(c.neto) }}</td><td class="num">{{ plata(c.iva) }}</td><td class="num">{{ plata(c.total) }}</td><td class="num">{{ c.estado === 'emitido' ? plata(c.saldo) : '—' }}</td>
          <td><span class="status-tag" :class="c.estado === 'anulado' ? 'status-danger' : c.saldo > 0.004 ? 'status-wait' : 'status-done'">{{ c.estado === 'anulado' ? 'Anulado' : c.saldo > 0.004 ? 'Pendiente' : 'Pagado' }}</span></td></tr></tbody></table></div>
    </section>

    <section v-else-if="tab === 'pagos'" class="card">
      <div class="cmp__barra"><input v-model="fp.q" class="form-control cmp__q" placeholder="Proveedor o referencia…" @input="demorar(cargarPagos)" /></div>
      <p v-if="!pagos.length" class="empty-state">No hay pagos.</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>Fecha</th><th>Orden</th><th>Proveedor</th><th>Medio</th><th class="num">Importe</th><th class="num">Retenciones</th><th>Estado</th><th></th></tr></thead>
        <tbody><tr v-for="p in pagos" :key="p.id"><td>{{ fechaCorta(p.fecha) }}</td><td>{{ p.numero_mostrar }}</td><td>{{ p.proveedor_nombre }}</td><td>{{ MEDIOS[p.medio] }}{{ p.referencia ? ` · ${p.referencia}` : '' }}</td>
          <td class="num">{{ plata(p.importe) }}</td><td class="num">{{ p.retenciones ? plata(p.retenciones) : '—' }}</td>
          <td><span class="status-tag" :class="p.estado === 'anulado' ? 'status-danger' : 'status-done'">{{ p.estado === 'anulado' ? 'Anulado' : 'Registrado' }}</span></td>
          <td><button v-if="p.estado === 'registrado' && puede(['compras_pagar', 'compras_gestionar'])" class="btn btn-ghost btn-sm" @click="anularPago(p)">Anular</button></td></tr></tbody></table></div>
    </section>

    <section v-else-if="tab === 'proveedores'" class="card">
      <label class="cmp__bus">Proveedor <ProveedorSelect v-model="provId" /></label>
      <template v-if="cuenta">
        <div class="cmp__barra"><h3>{{ cuenta.proveedor.nombre }}</h3><button v-if="puede(['compras_pagar', 'compras_gestionar'])" class="btn btn-success btn-sm" @click="pagando = { prov: cuenta.proveedor.id }">Pagar</button>
          <BotonExportar v-if="cuenta.movimientos.length" :titulo="`Cuenta de ${cuenta.proveedor.nombre}`" :columnas="COLS_CTA" :filas="cuenta.movimientos" /></div>
        <div class="cmp__kpis"><KpiCard label="Le debemos" :value="plata(cuenta.saldo)" /><KpiCard v-for="b in cuenta.antiguedad" :key="b.id" :label="b.t" :value="plata(b.importe)" /><KpiCard v-if="cuenta.anticipo" label="Anticipo" :value="plata(cuenta.anticipo)" /></div>
        <div class="table-wrapper"><table>
          <thead><tr><th>Fecha</th><th>Detalle</th><th class="num">Pagos</th><th class="num">Compras</th><th class="num">Saldo</th></tr></thead>
          <tbody><tr v-for="m in cuenta.movimientos" :key="m.clase + m.id"><td>{{ fechaCorta(m.fecha) }}</td><td>{{ m.detalle }}</td><td class="num">{{ m.debe ? plata(m.debe) : '' }}</td><td class="num">{{ m.haber ? plata(m.haber) : '' }}</td><td class="num">{{ plata(m.saldo) }}</td></tr></tbody></table></div>
      </template>
      <template v-else>
        <h3>Proveedores con saldo</h3>
        <p v-if="!saldos.length" class="empty-state">No hay saldos con proveedores.</p>
        <div v-else class="table-wrapper"><table><thead><tr><th>Proveedor</th><th>CUIT</th><th class="num">Saldo</th></tr></thead>
          <tbody><tr v-for="p in saldos" :key="p.proveedor_id" class="cmp__click" @click="provId = p.proveedor_id"><td>{{ p.nombre }}</td><td>{{ p.cuit || '—' }}</td><td class="num">{{ plata(p.saldo) }}</td></tr></tbody></table></div>
      </template>
    </section>

    <CompraEditor v-if="editor" :id="editor.id" @close="editor = null" @hecho="refrescar" />
    <PagoModal v-if="pagando" :proveedor-fijo="pagando.prov" @close="pagando = null" @hecho="refrescar" />
  </div>
</template>

<script setup>
import { ref, reactive, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApi } from '../composables/useApi'
import { useToast, errMsg } from '../composables/useToast'
import { useAuthStore } from '../stores/useAuthStore'
import { plata, fechaCorta } from '../utils/finanzasFmt'
import KpiCard from '../components/common/KpiCard.vue'
import BotonExportar from '../components/common/BotonExportar.vue'
import ProveedorSelect from '../components/finanzas/ProveedorSelect.vue'
import CompraEditor from '../components/finanzas/CompraEditor.vue'
import PagoModal from '../components/finanzas/PagoModal.vue'

const { fetchJSON } = useApi(); const toast = useToast(); const auth = useAuthStore(); const route = useRoute(); const router = useRouter()
const puede = (l) => l.some((p) => (auth.usuario?.permisos || []).includes(p))
const TABS = [{ id: 'agenda', t: 'Agenda de pagos' }, { id: 'comprobantes', t: 'Comprobantes' }, { id: 'pagos', t: 'Pagos' }, { id: 'proveedores', t: 'Cuenta por proveedor' }]
const MEDIOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', cheque_propio: 'Cheque propio', cheque_tercero: 'Cheque de terceros', otro: 'Otro' }
const COLS_AGENDA = [{ t: 'Vence', v: (f) => f.vencimiento || f.fecha, tipo: 'fecha' }, { t: 'Proveedor', v: 'proveedor_nombre' }, { t: 'Comprobante', v: (f) => `${f.nombre_tipo} ${f.numero_texto}` }, { t: 'Saldo', v: 'saldo', tipo: 'moneda' }, { t: 'Días de atraso', v: 'dias_atraso', tipo: 'entero' }]
const COLS_COMP = [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Tipo', v: 'nombre_tipo' }, { t: 'Número', v: 'numero_texto' }, { t: 'Proveedor', v: 'proveedor_nombre' }, { t: 'CUIT', v: 'cuit' }, { t: 'Neto', v: 'neto', tipo: 'moneda' }, { t: 'IVA', v: 'iva', tipo: 'moneda' }, { t: 'Total', v: 'total', tipo: 'moneda' }, { t: 'Saldo', v: 'saldo', tipo: 'moneda' }]
const COLS_CTA = [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Detalle', v: 'detalle' }, { t: 'Pagos', v: 'debe', tipo: 'moneda' }, { t: 'Compras', v: 'haber', tipo: 'moneda' }, { t: 'Saldo', v: 'saldo', tipo: 'moneda' }]
const tab = ref(TABS.some((t) => t.id === route.query.tab) ? route.query.tab : 'agenda')
const error = ref(''); const res = ref(null); const agenda = ref([]); const diasAgenda = ref(30); const comprobantes = ref([]); const pagos = ref([]); const saldos = ref([]); const cuenta = ref(null); const provId = ref(null)
const fc = reactive({ q: '', pendientes: false }); const fp = reactive({ q: '' }); const editor = ref(null); const pagando = ref(null)
let timer = null
const demorar = (fn) => { clearTimeout(timer); timer = setTimeout(fn, 300) }
const falla = (e) => { error.value = errMsg(e) }
const cargarAgenda = async () => { try { agenda.value = await fetchJSON(`/compras/agenda?dias=${diasAgenda.value}`) } catch (e) { falla(e) } }
const cargarComprobantes = async () => { try { comprobantes.value = await fetchJSON(`/compras/comprobantes?q=${encodeURIComponent(fc.q)}${fc.pendientes ? '&pendientes=1' : ''}`) } catch (e) { falla(e) } }
const cargarPagos = async () => { try { pagos.value = await fetchJSON(`/compras/pagos?q=${encodeURIComponent(fp.q)}`) } catch (e) { falla(e) } }
const cargarProveedores = async () => { try { saldos.value = await fetchJSON('/compras/proveedores/saldos'); cuenta.value = provId.value ? await fetchJSON(`/compras/proveedores/${provId.value}/cuenta`) : null } catch (e) { falla(e) } }
const cargarTab = () => {
  error.value = ''
  if (tab.value === 'agenda') { fetchJSON('/compras/resumen').then((r) => { res.value = r }).catch(falla); cargarAgenda() } else if (tab.value === 'comprobantes') cargarComprobantes()
  else if (tab.value === 'pagos') cargarPagos(); else cargarProveedores()
}
const irTab = (id) => { tab.value = id; router.replace({ query: { tab: id } }); cargarTab() }
const refrescar = () => cargarTab()
const anularPago = async (p) => {
  const motivo = window.prompt(`Motivo para anular ${p.numero_mostrar}:`); if (!motivo) return
  try { await fetchJSON(`/compras/pagos/${p.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo }) }); toast.success('Pago anulado.'); refrescar() } catch (e) { falla(e) }
}
watch(provId, cargarProveedores)
onMounted(cargarTab)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.cmp__cab { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; } .cmp__acc { display: flex; gap: 8px; }
.cmp__tabs { display: flex; gap: 4px; margin: 12px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.cmp__tabs button { border: 0; background: transparent; padding: 8px 14px; cursor: pointer; color: var(--muted); border-bottom: 2px solid transparent; font-weight: 600; } .cmp__tabs button.on { color: var(--text); border-bottom-color: var(--primary-solid, currentColor); }
.cmp__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 14px; }
.cmp__barra { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; } .cmp__q { max-width: 300px; } .cmp__sel { display: inline-block; width: auto; }
.cmp__chk { display: flex; gap: 6px; align-items: center; font-size: .88rem; } .cmp__click { cursor: pointer; } .cmp__click:hover { background: var(--chip-bg); }
.cmp__mal { color: var(--danger-solid); font-weight: 700; } .cmp__error { color: var(--danger-solid); } .cmp__bus { display: grid; gap: 3px; max-width: 460px; margin-bottom: 12px; font-size: .88rem; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
