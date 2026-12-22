<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content cmp">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>{{ compra ? 'Editar compra' : 'Nueva compra' }} <small class="sub">· OT {{ ot }}</small></h2>
      <p class="sub">Un cargo directo es una compra que hizo el taller para esta OT. Todos los importes van <strong>sin IVA</strong>.</p>

      <form @submit.prevent="guardar">
        <div class="grid">
          <label class="campo g2">Tipo de cargo *
            <select v-model="f.categoria" class="form-control" required>
              <option v-for="(n, k) in CATEGORIAS" :key="k" :value="k">{{ n }}</option>
            </select>
          </label>
          <label v-if="esGarantiaOt" class="campo g4 gar"><span><input v-model="f.es_garantia" type="checkbox" :disabled="!tieneClaim && !f.es_garantia" /> <strong>Es garantía</strong> — se carga como garantía y va al claim (no se le factura al cliente)<template v-if="!tieneClaim"> · primero asigná el número de claim a la OT</template></span></label>
          <label class="campo g2">Descripción {{ f.categoria === 'otros' ? '*' : '' }}
            <input v-model="f.descripcion" class="form-control" maxlength="300" :required="f.categoria === 'otros'" :placeholder="f.categoria === 'otros' ? 'De qué se trata (obligatorio en Otros)' : 'Opcional'" />
          </label>

          <div class="campo g2 busca">
            <label for="cmp-prov">Empresa / proveedor *</label>
            <input id="cmp-prov" v-model="f.proveedor_nombre" class="form-control" required maxlength="120" autocomplete="off" @input="buscarProveedor" @blur="cerrar" />
            <ul v-if="sugeridos.length" class="busca__lista">
              <li v-for="(p, i) in sugeridos" :key="i"><button type="button" class="busca__it" @mousedown.prevent="elegir(p)"><strong>{{ p.proveedor_nombre }}</strong><span class="sub"> {{ p.proveedor_cuit }} {{ p.lugar_compra ? '· ' + p.lugar_compra : '' }}</span></button></li>
            </ul>
          </div>
          <label class="campo">CUIT de la empresa<input v-model="f.proveedor_cuit" class="form-control" placeholder="30-12345678-9" /></label>
          <label class="campo">Dónde se compró<input v-model="f.lugar_compra" class="form-control" maxlength="120" placeholder="Local, ciudad, web…" /></label>
          <label class="campo">Comprobante <small class="sub">(opcional)</small><input v-model="f.comprobante" class="form-control" maxlength="60" placeholder="Factura o remito" /></label>
        </div>

        <h4 class="sub-t">Ítems de la compra</h4>
        <div class="items">
          <div class="items__cab"><span>Cant.</span><span>Detalle</span><span>Precio de compra $ <small>(lo que costó)</small></span><span>Precio de venta $ <small>(lo que paga el cliente)</small></span><span class="r">Venta</span><span></span></div>
          <div v-for="(it, i) in f.items" :key="i" class="items__fila">
            <input v-model="it.cantidad" class="form-control" inputmode="decimal" :aria-label="`Cantidad del ítem ${i + 1}`" />
            <input v-model="it.detalle" class="form-control" maxlength="200" :aria-label="`Detalle del ítem ${i + 1}`" />
            <input v-model="it.costo_unitario" class="form-control" inputmode="decimal" :aria-label="`Precio de compra unitario del ítem ${i + 1}`" />
            <input v-model="it.venta_unitario" class="form-control" inputmode="decimal" :aria-label="`Precio de venta unitario del ítem ${i + 1}`" />
            <span class="r num">{{ moneda(n(it.cantidad) * n(it.venta_unitario)) }}</span>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="f.items.length === 1" :aria-label="`Quitar ítem ${i + 1}`" @click="f.items.splice(i, 1)">✕</button>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" @click="agregar">+ Agregar ítem</button>
        <p class="sub">Los precios son por unidad; el importe de cada ítem es cantidad × precio.</p>

        <div class="tot">
          <span>Costo <strong>{{ moneda(totales.costo) }}</strong></span>
          <span>Venta <strong>{{ moneda(totales.venta) }}</strong></span>
          <span>Margen <strong>{{ moneda(totales.venta - totales.costo) }}</strong></span>
        </div>
        <p v-if="error" class="error">{{ error }}</p>
        <button class="btn btn-primary w-100" :disabled="enviando">{{ compra ? 'Guardar cambios' : 'Cargar compra' }}</button>
      </form>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useApi } from '../../composables/useApi'
import { errMsg } from '../../composables/useToast'

const props = defineProps({ ot: { type: String, required: true }, compra: { type: Object, default: null }, categorias: { type: Object, required: true }, tieneClaim: { type: Boolean, default: false }, esGarantiaOt: { type: Boolean, default: false } })
const emit = defineEmits(['close', 'guardado'])
const { fetchJSON } = useApi()
const CATEGORIAS = props.categorias

const n = (v) => Number(String(v ?? '').replace(',', '.')) || 0
const moneda = (v) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(Number(v) || 0)
const itemVacio = () => ({ cantidad: '1', detalle: '', costo_unitario: '', venta_unitario: '' })
const c = props.compra
const f = ref(c
  ? { es_garantia: !!c.es_garantia, categoria: c.categoria, descripcion: c.descripcion || '', proveedor_nombre: c.proveedor_nombre, proveedor_cuit: c.proveedor_cuit || '', lugar_compra: c.lugar_compra || '', comprobante: c.comprobante || '',
      items: c.items.map(i => ({ cantidad: String(i.cantidad), detalle: i.detalle, costo_unitario: String(i.costo_unitario), venta_unitario: String(i.venta_unitario) })) }
  : { es_garantia: props.esGarantiaOt && props.tieneClaim, categoria: 'repuesto_directo', descripcion: '', proveedor_nombre: '', proveedor_cuit: '', lugar_compra: '', comprobante: '', items: [itemVacio()] })
const error = ref(''), enviando = ref(false), sugeridos = ref([])
const agregar = () => f.value.items.push(itemVacio())
const totales = computed(() => f.value.items.reduce((t, i) => ({ costo: t.costo + n(i.cantidad) * n(i.costo_unitario), venta: t.venta + n(i.cantidad) * n(i.venta_unitario) }), { costo: 0, venta: 0 }))

let tb = null
const buscarProveedor = () => {
  clearTimeout(tb)
  if (f.value.proveedor_nombre.trim().length < 2) { sugeridos.value = []; return }
  tb = setTimeout(async () => { try { sugeridos.value = await fetchJSON(`/tablero/compras/proveedores?q=${encodeURIComponent(f.value.proveedor_nombre.trim())}`) } catch { sugeridos.value = [] } }, 250)
}
const cerrar = () => { clearTimeout(tb); setTimeout(() => { sugeridos.value = [] }, 150) }
const elegir = (p) => { Object.assign(f.value, { proveedor_nombre: p.proveedor_nombre, proveedor_cuit: p.proveedor_cuit || f.value.proveedor_cuit, lugar_compra: p.lugar_compra || f.value.lugar_compra }); sugeridos.value = [] }

const guardar = async () => {
  error.value = ''; enviando.value = true
  try {
    const body = { ...f.value, items: f.value.items.map(i => ({ cantidad: n(i.cantidad), detalle: i.detalle, costo_unitario: n(i.costo_unitario), venta_unitario: n(i.venta_unitario) })) }
    if (props.compra) await fetchJSON(`/tablero/compras/${props.compra.id}`, { method: 'PUT', body: JSON.stringify(body) })
    else await fetchJSON(`/tablero/facturas/${encodeURIComponent(props.ot)}/compras`, { method: 'POST', body: JSON.stringify(body) })
    emit('guardado')
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
</script>

<style scoped>
.cmp { max-width: 900px; width: 96%; max-height: 92vh; overflow-y: auto; }
.grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 12px; }
.g2 { grid-column: span 2; }
.g4 { grid-column: span 4; }
.gar { background: var(--status-warn-bg); color: var(--status-warn-text); padding: 6px 10px; border-radius: 8px; }
.campo { display: flex; flex-direction: column; gap: 3px; font-size: .85rem; }
.busca { position: relative; }
.busca__lista { position: absolute; top: 100%; left: 0; right: 0; z-index: 20; margin: 2px 0 0; padding: 4px; list-style: none; background: var(--surface); border: 1px solid var(--border-soft); border-radius: 8px; box-shadow: 0 6px 18px rgba(0,0,0,.18); }
.busca__it { display: block; width: 100%; text-align: left; background: none; border: 0; color: inherit; cursor: pointer; padding: 6px; border-radius: 6px; font: inherit; }
.busca__it:hover { background: var(--chip-bg); }
.sub-t { margin: 14px 0 6px; }
.items__cab, .items__fila { display: grid; grid-template-columns: 70px 1fr 150px 150px 110px 34px; gap: 6px; align-items: center; margin-bottom: 4px; }
.items__cab { font-size: .75rem; color: var(--muted); }
.r { text-align: right; }
.tot { display: flex; gap: 18px; justify-content: flex-end; flex-wrap: wrap; margin: 12px 0; }
.error { color: var(--danger, #c0392b); }
@media (max-width: 720px) { .grid { grid-template-columns: 1fr; } .g2 { grid-column: auto; } .items__cab { display: none; } .items__fila { grid-template-columns: 1fr 1fr; } }
</style>
