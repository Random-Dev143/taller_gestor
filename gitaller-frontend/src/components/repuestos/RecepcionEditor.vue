<template>
  <div class="modal-overlay" @click.self="cerrar">
    <div class="modal-content modal-large re">
      <button class="close-btn" @click="cerrar">&times;</button>
      <h2>{{ titulo }}</h2>

      <p v-if="cargando" class="sub">Cargando…</p>
      <template v-else>
        <!-- Cabecera -->
        <div class="re__cab">
          <label class="re__prov">Proveedor
            <input v-model="form.proveedor_nombre" list="re-proveedores" class="form-control" :disabled="!editable" autocomplete="off" @change="alElegirProveedor" />
            <datalist id="re-proveedores"><option v-for="p in proveedores" :key="p.id" :value="p.nombre" /></datalist>
          </label>
          <label>Comprobante
            <select v-model="form.tipo_comprobante" class="form-control" :disabled="!editable"><option value="remito">Remito</option><option value="factura">Factura</option><option value="otro">Otro</option></select>
          </label>
          <label>Número <input v-model="form.numero_comprobante" class="form-control" :disabled="!editable" placeholder="0001-00001234" /></label>
          <label>Fecha del comprobante <input v-model="form.fecha_comprobante" type="date" class="form-control" :disabled="!editable" /></label>
          <label>Llegó el <input v-model="form.fecha_recepcion" type="date" class="form-control" :disabled="!editable" /></label>
          <label>Números del comprobante
            <select :value="formato" class="form-control" :disabled="!editable" @change="cambiarFormato($event.target.value)">
              <option value="auto">Automático</option>
              <option value="coma">1.234,56 (coma decimal)</option>
              <option value="punto">1,234.56 (punto decimal)</option>
            </select>
          </label>
        </div>
        <label v-if="editable && formatoCambiado && proveedorActual" class="re__recordar"><input type="checkbox" v-model="recordarFormato" /> Recordar este formato para {{ proveedorActual.nombre }}</label>

        <!-- Cargar ítems -->
        <div v-if="editable" class="re__agregar">
          <div class="search re__scan">
            <AppIcon name="search" />
            <input ref="entrada" v-model="codigo" class="form-control" placeholder="Escaneá o escribí un código / NP y Enter" autocomplete="off" @keydown.enter.prevent="agregarPorCodigo" />
          </div>
          <BuscadorRepuestos class="re__bus" placeholder="O buscá por descripción…" @elegir="agregarPieza" />
          <button type="button" class="btn btn-outline btn-sm" @click="agregarVacia">+ Línea en blanco</button>
        </div>

        <div class="table-wrapper re__tabla">
          <table>
            <thead><tr><th>NP</th><th>Descripción</th><th class="num">Cantidad</th><th class="num">Costo unit. $</th><th class="num">Subtotal</th><th>Ubicación</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(it, i) in form.items" :key="it.key" :class="{ 're__nueva': !it.catalogo_id }">
                <td class="re__np">
                  <input v-model="it.np_texto" class="form-control" :disabled="!editable || !!it.catalogo_id" placeholder="NP" @change="resolverFila(it)" />
                  <div v-if="it.catalogo_id" class="ok">✔ en catálogo</div>
                  <label v-else-if="editable" class="re__crear"><input type="checkbox" v-model="it.crear_pieza" /> Crear la pieza nueva</label>
                </td>
                <td><input v-model="it.descripcion" class="form-control" :disabled="!editable" placeholder="Descripción" /></td>
                <td class="num"><input v-model="it.cantidad" class="form-control re__n" inputmode="decimal" :disabled="!editable" :class="{ 're__mal': malNumero(it.cantidad) }" /></td>
                <td class="num"><input v-model="it.costo" class="form-control re__n" inputmode="decimal" :disabled="!editable" :class="{ 're__mal': malNumero(it.costo, true) }" :title="ambiguoNumero(it.costo) ? 'Número ambiguo: se leyó como ' + leido(it.costo) + '. Elegí el formato del proveedor para evitar dudas.' : ''" />
                  <span v-if="ambiguoNumero(it.costo)" class="re__amb" title="Revisá este número">⚠</span></td>
                <td class="num">{{ moneda2(subtotal(it)) }}</td>
                <td>
                  <input :value="it.ubicacion_txt" list="re-ubicaciones" class="form-control" :disabled="!editable" placeholder="A-3-2" @change="elegirUbicacion(it, $event.target.value)" />
                </td>
                <td><button v-if="editable" class="btn btn-ghost btn-sm" title="Quitar la línea" @click="form.items.splice(i, 1)">✕</button></td>
              </tr>
              <tr v-if="!form.items.length"><td colspan="7" class="empty-state">Todavía no hay ítems. Escaneá un código o buscá una pieza.</td></tr>
            </tbody>
            <tfoot v-if="form.items.length"><tr><td colspan="4" class="num"><strong>Total sin IVA</strong></td><td class="num"><strong>{{ moneda2(total) }}</strong></td><td colspan="2"></td></tr></tfoot>
          </table>
          <datalist id="re-ubicaciones"><option v-for="t in opcionesUbic" :key="t" :value="t" /></datalist>
        </div>

        <label class="re__obs">Observaciones <input v-model="form.observaciones" class="form-control" :disabled="!editable" /></label>

        <p v-if="!controlStock && editable" class="re__aviso">El control de stock está apagado (Configuración → Módulos): se puede guardar el borrador, pero para ingresarlo al stock hay que encenderlo.</p>
        <p v-if="duplicada" class="re__aviso">Ya hay otra recepción de este proveedor con el mismo comprobante (#{{ duplicada }}). <button class="btn btn-outline btn-sm" @click="forzar = true; duplicada = null">Es otra, cargarla igual</button></p>
        <p v-if="error" class="re__error">{{ error }}</p>

        <div class="re__acc">
          <template v-if="editable">
            <button class="btn btn-outline" :disabled="enviando" @click="guardar(false)">Guardar borrador</button>
            <button class="btn btn-success" :disabled="enviando || !controlStock || !form.items.length" @click="guardar(true)">Confirmar e ingresar al stock</button>
            <button v-if="form.id" class="btn btn-ghost" :disabled="enviando" @click="anulando = true">Anular borrador</button>
          </template>
          <template v-else>
            <span class="status-tag" :class="form.estado === 'confirmada' ? 'status-progress' : 'status-danger'">{{ form.estado === 'confirmada' ? 'Confirmada' : 'Anulada' }}</span>
            <button v-if="form.estado === 'confirmada'" class="btn btn-primary" @click="verEtiquetas = true">Imprimir etiquetas</button>
            <button v-if="form.estado === 'confirmada'" class="btn btn-ghost" @click="anulando = true">Anular recepción</button>
          </template>
        </div>
        <div v-if="anulando" class="re__anular">
          <input v-model="motivo" class="form-control" :placeholder="form.estado === 'confirmada' ? 'Motivo (obligatorio): ej. se cargó dos veces' : 'Motivo (opcional)'" />
          <button class="btn btn-danger btn-sm" :disabled="enviando" @click="anular">Confirmar anulación</button>
          <button class="btn btn-ghost btn-sm" @click="anulando = false">Cancelar</button>
        </div>
        <p v-if="form.estado === 'confirmada'" class="sub">Confirmada por {{ form.confirmada_por }}. Si ya salió stock de estos lotes no se puede anular: se corrige con un ajuste.</p>
      </template>
    </div>
    <EtiquetasModal v-if="verEtiquetas" :items="itemsEtiquetas" titulo="Etiquetas de lo recibido" @close="verEtiquetas = false" />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useModulos } from '../../composables/useModulos'
import { useEscaner } from '../../composables/useEscaner'
import { analizarNumero } from '../../utils/numeros'
import { itemDePieza } from '../../utils/etiquetas'
import BuscadorRepuestos from '../common/BuscadorRepuestos.vue'
import EtiquetasModal from './EtiquetasModal.vue'

const props = defineProps({ id: { type: Number, default: null }, inicial: { type: Object, default: null } })
const emit = defineEmits(['close', 'hecho'])
const { fetchJSON } = useApi()
const toast = useToast()
const { controlStock } = useModulos()

const cargando = ref(true); const enviando = ref(false); const error = ref('')
const proveedores = ref([]); const ubicaciones = ref([]); const varios = ref(false)
const formato = ref('auto'); const formatoOriginal = ref('auto'); const recordarFormato = ref(true)
const duplicada = ref(null); const forzar = ref(false)
const anulando = ref(false); const motivo = ref(''); const verEtiquetas = ref(false)
const codigo = ref(''); const entrada = ref(null)
let clave = 0
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

const form = reactive({ id: null, estado: 'borrador', proveedor_nombre: '', proveedor_id: null, tipo_comprobante: 'remito', numero_comprobante: '', fecha_comprobante: '', fecha_recepcion: hoy(), observaciones: '', confirmada_por: '', items: [] })
const editable = computed(() => form.estado === 'borrador')
const titulo = computed(() => (form.id ? `Recepción #${form.id}` : 'Nueva recepción de mercadería'))
const proveedorActual = computed(() => proveedores.value.find((p) => p.nombre.toLowerCase() === form.proveedor_nombre.trim().toLowerCase()) || null)
const formatoCambiado = computed(() => !!proveedorActual.value && formato.value !== (proveedorActual.value.formato_decimal || 'auto'))

const textoUbic = (u) => (varios.value ? `${u.deposito} · ${u.etiqueta}` : u.etiqueta)
const opcionesUbic = computed(() => ubicaciones.value.map(textoUbic))

// ── Números según el formato del proveedor ──
const aNum = (t) => analizarNumero(t, formato.value)
const malNumero = (t, vacioOk = false) => (vacioOk && String(t ?? '').trim() === '') ? false : Number.isNaN(aNum(t).valor)
const ambiguoNumero = (t) => aNum(t).ambiguo
const leido = (t) => aNum(t).valor
const verNum = (n, fmt) => { if (n === null || n === undefined || n === '') return ''; const s = String(n); return fmt === 'punto' ? s : s.replace('.', ',') }
const subtotal = (it) => { const c = aNum(it.cantidad).valor, p = aNum(it.costo).valor; return Number.isFinite(c) && Number.isFinite(p) ? c * p : 0 }
const total = computed(() => form.items.reduce((s, it) => s + subtotal(it), 0))
const moneda2 = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(n || 0)
const cambiarFormato = (nuevo) => {
  const viejo = formato.value
  for (const it of form.items) for (const k of ['cantidad', 'costo']) {
    const v = analizarNumero(it[k], viejo).valor
    if (Number.isFinite(v)) it[k] = verNum(v, nuevo)
  }
  formato.value = nuevo
}
const alElegirProveedor = () => {
  const p = proveedorActual.value
  if (p) { form.proveedor_id = p.id; if (editable.value && !form.items.length) { formato.value = p.formato_decimal || 'auto'; formatoOriginal.value = formato.value } } else form.proveedor_id = null
}

// ── Ítems ──
const filaNueva = (x = {}) => ({ key: ++clave, catalogo_id: null, np_texto: '', descripcion: '', cantidad: '1', costo: '', ubicacion_id: null, ubicacion_txt: '', crear_pieza: false, ...x })
const agregarVacia = () => form.items.push(filaNueva({ crear_pieza: true }))
const agregarPieza = (p) => {
  const ya = form.items.find((x) => x.catalogo_id === p.id)
  if (ya) { const c = aNum(ya.cantidad).valor; ya.cantidad = verNum((Number.isFinite(c) ? c : 0) + 1, formato.value === 'punto' ? 'punto' : 'coma'); return }
  form.items.push(filaNueva({ catalogo_id: p.id, np_texto: p.np, descripcion: p.descripcion, costo: verNum(p.costo_actual || '', formato.value) }))
}
const agregarPorCodigo = async () => {
  const c = codigo.value.trim(); codigo.value = ''
  if (!c) return
  await procesarCodigo(c)
}
const procesarCodigo = async (c) => {
  try {
    const r = await fetchJSON(`/repuestos/escaneo?codigo=${encodeURIComponent(c)}`)
    if (r.tipo === 'pieza') agregarPieza(r.pieza)
    else if (r.tipo === 'ubicacion') toast.info(`Ubicación ${r.ubicacion.etiqueta}: escaneá las piezas y elegí la ubicación en la línea.`)
    else form.items.push(filaNueva({ np_texto: c, crear_pieza: true }))
  } catch (e) { toast.error(errMsg(e)) }
}
const resolverFila = async (it) => {
  const t = it.np_texto.trim()
  if (!t || it.catalogo_id) return
  try {
    const r = await fetchJSON(`/repuestos/escaneo?codigo=${encodeURIComponent(t)}`)
    if (r.tipo === 'pieza') { it.catalogo_id = r.pieza.id; it.np_texto = r.pieza.np; it.crear_pieza = false; if (!it.descripcion) it.descripcion = r.pieza.descripcion; if (!it.costo) it.costo = verNum(r.pieza.costo_actual || '', formato.value) }
  } catch (e) { /* si no se pudo, queda como pieza nueva */ }
}
const elegirUbicacion = (it, t) => {
  const v = String(t || '').trim().toUpperCase()
  if (!v) { it.ubicacion_id = null; it.ubicacion_txt = ''; return }
  const u = ubicaciones.value.find((x) => textoUbic(x).toUpperCase() === v) || (varios.value ? null : ubicaciones.value.find((x) => x.etiqueta.toUpperCase() === v))
  if (u) { it.ubicacion_id = u.id; it.ubicacion_txt = textoUbic(u) } else { it.ubicacion_id = null; it.ubicacion_txt = ''; toast.error('Esa ubicación no existe: elegila de la lista.') }
}

// El lector, mientras el editor está abierto y editable: cada lectura suma una unidad (o agrega la pieza).
useEscaner((c) => { if (editable.value && !cargando.value) procesarCodigo(c) }, { activo: computed(() => editable.value) })

// ── Guardar / confirmar / anular ──
const cuerpo = () => {
  const items = []
  for (const [i, it] of form.items.entries()) {
    const cant = aNum(it.cantidad).valor
    if (!(cant > 0)) throw new Error(`Línea ${i + 1}: la cantidad no es un número válido.`)
    const costoTxt = String(it.costo ?? '').trim()
    const costo = costoTxt === '' ? 0 : aNum(costoTxt).valor
    if (Number.isNaN(costo) || costo < 0) throw new Error(`Línea ${i + 1}: el costo no es un número válido.`)
    items.push({ catalogo_id: it.catalogo_id, np_texto: it.np_texto, descripcion: it.descripcion, cantidad: cant, costo_unitario: costo, ubicacion_id: it.ubicacion_id, crear_pieza: !it.catalogo_id && it.crear_pieza })
  }
  return { proveedor_id: form.proveedor_id, proveedor_nombre: form.proveedor_nombre, tipo_comprobante: form.tipo_comprobante, numero_comprobante: form.numero_comprobante,
    fecha_comprobante: form.fecha_comprobante || null, fecha_recepcion: form.fecha_recepcion || undefined, observaciones: form.observaciones, items, forzar: forzar.value }
}
const guardar = async (confirmar) => {
  error.value = ''; duplicada.value = null
  let body
  try { body = cuerpo() } catch (e) { error.value = e.message; return }
  enviando.value = true
  try {
    let r = await fetchJSON(form.id ? `/repuestos/recepciones/${form.id}` : '/repuestos/recepciones', { method: form.id ? 'PUT' : 'POST', body: JSON.stringify(body) })
    form.id = r.id
    if (recordarFormato.value && formatoCambiado.value && proveedorActual.value) {
      await fetchJSON(`/repuestos/proveedores/${proveedorActual.value.id}`, { method: 'PUT', body: JSON.stringify({ formato_decimal: formato.value }) }).catch(() => {})
    }
    if (confirmar) {
      r = await fetchJSON(`/repuestos/recepciones/${r.id}/confirmar`, { method: 'POST', body: JSON.stringify({ forzar: forzar.value }) })
      toast.success('Mercadería ingresada al stock.')
      llenar(r)
      verEtiquetas.value = true
      emit('hecho')
    } else { toast.success('Borrador guardado.'); emit('hecho'); llenar(r) }
  } catch (e) {
    if (e && e.duplicada) duplicada.value = e.duplicada
    error.value = errMsg(e)
  } finally { enviando.value = false }
}
const anular = async () => {
  error.value = ''; enviando.value = true
  try {
    const r = await fetchJSON(`/repuestos/recepciones/${form.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo: motivo.value }) })
    toast.success('Recepción anulada.'); llenar(r); anulando.value = false; emit('hecho')
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}
const cerrar = () => emit('close')

const itemsEtiquetas = computed(() => form.items.filter((it) => it.catalogo_id).map((it) => ({ ...itemDePieza({ np: it.np_texto, descripcion: it.descripcion, ubicacion_fisica: it.ubicacion_txt }), copias: Math.max(1, Math.round(aNum(it.cantidad).valor) || 1) })))

const llenar = (r) => {
  Object.assign(form, { id: r.id, estado: r.estado, proveedor_nombre: r.proveedor_nombre, proveedor_id: r.proveedor_id, tipo_comprobante: r.tipo_comprobante, numero_comprobante: r.numero_comprobante || '',
    fecha_comprobante: r.fecha_comprobante || '', fecha_recepcion: r.fecha_recepcion, observaciones: r.observaciones || '', confirmada_por: r.confirmada_por || '' })
  form.items = (r.items || []).map((x) => filaNueva({ catalogo_id: x.catalogo_id, np_texto: x.np || x.np_texto, descripcion: x.descripcion || x.pieza_descripcion, cantidad: verNum(x.cantidad, formato.value), costo: x.costo_unitario ? verNum(x.costo_unitario, formato.value) : '', ubicacion_id: x.ubicacion_id, ubicacion_txt: x.ubicacion || '', crear_pieza: !!x.crear_pieza }))
}

onMounted(async () => {
  try {
    const [pr, ub, est] = await Promise.all([fetchJSON('/repuestos/proveedores'), fetchJSON('/repuestos/ubicaciones?limite=5000'), fetchJSON('/repuestos/estructura')])
    proveedores.value = pr; ubicaciones.value = ub; varios.value = est.depositos.filter((d) => d.activo).length > 1
    if (props.id) {
      const r = await fetchJSON(`/repuestos/recepciones/${props.id}`)
      const p = pr.find((x) => x.id === r.proveedor_id)
      if (p) { formato.value = p.formato_decimal || 'auto'; formatoOriginal.value = formato.value }
      llenar(r)
    }
  } catch (e) { error.value = errMsg(e) } finally { cargando.value = false }
})
</script>

<style scoped>
.re__cab { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 8px; }
.re__cab label { display: grid; gap: 2px; font-size: .8rem; color: var(--text-soft); }
.re__prov { grid-column: span 2; }
.re__recordar { font-size: .85rem; display: block; margin-bottom: 8px; }
.re__agregar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 10px 0; }
.re__scan { flex: 1 1 260px; }
.re__bus { flex: 1 1 260px; }
.re__tabla { max-height: 44vh; overflow: auto; }
.re__np { min-width: 150px; }
.re__n { width: 96px; text-align: right; }
.re__mal { border-color: var(--danger-solid) !important; }
.re__amb { color: var(--status-warn-text, #a15c00); margin-left: 4px; cursor: help; }
.re__crear { font-size: .75rem; display: block; margin-top: 2px; }
.re__nueva td { background: color-mix(in srgb, var(--status-warn-text, #a15c00) 6%, transparent); }
.ok { color: var(--success-solid); font-size: .75rem; }
.re__obs { display: grid; gap: 2px; font-size: .8rem; margin-top: 10px; }
.re__aviso { color: var(--status-warn-text, #a15c00); font-size: .88rem; }
.re__error { color: var(--danger-solid); font-size: .9rem; }
.re__acc { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; align-items: center; }
.re__anular { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
.re__anular .form-control { flex: 1 1 260px; }
.sub { font-size: .82rem; color: var(--muted); margin: 6px 0 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
