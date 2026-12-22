<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content imp">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>Importes de la OT {{ ot }} <span v-if="d && d.es_garantia" class="tag tag--gar">Garantía</span></h2>
      <p class="sub">Todo sin IVA. <template v-if="d && d.es_garantia">Lo que es garantía se carga como garantía y va al claim; lo del cliente es lo que se factura.</template><template v-else>Lo que cargues acá es lo que se factura.</template></p>
      <p v-if="cargando" class="sub">Cargando…</p>
      <template v-else-if="d">
        <p v-if="!d.editable" class="aviso">Esta OT ya tiene la factura {{ d.factura_nro }}: para modificar los importes primero quitá la factura.</p>

        <section v-if="d.es_garantia" class="bloque bloque--gar">
          <h3>Claim de garantía</h3>
          <p class="sub">La garantía se reclama a la marca en un claim con número. Un claim puede incluir varias garantías (varias OT).</p>
          <form class="fila2" @submit.prevent="guardarClaim">
            <div class="campo busca">
              <label for="imp-claim">N.º de claim</label>
              <input id="imp-claim" v-model="claimNro" class="form-control" maxlength="40" autocomplete="off" placeholder="Número de claim" @input="buscarClaim" @blur="cerrarClaims" />
              <ul v-if="claimsSug.length" class="busca__lista">
                <li v-for="c in claimsSug" :key="c.id"><button type="button" class="busca__it" @mousedown.prevent="claimNro = c.numero; claimsSug = []"><strong>{{ c.numero }}</strong><span class="sub"> · {{ c.ordenes.length }} OT · {{ moneda(c.total) }}</span></button></li>
              </ul>
            </div>
            <button class="btn btn-success" :disabled="guardando || claimNro.trim() === (d.claim ? d.claim.numero : '')">{{ claimNro.trim() ? 'Guardar claim' : 'Quitar del claim' }}</button>
          </form>
          <p v-if="!d.claim" class="aviso">Esta OT todavía no tiene número de claim: sin él no se pueden cargar importes de garantía.</p>
          <div v-else class="claim">
            <p class="sub">Claim <strong>{{ d.claim.numero }}</strong>: {{ d.claim.ordenes.length }} {{ d.claim.ordenes.length === 1 ? 'garantía' : 'garantías' }} · total <strong>{{ moneda(d.claim.total) }}</strong> sin IVA</p>
            <table class="tabla">
              <thead><tr><th>OT</th><th>Unidad</th><th class="r">Mano de obra</th><th class="r">Repuestos</th><th class="r">Cargos directos</th><th class="r">Total</th></tr></thead>
              <tbody><tr v-for="o in d.claim.ordenes" :key="o.ot" :class="{ 'claim__esta': o.ot === ot }"><td class="num">{{ o.ot }}</td><td>{{ o.patente }} <span class="sub">{{ o.unidad }}</span></td><td class="r num">{{ moneda(o.mano_obra) }}</td><td class="r num">{{ moneda(o.repuestos) }}</td><td class="r num">{{ moneda(o.cargos_directos) }}</td><td class="r num">{{ moneda(o.total) }}</td></tr></tbody>
            </table>
          </div>
        </section>

        <section class="bloque">
          <h3>{{ d.es_garantia ? 'A cargo del cliente' : 'Mano de obra y repuestos' }}</h3>
          <div class="fila2">
            <label class="campo">Mano de obra $<input v-model="mano" class="form-control" inputmode="decimal" :disabled="!d.editable" /></label>
            <label class="campo">Repuestos $<input v-model="rep" class="form-control" inputmode="decimal" :disabled="!d.editable" /></label>
          </div>
        </section>
        <section v-if="d.es_garantia" class="bloque bloque--gar">
          <h3>Garantía <small class="sub">(va al claim, no se le factura al cliente)</small></h3>
          <p v-if="!d.claim" class="aviso">Los importes de garantía salen del claim: asigná primero el número de claim (arriba) para poder cargarlos.</p>
          <div class="fila2">
            <label class="campo">Mano de obra $<input v-model="manoG" class="form-control" inputmode="decimal" :disabled="!d.editable || !d.claim" /></label>
            <label class="campo">Repuestos $<input v-model="repG" class="form-control" inputmode="decimal" :disabled="!d.editable || !d.claim" /></label>
          </div>
        </section>
        <div v-if="d.editable" class="fila2 guardar"><button class="btn btn-success" :disabled="guardando || !cambioImportes" @click="guardarImportes">Guardar importes</button></div>

        <section class="bloque">
          <div class="bloque__cab">
            <h3>Cargos directos <small class="sub">(compras)</small></h3>
            <button v-if="d.editable" class="btn btn-primary btn-sm" @click="editando = { nueva: true }">+ Agregar compra</button>
          </div>
          <p v-if="!d.compras.length" class="sub">No hay compras cargadas. Una compra puede tener varios ítems.</p>
          <article v-for="c in d.compras" :key="c.id" class="compra">
            <header>
              <div>
                <span class="tag">{{ c.categoria_nombre }}</span><span v-if="c.es_garantia" class="tag tag--gar">Garantía</span>
                <strong>{{ c.proveedor_nombre }}</strong>
                <span class="sub" v-if="c.proveedor_cuit"> · CUIT {{ c.proveedor_cuit }}</span>
                <span class="sub" v-if="c.lugar_compra"> · {{ c.lugar_compra }}</span>
                <span class="sub"> · {{ c.comprobante ? `Comp. ${c.comprobante}` : 'Sin comprobante' }}</span>
              </div>
              <div v-if="d.editable" class="compra__acc">
                <button class="btn btn-ghost btn-sm" @click="editando = { compra: c }">Editar</button>
                <button class="btn btn-ghost btn-sm" @click="quitar(c)">Quitar</button>
              </div>
            </header>
            <p v-if="c.descripcion" class="sub">{{ c.descripcion }}</p>
            <table class="tabla">
              <thead><tr><th>Cant.</th><th>Detalle</th><th class="r">Compra</th><th class="r">Venta</th></tr></thead>
              <tbody>
                <tr v-for="i in c.items" :key="i.id"><td class="num">{{ i.cantidad }}</td><td>{{ i.detalle }}</td><td class="r num">{{ moneda(i.costo_total) }}</td><td class="r num">{{ moneda(i.venta_total) }}</td></tr>
                <tr class="sum"><td colspan="2">Total de la compra</td><td class="r num">{{ moneda(c.costo_total) }}</td><td class="r num">{{ moneda(c.venta_total) }}</td></tr>
              </tbody>
            </table>
          </article>
        </section>

        <div class="tot">
          <span>Mano de obra <strong>{{ moneda(d.importes.mano_obra) }}</strong></span>
          <span>Repuestos <strong>{{ moneda(d.importes.repuestos) }}</strong></span>
          <span>Cargos directos <strong>{{ moneda(d.importes.cargos_directos) }}</strong></span>
          <span v-if="d.importes.descuento">Descuento <strong>−{{ moneda(d.importes.descuento) }}</strong></span>
          <span class="tot__t">{{ d.es_garantia ? 'Total del cliente' : 'Total' }} sin IVA <strong>{{ moneda(d.importes.total) }}</strong></span>
        </div>
        <div v-if="d.es_garantia" class="tot tot--gar">
          <span>Mano de obra <strong>{{ moneda(d.importes.garantia.mano_obra) }}</strong></span>
          <span>Repuestos <strong>{{ moneda(d.importes.garantia.repuestos) }}</strong></span>
          <span>Cargos directos <strong>{{ moneda(d.importes.garantia.cargos_directos) }}</strong></span>
          <span class="tot__t">Total garantía sin IVA <strong>{{ moneda(d.importes.garantia.total) }}</strong></span>
        </div>
        <p v-if="d.importes.costo_cargos_directos || (d.importes.garantia && d.importes.garantia.costo_cargos_directos)" class="sub r">Cargos directos: costo {{ moneda(d.importes.costo_cargos_directos + (d.importes.garantia ? d.importes.garantia.costo_cargos_directos : 0)) }} · margen {{ moneda(d.importes.margen_cargos_directos + (d.importes.garantia ? d.importes.garantia.margen_cargos_directos : 0)) }}</p>
        <p v-if="error" class="error">{{ error }}</p>
      </template>

      <ModalCompra v-if="editando" :ot="ot" :compra="editando.compra || null" :categorias="d.categorias" :es-garantia-ot="d.es_garantia" :tiene-claim="!!d.claim" @close="editando = null" @guardado="compraGuardada" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import ModalCompra from './ModalCompra.vue'

const props = defineProps({ ot: { type: String, required: true } })
const emit = defineEmits(['close', 'cambio'])
const { fetchJSON } = useApi()
const toast = useToast()

const d = ref(null), cargando = ref(true), error = ref(''), guardando = ref(false), editando = ref(null)
const mano = ref(''), rep = ref(''), manoG = ref(''), repG = ref(''), claimNro = ref(''), claimsSug = ref([])
const moneda = (v) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(Number(v) || 0)
const n = (v) => Number(String(v ?? '').replace(',', '.'))
const cambioImportes = computed(() => d.value && (n(mano.value) !== d.value.importes.mano_obra || n(rep.value) !== d.value.importes.repuestos
  || (d.value.es_garantia && (n(manoG.value) !== d.value.importes.garantia.mano_obra || n(repG.value) !== d.value.importes.garantia.repuestos))))

const cargar = async () => {
  try {
    d.value = await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/detalle`)
    mano.value = String(d.value.importes.mano_obra); rep.value = String(d.value.importes.repuestos)
    manoG.value = String(d.value.importes.garantia.mano_obra); repG.value = String(d.value.importes.garantia.repuestos)
    claimNro.value = d.value.claim ? d.value.claim.numero : ''
  } catch (e) { error.value = errMsg(e) } finally { cargando.value = false }
}
const guardarImportes = async () => {
  error.value = ''; guardando.value = true
  try {
    await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/importes`, { method: 'PUT', body: JSON.stringify({ mano_obra: mano.value, repuestos: rep.value, ...(d.value.es_garantia ? { garantia: { mano_obra: manoG.value, repuestos: repG.value } } : {}) }) })
    toast.success('Importes guardados.'); await cargar(); emit('cambio')
  } catch (e) { error.value = errMsg(e) } finally { guardando.value = false }
}
let tc = null
const buscarClaim = () => {
  clearTimeout(tc)
  if (claimNro.value.trim().length < 1) { claimsSug.value = []; return }
  tc = setTimeout(async () => { try { claimsSug.value = await fetchJSON(`/tablero/claims?q=${encodeURIComponent(claimNro.value.trim())}`) } catch { claimsSug.value = [] } }, 250)
}
const cerrarClaims = () => { clearTimeout(tc); setTimeout(() => { claimsSug.value = [] }, 150) }
const guardarClaim = async () => {
  error.value = ''; guardando.value = true
  try {
    await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/claim`, { method: 'PUT', body: JSON.stringify({ numero: claimNro.value }) })
    toast.success(claimNro.value.trim() ? 'Claim guardado.' : 'La OT salió del claim.'); await cargar(); emit('cambio')
  } catch (e) { error.value = errMsg(e) } finally { guardando.value = false }
}
const compraGuardada = async () => { editando.value = null; toast.success('Compra guardada.'); await cargar(); emit('cambio') }
const quitar = async (c) => {
  const motivo = window.prompt(`¿Por qué quitás la compra a ${c.proveedor_nombre}?`)
  if (!motivo || !motivo.trim()) return
  try { await fetchJSON(`/tablero/compras/${c.id}`, { method: 'DELETE', body: JSON.stringify({ motivo }) }); toast.success('Compra quitada.'); await cargar(); emit('cambio') }
  catch (e) { error.value = errMsg(e) }
}
onMounted(cargar)
</script>

<style scoped>
.imp { max-width: 860px; width: 96%; max-height: 92vh; overflow-y: auto; }
.bloque { border: 1px solid var(--border-soft); border-radius: 10px; padding: 12px; margin: 12px 0; }
.bloque h3 { margin: 0 0 8px; font-size: 1rem; }
.bloque__cab { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.bloque__cab h3 { margin: 0; }
.fila2 { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
.campo { display: flex; flex-direction: column; gap: 3px; font-size: .85rem; min-width: 180px; }
.aviso { background: var(--status-warn-bg); color: var(--status-warn-text); padding: 8px 12px; border-radius: 8px; }
.compra { border: 1px solid var(--border-soft); border-radius: 8px; padding: 10px; margin-bottom: 10px; }
.compra header { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.compra__acc { display: flex; gap: 4px; }
.tag { display: inline-block; background: var(--chip-bg); border-radius: 999px; padding: 1px 10px; font-size: .78rem; font-weight: 600; margin-right: 6px; }
.tag--gar { background: var(--status-warn-bg); color: var(--status-warn-text); }
.bloque--gar { border-color: var(--status-warn-text); }
.aviso--suave { margin: 8px 0 0; }
.guardar { justify-content: flex-end; }
.tot--gar { border-top: 1px dashed var(--border-soft); padding-top: 8px; }
.claim__esta td { font-weight: 700; }
.busca { position: relative; }
.busca__lista { position: absolute; top: 100%; left: 0; right: 0; z-index: 20; margin: 2px 0 0; padding: 4px; list-style: none; background: var(--surface); border: 1px solid var(--border-soft); border-radius: 8px; box-shadow: 0 6px 18px rgba(0,0,0,.18); }
.busca__it { display: block; width: 100%; text-align: left; background: none; border: 0; color: inherit; cursor: pointer; padding: 6px; border-radius: 6px; font: inherit; }
.busca__it:hover { background: var(--chip-bg); }
.sum td { font-weight: 700; }
.r { text-align: right; }
.tot { display: flex; gap: 18px; justify-content: flex-end; flex-wrap: wrap; margin: 8px 0; }
.tot__t { font-size: 1.05rem; }
.error { color: var(--danger, #c0392b); }
</style>
