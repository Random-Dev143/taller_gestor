<template>
  <div class="fin">
    <div class="fin__cab">
      <h1>Facturación y cuentas corrientes</h1>
      <div class="fin__acc">
        <button v-if="puede(['finanzas_gestionar'])" class="btn btn-primary" @click="abrirComprobante(null)">+ Comprobante</button>
        <button v-if="puede(['finanzas_cobrar', 'finanzas_gestionar'])" class="btn btn-success" @click="cobrando = { cliente: null }">Registrar cobranza</button>
      </div>
    </div>
    <div class="fin__tabs" role="tablist">
      <button v-for="t in TABS" v-show="t.ver" :key="t.id" role="tab" :class="{ on: tab === t.id }" @click="irTab(t.id)">{{ t.t }}</button>
    </div>
    <p v-if="error" class="fin__error">{{ error }}</p>

    <!-- Resumen y deudores -->
    <template v-if="tab === 'resumen'">
      <div v-if="res" class="fin__kpis">
        <KpiCard label="Por cobrar" :value="plata(res.por_cobrar)" />
        <KpiCard label="Vencido" :value="plata(res.vencido)" />
        <KpiCard label="Facturado del mes (s/IVA)" :value="plata(res.facturado_mes)" />
        <KpiCard label="Cobrado del mes" :value="plata(res.cobrado_mes)" />
        <KpiCard label="X sin facturar" :value="plata(res.x_sin_facturar)" />
        <KpiCard label="Con aviso / bloqueados" :value="`${res.con_aviso} / ${res.bloqueados}`" />
      </div>
      <section class="card">
        <div class="fin__barra"><h3>Clientes con saldo</h3>
          <label class="fin__chk"><input v-model="soloAlertas" type="checkbox" @change="cargarDeudores" /> Solo con aviso o bloqueados</label></div>
        <p v-if="!deudores.length" class="empty-state">No hay clientes con saldo.</p>
        <div v-else class="table-wrapper"><table>
          <thead><tr><th>Cliente</th><th>CUIT</th><th class="num">Saldo</th><th class="num">Vencido</th><th class="num">Atraso</th><th>Estado</th></tr></thead>
          <tbody><tr v-for="d in deudores" :key="d.cliente_id" class="fin__click" @click="verCuenta(d.cliente_id)">
            <td><strong>{{ d.nombre }}</strong></td><td>{{ d.cuit || '—' }}</td>
            <td class="num" :class="{ fin__neg: d.saldo > 0 }">{{ plata(d.saldo) }}</td><td class="num">{{ d.vencido ? plata(d.vencido) : '—' }}</td><td class="num">{{ d.dias_atraso ? d.dias_atraso + ' d' : '—' }}</td>
            <td><span v-if="d.bloqueado" class="status-tag status-danger">Bloqueado</span><span v-else-if="d.aviso" class="status-tag status-wait">Aviso</span><span v-else class="sub">Al día</span></td>
          </tr></tbody></table></div>
      </section>
    </template>

    <!-- Comprobantes -->
    <section v-else-if="tab === 'comprobantes'" class="card">
      <div class="fin__barra">
        <input v-model="fc.q" class="form-control fin__q" placeholder="Cliente, CUIT o número…" @input="demorar(cargarComprobantes)" />
        <select v-model="fc.tipo" class="form-control" @change="cargarComprobantes"><option value="">Todos los tipos</option><option v-for="(t, k) in tipos" :key="k" :value="k">{{ t.nombre }}</option></select>
        <select v-model="fc.estado" class="form-control" @change="cargarComprobantes"><option value="">Todos los estados</option><option v-for="(t, k) in ESTADO_TXT" :key="k" :value="k">{{ t }}</option></select>
        <button v-if="puede(['finanzas_gestionar']) && seleccion.size" class="btn btn-secondary btn-sm" @click="facturarJuntos">Facturar {{ seleccion.size }} X juntos</button>
      </div>
      <p v-if="!comprobantes.length" class="empty-state">No hay comprobantes.</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th></th><th>Fecha</th><th>Tipo</th><th>Número</th><th>Cliente</th><th class="num">Total</th><th class="num">Saldo</th><th>Estado</th></tr></thead>
        <tbody><tr v-for="c in comprobantes" :key="c.id" class="fin__click" @click="abrirComprobante(c.id)">
          <td @click.stop><input v-if="c.tipo === 'X' && c.estado === 'emitido' && !c.facturado_en_id" type="checkbox" :checked="seleccion.has(c.id)" @change="alternar(c)" /></td>
          <td>{{ fechaCorta(c.fecha) }}</td><td>{{ c.nombre_tipo }}</td><td>{{ c.numero_mostrar || '—' }}</td><td>{{ c.cliente_nombre }}</td>
          <td class="num">{{ plata(c.total) }}</td><td class="num">{{ c.estado === 'emitido' ? plata(c.saldo) : '—' }}</td>
          <td><span class="status-tag" :class="ESTADO_CLASE[c.estado]">{{ c.facturado_en_id ? 'Facturado' : ESTADO_TXT[c.estado] }}</span></td></tr></tbody></table></div>
    </section>

    <!-- Cobranzas -->
    <section v-else-if="tab === 'cobranzas'" class="card">
      <div class="fin__barra"><input v-model="fb.q" class="form-control fin__q" placeholder="Cliente o referencia…" @input="demorar(cargarCobranzas)" /></div>
      <p v-if="!cobranzas.length" class="empty-state">No hay cobranzas.</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>Fecha</th><th>Recibo</th><th>Cliente</th><th>Medio</th><th class="num">Importe</th><th>Estado</th><th></th></tr></thead>
        <tbody><tr v-for="c in cobranzas" :key="c.id">
          <td>{{ fechaCorta(c.fecha) }}</td><td>{{ c.numero_mostrar }}</td><td>{{ c.cliente_nombre }}</td><td>{{ MEDIO_TXT[c.medio] }}{{ c.referencia ? ` · ${c.referencia}` : '' }}</td>
          <td class="num">{{ plata(c.importe) }}</td><td><span class="status-tag" :class="c.estado === 'anulada' ? 'status-danger' : 'status-done'">{{ c.estado === 'anulada' ? 'Anulada' : 'Registrada' }}</span></td>
          <td class="fin__fin"><button class="btn btn-ghost btn-sm" @click="recibo(c.id)">Recibo PDF</button>
            <button v-if="c.estado === 'registrada' && puede(['finanzas_cobrar', 'finanzas_gestionar'])" class="btn btn-ghost btn-sm" @click="anularCobranza(c)">Anular</button></td></tr></tbody></table></div>
    </section>

    <!-- Cuenta corriente -->
    <section v-else-if="tab === 'cuenta'" class="card">
      <label class="fin__bus">Cliente <ClienteBuscador v-model="nombreCuenta" @elegir="(c) => verCuenta(c.id)" /></label>
      <template v-if="cuenta">
        <div class="fin__barra"><h3>{{ cuenta.cliente.nombre }}</h3>
          <span v-if="cuenta.deuda.bloqueado" class="status-tag status-danger">Bloqueado: {{ cuenta.deuda.bloqueo_motivo }}</span>
          <span v-else-if="cuenta.deuda.aviso" class="status-tag status-wait">Aviso</span>
          <button v-if="puede(['finanzas_bloquear'])" class="btn btn-outline btn-sm" @click="alternarBloqueo">{{ cuenta.deuda.bloqueado ? 'Desbloquear' : 'Bloquear por deuda' }}</button>
          <button v-if="puede(['finanzas_cobrar', 'finanzas_gestionar'])" class="btn btn-success btn-sm" @click="cobrando = { cliente: cuenta.cliente }">Cobrar</button></div>
        <ul v-if="cuenta.deuda.motivos.length" class="fin__motivos"><li v-for="m in cuenta.deuda.motivos" :key="m">{{ m }}</li></ul>
        <div class="fin__kpis">
          <KpiCard label="Saldo" :value="plata(cuenta.saldo)" />
          <KpiCard v-for="b in cuenta.antiguedad" :key="b.id" :label="b.t" :value="plata(b.importe)" />
          <KpiCard v-if="cuenta.saldo_a_favor" label="Saldo a favor" :value="plata(cuenta.saldo_a_favor)" />
        </div>
        <div v-if="puede(['finanzas_gestionar'])" class="fin__lim">
          <label>Límite de crédito $<input v-model="lim.limite_credito" class="form-control" inputmode="decimal" /></label>
          <label>Plazo (días)<input v-model="lim.plazo_dias" class="form-control" inputmode="numeric" placeholder="Por defecto" /></label>
          <label>Condición IVA<select v-model="lim.condicion_iva" class="form-control"><option :value="null">Sin informar</option><option v-for="(t, k) in condiciones" :key="k" :value="Number(k)">{{ t }}</option></select></label>
          <button class="btn btn-outline btn-sm" @click="guardarLimites">Guardar</button>
        </div>
        <div class="table-wrapper"><table>
          <thead><tr><th>Fecha</th><th>Detalle</th><th class="num">Debe</th><th class="num">Haber</th><th class="num">Saldo</th></tr></thead>
          <tbody><tr v-for="m in cuenta.movimientos" :key="m.clase + m.id" :class="{ fin__click: m.clase === 'comprobante' }" @click="m.clase === 'comprobante' && abrirComprobante(m.id)">
            <td>{{ fechaCorta(m.fecha) }}</td><td>{{ m.detalle }}</td><td class="num">{{ m.debe ? plata(m.debe) : '' }}</td><td class="num">{{ m.haber ? plata(m.haber) : '' }}</td><td class="num">{{ plata(m.saldo) }}</td></tr></tbody></table></div>
      </template>
    </section>

    <MostradorPanel v-else-if="tab === 'mostrador'" @hecho="cargarResumen" />
    <RentabilidadPanel v-else-if="tab === 'rentabilidad'" />

    <FinanzasConfig v-else-if="tab === 'config'" :editar="puede(['finanzas_configurar'])" @guardado="cargarBase" />

    <ComprobanteEditor v-if="editor" :id="editor.id" :inicial="editor.inicial" @close="editor = null" @hecho="refrescar" />
    <CobranzaModal v-if="cobrando" :cliente-id-fijo="cobrando.cliente?.id || null" :nombre-inicial="cobrando.cliente?.nombre || ''" @close="cobrando = null" @hecho="refrescar" />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApi } from '../composables/useApi'
import { useToast, errMsg } from '../composables/useToast'
import { useAuthStore } from '../stores/useAuthStore'
import { parseNumero } from '../utils/numeros'
import { plata, fechaCorta, ESTADO_TXT, ESTADO_CLASE, MEDIO_TXT } from '../utils/finanzasFmt'
import { generarReciboPdf } from '../utils/reciboPdf'
import KpiCard from '../components/common/KpiCard.vue'
import ClienteBuscador from '../components/finanzas/ClienteBuscador.vue'
import ComprobanteEditor from '../components/finanzas/ComprobanteEditor.vue'
import CobranzaModal from '../components/finanzas/CobranzaModal.vue'
import FinanzasConfig from '../components/finanzas/FinanzasConfig.vue'
import MostradorPanel from '../components/finanzas/MostradorPanel.vue'
import RentabilidadPanel from '../components/finanzas/RentabilidadPanel.vue'

const { fetchJSON } = useApi(); const toast = useToast(); const auth = useAuthStore(); const route = useRoute(); const router = useRouter()
const puede = (l) => l.some((p) => (auth.usuario?.permisos || []).includes(p))
const TABS = computed(() => [
  { id: 'resumen', t: 'Resumen', ver: true }, { id: 'comprobantes', t: 'Comprobantes', ver: true }, { id: 'cobranzas', t: 'Cobranzas', ver: true },
  { id: 'cuenta', t: 'Cuenta corriente', ver: true }, { id: 'mostrador', t: 'Mostrador', ver: puede(['mostrador_vender', 'finanzas_gestionar', 'finanzas_ver']) },
  { id: 'rentabilidad', t: 'Rentabilidad', ver: puede(['finanzas_ver', 'finanzas_gestionar']) }, { id: 'config', t: 'Configuración', ver: puede(['finanzas_configurar', 'finanzas_gestionar', 'finanzas_ver']) }
])
const tab = ref(TABS.value.some((t) => t.id === route.query.tab) ? route.query.tab : 'resumen')
const error = ref(''); const res = ref(null); const deudores = ref([]); const soloAlertas = ref(false)
const tipos = ref({}); const condiciones = ref({}); const emisor = ref({})
const comprobantes = ref([]); const fc = reactive({ q: '', tipo: '', estado: '' }); const seleccion = ref(new Set())
const cobranzas = ref([]); const fb = reactive({ q: '' })
const cuenta = ref(null); const nombreCuenta = ref(''); const lim = reactive({ limite_credito: '', plazo_dias: '', condicion_iva: null })
const editor = ref(null); const cobrando = ref(null)

let timer = null
const demorar = (fn) => { clearTimeout(timer); timer = setTimeout(fn, 300) }
const falla = (e) => { error.value = errMsg(e) }
const cargarBase = async () => { try { const r = await fetchJSON('/finanzas/config'); tipos.value = r.tipos; condiciones.value = r.condiciones_iva; emisor.value = r.config.emisor } catch (e) { falla(e) } }
const cargarResumen = async () => { try { res.value = await fetchJSON('/finanzas/resumen') } catch (e) { falla(e) } }
const cargarDeudores = async () => { try { deudores.value = await fetchJSON(`/finanzas/deudores${soloAlertas.value ? '?alertas=1' : ''}`) } catch (e) { falla(e) } }
const cargarComprobantes = async () => {
  const p = new URLSearchParams(); for (const [k, v] of Object.entries(fc)) if (v) p.set(k, v)
  try { comprobantes.value = await fetchJSON(`/finanzas/comprobantes?${p}`); seleccion.value = new Set() } catch (e) { falla(e) }
}
const cargarCobranzas = async () => { try { cobranzas.value = await fetchJSON(`/finanzas/cobranzas?q=${encodeURIComponent(fb.q)}`) } catch (e) { falla(e) } }
const verCuenta = async (id) => {
  tab.value = 'cuenta'
  try {
    cuenta.value = await fetchJSON(`/finanzas/clientes/${id}/cuenta`); nombreCuenta.value = cuenta.value.cliente.nombre
    Object.assign(lim, { limite_credito: String(cuenta.value.cliente.limite_credito || ''), plazo_dias: cuenta.value.cliente.plazo_dias ?? '', condicion_iva: cuenta.value.cliente.condicion_iva ?? null })
  } catch (e) { falla(e) }
}
const cargarTab = () => {
  error.value = ''
  if (tab.value === 'resumen') { cargarResumen(); cargarDeudores() } else if (tab.value === 'comprobantes') cargarComprobantes()
  else if (tab.value === 'cobranzas') cargarCobranzas()
}
const irTab = (id) => { tab.value = id; router.replace({ query: { tab: id } }); cargarTab() }
const refrescar = async () => { cargarTab(); if (cuenta.value) verCuenta(cuenta.value.cliente.id) }

const abrirComprobante = (id) => { editor.value = { id, inicial: null } }
const alternar = (c) => { const s = new Set(seleccion.value); s.has(c.id) ? s.delete(c.id) : s.add(c.id); seleccion.value = s }
const facturarJuntos = async () => {
  const ids = [...seleccion.value]
  const clase = window.prompt('¿Qué factura emitir? Escribí A o B', 'A')
  if (!clase) return
  try {
    const b = await fetchJSON('/finanzas/comprobantes/consolidar', { method: 'POST', body: JSON.stringify({ ids, tipo: `F${clase.trim().toUpperCase() === 'B' ? 'B' : 'A'}` }) })
    toast.success('Borrador creado. Cargá el número de la factura para emitirla.'); editor.value = { id: b.id, inicial: null }; cargarComprobantes()
  } catch (e) { falla(e) }
}
const recibo = async (id) => { try { await generarReciboPdf(await fetchJSON(`/finanzas/cobranzas/${id}`), { emisor: emisor.value }) } catch (e) { falla(e) } }
const anularCobranza = async (c) => {
  const motivo = window.prompt(`Motivo para anular ${c.numero_mostrar}:`)
  if (!motivo) return
  try { await fetchJSON(`/finanzas/cobranzas/${c.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo }) }); toast.success('Cobranza anulada.'); refrescar() } catch (e) { falla(e) }
}
const alternarBloqueo = async () => {
  const bloquear = !cuenta.value.deuda.bloqueado
  const motivo = bloquear ? window.prompt('Motivo del bloqueo:') : ''
  if (bloquear && !motivo) return
  try { await fetchJSON(`/finanzas/clientes/${cuenta.value.cliente.id}/bloqueo`, { method: 'POST', body: JSON.stringify({ bloqueado: bloquear, motivo }) }); refrescar() } catch (e) { falla(e) }
}
const guardarLimites = async () => {
  try {
    await fetchJSON(`/finanzas/clientes/${cuenta.value.cliente.id}`, { method: 'PUT', body: JSON.stringify({ limite_credito: parseNumero(lim.limite_credito) || 0, plazo_dias: lim.plazo_dias === '' ? null : Number(lim.plazo_dias), condicion_iva: lim.condicion_iva }) })
    toast.success('Datos del cliente guardados.'); refrescar()
  } catch (e) { falla(e) }
}

onMounted(async () => { await cargarBase(); cargarTab(); if (route.query.cliente) verCuenta(Number(route.query.cliente)) })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.fin__cab { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.fin__acc { display: flex; gap: 8px; }
.fin__tabs { display: flex; gap: 4px; margin: 12px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.fin__tabs button { border: 0; background: transparent; padding: 8px 14px; cursor: pointer; color: var(--muted); border-bottom: 2px solid transparent; font-weight: 600; }
.fin__tabs button.on { color: var(--text); border-bottom-color: var(--primary-solid, currentColor); }
.fin__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 14px; }
.fin__barra { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.fin__q { max-width: 280px; } .fin__chk { display: flex; gap: 6px; align-items: center; font-size: .88rem; margin-left: auto; }
.fin__click { cursor: pointer; } .fin__click:hover { background: var(--chip-bg); }
.fin__neg { color: var(--danger-solid); font-weight: 700; } .fin__error { color: var(--danger-solid); }
.fin__fin { white-space: nowrap; text-align: right; } .fin__bus { display: grid; gap: 3px; max-width: 420px; margin-bottom: 12px; font-size: .88rem; }
.fin__motivos { margin: 0 0 10px; padding-left: 18px; color: var(--status-warn-text); font-size: .88rem; }
.fin__lim { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; margin-bottom: 12px; } .fin__lim label { display: grid; gap: 3px; font-size: .85rem; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .sub { color: var(--muted); font-size: .85rem; }
</style>
