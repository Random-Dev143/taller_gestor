<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content mf">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>Facturar la OT {{ ot }}</h2>
      <p v-if="cargando" class="sub">Cargando…</p>
      <p v-else-if="error && !f" class="mf__error">{{ error }}</p>
      <template v-else-if="f">
        <p class="mf__quien"><strong>{{ f.cliente }}</strong><span v-if="f.cuit"> · CUIT {{ f.cuit }}</span> · <span class="patente">{{ f.patente }}</span> {{ f.unidad }}
          <span v-if="f.es_garantia" class="mf__gar">Garantía</span></p>
        <p class="mf__estado" :class="estado.clase">{{ estado.texto }}</p>
        <p v-if="f.alerta" class="mf__alerta">⚠ El cliente no tiene cuenta corriente: esta OT <strong>no se puede entregar sin factura</strong>.</p>
        <p v-if="!f.controlada" class="mf__alerta mf__alerta--azul">Todavía no fue controlada: primero la controla el jefe de taller.</p>

        <section class="mf__bloque">
          <h3>Cuenta corriente del cliente</h3>
          <div class="mf__cc">
            <button v-if="puedeFacturar" type="button" class="si-no" :class="f.cuenta_corriente ? 'si-no--si' : 'si-no--no'" @click="alternarCc">{{ f.cuenta_corriente ? 'Sí' : 'No' }}</button>
            <span v-else class="si-no" :class="f.cuenta_corriente ? 'si-no--si' : 'si-no--no'">{{ f.cuenta_corriente ? 'Sí' : 'No' }}</span>
            <span class="sub">{{ f.cuenta_corriente ? 'Se puede entregar ya y facturar después.' : 'Sin factura no se entrega.' }}</span>
          </div>
        </section>

        <section class="mf__bloque">
          <h3>Importes <small class="sub">(sin IVA)</small></h3>
          <table class="mf__tabla">
            <tbody>
              <tr><td>Mano de obra</td><td class="r">{{ moneda(f.monto_mano_obra) }}</td></tr>
              <tr><td>Repuestos</td><td class="r">{{ moneda(f.monto_repuestos) }}</td></tr>
              <tr><td>Cargos directos</td><td class="r">{{ moneda(f.monto_cargos_directos) }}</td></tr>
              <tr v-if="f.monto_descuento"><td>Descuento</td><td class="r">− {{ moneda(f.monto_descuento) }}</td></tr>
              <tr class="mf__total"><td>Total</td><td class="r">{{ moneda(f.monto_total) }}</td></tr>
              <tr v-if="f.monto_garantia"><td class="sub">Garantía (va al claim)</td><td class="r sub">{{ moneda(f.monto_garantia) }}</td></tr>
            </tbody>
          </table>
          <button v-if="puedeFacturar" class="btn btn-outline btn-sm" @click="importes = true">{{ f.facturada ? 'Ver importes' : 'Cargar o corregir importes' }}</button>
        </section>

        <!-- Garantía / PDI: siempre se reclama a la marca (aunque una parte se le facture al cliente) y tiene que haber factura a la marca, o el rechazo del claim con su causa -->
        <section v-if="f.lleva_reclamo && f.controlada" class="mf__bloque">
          <h3>Reclamo a la marca</h3>
          <p class="sub">{{ f.reclamable ? 'No se factura al cliente: se entrega la unidad y después se reclama a la marca (paga hasta 30 días más tarde).' : 'Esta OT tiene una parte a cargo del cliente (se factura abajo) y la garantía se reclama a la marca.' }} Tiene que existir la factura a la marca; si no la hay, es porque rechazaron el claim y queda la causa.</p>
          <p v-if="f.reclamo_hecho" class="mf__ok">Reclamada a la marca.</p>
          <button v-else-if="puedeFacturar || permisos.includes('ot_editar')" class="btn btn-warning" :disabled="enviando" @click="pedirReclamo = true">Marcar como reclamado</button>
          <p v-if="f.claim_rechazado" class="mf__alerta">Claim rechazado por la marca. <strong>Causa:</strong> {{ f.rechazo_causa }}
            <button v-if="puedeFacturar || permisos.includes('ot_editar')" class="btn btn-ghost btn-sm" :disabled="enviando" @click="quitarRechazo">Quitar el rechazo</button></p>
          <p v-else-if="f.falta_factura_marca" class="mf__alerta mf__alerta--azul">Falta la factura a la marca{{ f.reclamo_hecho ? ' (o registrar que rechazaron el claim)' : '' }}.</p>
          <button v-if="f.reclamo_hecho && !f.claim_rechazado && f.falta_factura_marca && (puedeFacturar || permisos.includes('ot_editar'))" class="btn btn-outline btn-sm" :disabled="enviando" @click="rechazando = true">La marca rechazó el claim</button>
          <form v-if="rechazando" class="mf__form" @submit.prevent="rechazar">
            <textarea v-model="causaRechazo" class="form-control" rows="2" maxlength="500" placeholder="Causa del rechazo (obligatoria)" aria-label="Causa del rechazo"></textarea>
            <button class="btn btn-danger" :disabled="causaRechazo.trim().length < 5 || enviando">Guardar rechazo</button>
            <button type="button" class="btn btn-ghost" @click="rechazando = false">Cancelar</button>
          </form>
        </section>

        <section v-if="!f.reclamable" class="mf__bloque">
          <h3>Factura</h3>
          <p v-if="f.facturada" class="mf__ok">N.º <strong>{{ f.factura_nro }}</strong><span v-if="f.fecha_factura" class="sub"> · del {{ diaCorto(f.fecha_factura) }}</span><span v-else-if="f.facturada_en" class="sub"> · {{ fechaHora(f.facturada_en) }}</span><span v-if="f.facturada_por" class="sub"> · {{ f.facturada_por }}</span></p>
          <form v-if="puedeFacturar && f.controlada" class="mf__form" @submit.prevent="guardar">
            <input v-model="nro" class="form-control" :placeholder="f.facturada ? `Cambiar el N.º (${f.factura_nro})` : 'A-0001-00001234'" maxlength="40" aria-label="Número de factura" />
            <input v-model="monto" class="form-control mf__monto" inputmode="decimal" :placeholder="`${moneda(f.monto_total)} sin IVA`" aria-label="Monto facturado sin IVA" title="Monto de la factura sin IVA. Vacío = el total de la OT" />
            <input v-model="fechaFac" type="date" class="form-control mf__fecha" :max="hoy" aria-label="Fecha de la factura" title="Fecha de emisión de la factura (la que ordena lo facturado por mes)" />
            <button class="btn btn-success" :disabled="!nro.trim() || enviando">{{ f.facturada ? 'Cambiar' : 'Guardar factura' }}</button>
          </form>
          <button v-if="puedeFacturar && f.facturada && !f.entregada" class="btn btn-ghost btn-sm" @click="quitar">Quitar la factura</button>
        </section>

        <!-- Más de una factura por OT: al cliente por partes, o a la marca (garantía / PDI) -->
        <section v-if="f.controlada && (f.facturada || f.lleva_reclamo)" class="mf__bloque">
          <h3>Otras facturas de la OT</h3>
          <ul v-if="(f.facturas_extra || []).length" class="mf__extras">
            <li v-for="x in f.facturas_extra" :key="x.id">
              <span :class="['mf__tipo', x.tipo === 'marca' ? 'mf__tipo--marca' : 'mf__tipo--cli']">{{ x.tipo === 'marca' ? 'A la marca' : 'Al cliente' }}</span>
              <strong>{{ x.numero }}</strong>
              <span v-if="x.fecha_factura" class="sub">{{ diaCorto(x.fecha_factura) }}</span>
              <span v-if="x.monto_neto !== null && x.monto_neto !== undefined" class="sub">{{ moneda(x.monto_neto) }} sin IVA</span>
              <span v-if="x.concepto" class="sub">· {{ x.concepto }}</span>
              <button v-if="puedeFacturar" class="btn btn-ghost btn-sm" :disabled="enviando" @click="quitarExtra(x)">Quitar</button>
            </li>
          </ul>
          <p v-else class="sub">Solo tiene la factura principal. Agregá otra si el cliente pide que se facture por partes{{ f.lleva_reclamo ? ', o la factura que emite la marca por el claim' : '' }}.</p>
          <form v-if="puedeFacturar" class="mf__form mf__form--extra" @submit.prevent="agregarExtra">
            <select v-model="ex.tipo" class="form-control" aria-label="Tipo de factura">
              <option value="cliente" :disabled="!f.facturada">Al cliente{{ f.facturada ? '' : ' (falta la principal)' }}</option>
              <option v-if="f.lleva_reclamo" value="marca">A la marca (garantía)</option>
            </select>
            <input v-model="ex.numero" class="form-control" placeholder="A-0001-00001234" maxlength="40" aria-label="Número de la factura" />
            <input v-model="ex.monto" class="form-control mf__monto" inputmode="decimal" :placeholder="ex.tipo === 'marca' ? 'Monto pagado' : 'Monto sin IVA'" aria-label="Monto sin IVA" />
            <input v-model="ex.fecha" type="date" class="form-control mf__fecha" :max="hoy" aria-label="Fecha de la factura" title="Fecha de emisión de la factura" />
            <input v-model="ex.concepto" class="form-control" placeholder="Concepto (opcional)" maxlength="120" aria-label="Concepto" />
            <button class="btn btn-success" :disabled="!ex.numero.trim() || enviando">Agregar</button>
          </form>
        </section>

        <p v-if="error" class="mf__error">{{ error }}</p>
        <div class="mf__acc">
          <button v-if="puedeEntregarOt" class="btn btn-primary" :disabled="enviando" @click="entregar">Entregar la unidad</button>
          <span v-else-if="f.entregada" class="sub">Entregada.</span>
          <span v-else-if="f.controlada" class="sub">{{ f.reclamable ? 'Ya se puede entregar; el reclamo a la marca se marca después.' : 'Para entregar falta la factura (o que el cliente tenga cuenta corriente).' }}</span>
          <button class="btn btn-ghost" @click="$emit('close')">Cerrar</button>
        </div>
      </template>
    </div>
    <ModalReclamo v-if="pedirReclamo" :ot="ot" @close="pedirReclamo = false" @hecho="cargar(true)" />
    <ModalImportesOT v-if="importes" :ot="ot" @close="importes = false" @cambio="cargar(true)" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useAuthStore } from '../../stores/useAuthStore'
import { useToast, errMsg } from '../../composables/useToast'
import { usePdfGenerator } from '../../composables/usePdfGenerator'
import { moneda } from '../../utils/formato'
import { estadoFacturacion, puedeEntregar } from '../../utils/facturacion'
import ModalReclamo from './ModalReclamo.vue'
import ModalImportesOT from './ModalImportesOT.vue'

// Carga de la factura de una OT (y cuenta corriente, importes y entrega). Se abre desde la vista de taller (OT controlada)
// y desde Facturación: es el mismo modal en los dos lados.
const props = defineProps({ ot: { type: String, required: true } })
const emit = defineEmits(['close', 'cambio'])
const { fetchJSON } = useApi()
const toast = useToast()
const { guardarOrdenCierreEnLegajo } = usePdfGenerator()
const authStore = useAuthStore()

const f = ref(null); const cargando = ref(true); const error = ref(''); const enviando = ref(false); const importes = ref(false)
const nro = ref(''); const monto = ref('')
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const hoy = hoyLocal()
const fechaFac = ref(hoy)
const diaCorto = (s) => { const [a, m, d] = String(s).slice(0, 10).split('-'); return a && m && d ? `${d}/${m}/${a}` : s }
const permisos = computed(() => authStore.usuario?.permisos || [])
const puedeFacturar = computed(() => permisos.value.includes('factura_cargar'))
const estado = computed(() => estadoFacturacion(f.value))
const puedeEntregarOt = computed(() => puedeEntregar(f.value) && (puedeFacturar.value || permisos.value.includes('tablero_gestionar')))
const fechaHora = (s) => { if (!s) return ''; const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); return d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) }

const cargar = async (avisar = false) => {
  try { f.value = await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}`); error.value = ''; if (avisar) emit('cambio') } catch (e) { error.value = errMsg(e) } finally { cargando.value = false }
}
const accion = async (fn, ok) => {
  error.value = ''; enviando.value = true
  try { const r = await fn(); if (ok) toast.success(ok); if (r && r.aviso) toast.error(r.aviso); await cargar(true) } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
const alternarCc = () => accion(() => fetchJSON(`/tablero/clientes/${f.value.cliente_id}/cuenta-corriente`, { method: 'PUT', body: JSON.stringify({ cuenta_corriente: !f.value.cuenta_corriente }) }))
const guardar = () => accion(async () => {
  const r = await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}`, { method: 'POST', body: JSON.stringify({ factura_nro: nro.value.trim(), monto_neto: monto.value.trim() || undefined, fecha_factura: fechaFac.value || undefined }) })
  nro.value = ''; monto.value = ''; fechaFac.value = hoyLocal()
  return r
}, 'Factura registrada')
const quitar = () => { if (window.confirm('¿Quitar la factura de esta OT?')) accion(() => fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}`, { method: 'DELETE' }), 'Factura quitada') }
const pedirReclamo = ref(false)
const rechazando = ref(false); const causaRechazo = ref('')
const rechazar = () => accion(async () => {
  const r = await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/claim-rechazado`, { method: 'POST', body: JSON.stringify({ causa: causaRechazo.value.trim() }) })
  rechazando.value = false; causaRechazo.value = ''
  return r
}, 'Rechazo registrado')
const quitarRechazo = () => accion(() => fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/claim-rechazado`, { method: 'DELETE' }), 'Rechazo quitado')
const ex = ref({ tipo: 'cliente', numero: '', monto: '', concepto: '', fecha: hoy })
const agregarExtra = () => accion(async () => {
  const tipo = ex.value.tipo
  const r = await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/extra`, { method: 'POST', body: JSON.stringify({ tipo, numero: ex.value.numero.trim(), monto_neto: ex.value.monto.trim() || undefined, concepto: ex.value.concepto.trim(), fecha_factura: ex.value.fecha || undefined }) })
  ex.value = { tipo: ex.value.tipo, numero: '', monto: '', concepto: '', fecha: hoyLocal() }
  return r
}, 'Factura agregada')
const quitarExtra = (x) => { if (confirm(`¿Quitar la factura ${x.numero}?`)) accion(() => fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/extra/${x.id}`, { method: 'DELETE' }), 'Factura quitada') }
const entregar = () => accion(async () => {
  const r = await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/entregar`, { method: 'POST', body: JSON.stringify({}) })
  guardarOrdenCierreEnLegajo(props.ot)   // la orden de cierre queda sola en el legajo (avisa si no se pudo)
  return r
}, 'OT entregada')

onMounted(async () => { await cargar(); if (f.value && !f.value.facturada && (f.value.reclamable || f.value.es_garantia)) ex.value.tipo = 'marca' })
</script>

<style scoped>
.mf { max-width: 560px; }
.sub { font-size: .82rem; color: var(--muted); }
.mf__quien { margin: 0 0 6px; }
.mf__gar { margin-left: 6px; background: var(--status-warn-bg); color: var(--status-warn-text); border-radius: 999px; padding: 0 8px; font-weight: 600; font-size: .75rem; }
.mf__estado { display: inline-block; margin: 2px 0 10px; padding: 3px 12px; border-radius: 999px; font-weight: 650; font-size: .85rem; }
.est--azul { background: rgba(59, 130, 246, .18); color: #60a5fa; }
.est--verde { background: rgba(34, 197, 94, .18); color: #4ade80; }
.est--rojo { background: rgba(239, 68, 68, .2); color: #f87171; }
.est--ambar { background: rgba(245, 158, 11, .2); color: #fbbf24; }
.est--gris { background: var(--border-soft); color: var(--muted); }
.mf__fecha { width: auto; }
.mf__extras { list-style: none; margin: 0 0 8px; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.mf__extras li { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.mf__tipo { border-radius: 999px; padding: 0 8px; font-size: .75rem; font-weight: 650; }
.mf__tipo--marca { background: rgba(250, 204, 21, .22); color: #facc15; }
.mf__tipo--cli { background: rgba(59, 130, 246, .18); color: #60a5fa; }
.mf__form--extra { flex-wrap: wrap; }
.mf__alerta { margin: 0 0 10px; padding: 8px 12px; border-radius: 8px; background: rgba(239, 68, 68, .14); color: #f87171; border: 1px solid rgba(239, 68, 68, .4); }
.mf__alerta--azul { background: rgba(59, 130, 246, .12); color: #60a5fa; border-color: rgba(59, 130, 246, .4); }
.mf__bloque { margin: 12px 0; padding-top: 10px; border-top: 1px solid var(--border-soft); }
.mf__bloque h3 { margin: 0 0 6px; font-size: .95rem; }
.mf__cc { display: flex; gap: 10px; align-items: center; }
.mf__tabla { width: 100%; margin-bottom: 8px; border-collapse: collapse; }
.mf__tabla td { padding: 2px 0; }
.r { text-align: right; font-variant-numeric: tabular-nums; }
.mf__total td { border-top: 1px solid var(--border-soft); font-weight: 700; }
.mf__form { display: flex; gap: 8px; flex-wrap: wrap; }
.mf__form .form-control { flex: 1 1 180px; }
.mf__form .mf__monto { flex: 0 1 160px; }
.mf__ok { margin: 0 0 8px; }
.mf__error { color: var(--danger-solid); font-size: .9rem; }
.mf__acc { display: flex; gap: 10px; align-items: center; margin-top: 12px; flex-wrap: wrap; }
.si-no { border: 0; border-radius: 6px; padding: 3px 16px; font: inherit; font-weight: 700; cursor: pointer; }
span.si-no { cursor: default; }
.si-no--si { background: rgba(34, 197, 94, .2); color: #4ade80; }
.si-no--no { background: rgba(239, 68, 68, .18); color: #f87171; }
</style>
