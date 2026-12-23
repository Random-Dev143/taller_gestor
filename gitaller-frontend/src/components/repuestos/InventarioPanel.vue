<template>
  <section class="card inv">
    <!-- ═══ Lista de conteos ═══ -->
    <template v-if="!detalle">
      <div class="inv__barra">
        <h2 class="inv__h">Inventario físico</h2>
        <button class="btn btn-primary btn-sm" @click="nuevo = nuevo ? null : { nombre: '', alcance: 'todo', deposito_id: '', ubicacion_txt: '', ubicacion_id: null, categoria: '' }"><AppIcon name="plus" /> Nuevo conteo</button>
      </div>
      <p class="sub">Se cuenta con el lector (cada lectura suma una unidad) o a mano, se revisan las diferencias y recién entonces se aplican al stock. Nada cambia hasta que alguien aprueba.</p>

      <div v-if="nuevo" class="inv__nuevo">
        <label>Nombre <input v-model="nuevo.nombre" class="form-control" placeholder="Ej.: Inventario de fin de año" /></label>
        <label>Qué se cuenta
          <select v-model="nuevo.alcance" class="form-control">
            <option value="todo">Todo el catálogo activo</option><option value="deposito">Un depósito</option><option value="ubicacion">Una ubicación</option><option value="categoria">Una categoría</option>
          </select>
        </label>
        <label v-if="nuevo.alcance === 'deposito'">Depósito
          <select v-model="nuevo.deposito_id" class="form-control"><option value="">Elegí…</option><option v-for="d in depositos" :key="d.id" :value="d.id">{{ d.nombre }}</option></select>
        </label>
        <label v-if="nuevo.alcance === 'ubicacion'">Ubicación
          <input v-model="nuevo.ubicacion_txt" list="inv-ubicaciones" class="form-control" placeholder="A-3-2" @change="elegirUbicacion" />
          <datalist id="inv-ubicaciones"><option v-for="t in opcionesUbic" :key="t" :value="t" /></datalist>
        </label>
        <label v-if="nuevo.alcance === 'categoria'">Categoría <input v-model="nuevo.categoria" class="form-control" /></label>
        <button class="btn btn-success" :disabled="creando" @click="crear">Empezar a contar</button>
      </div>

      <p v-if="cargando" class="sub">Cargando…</p>
      <p v-else-if="!conteos.length" class="empty-state">Todavía no hay conteos.</p>
      <div v-else class="table-wrapper">
        <table>
          <thead><tr><th>#</th><th>Nombre</th><th>Alcance</th><th class="num">Contadas</th><th>Estado</th><th>Creado</th><th></th></tr></thead>
          <tbody>
            <tr v-for="c in conteos" :key="c.id">
              <td>{{ c.id }}</td><td><strong>{{ c.nombre }}</strong></td>
              <td class="sub">{{ alcanceTexto(c) }}</td>
              <td class="num">{{ c.contadas }} / {{ c.piezas }}</td>
              <td><span class="status-tag" :class="{ abierto: 'status-wait', aplicado: 'status-progress', cancelado: 'status-danger' }[c.estado]">{{ { abierto: 'Abierto', aplicado: 'Aplicado', cancelado: 'Cancelado' }[c.estado] }}</span></td>
              <td class="sub">{{ c.creado_por }}</td>
              <td class="inv__acc"><button class="btn btn-ghost btn-sm" @click="abrir(c.id)">{{ c.estado === 'abierto' ? 'Continuar' : 'Ver' }}</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <!-- ═══ Un conteo ═══ -->
    <template v-else>
      <div class="inv__barra">
        <div><button class="btn btn-ghost btn-sm" @click="volver">← Conteos</button> <strong>{{ detalle.nombre }}</strong> <span class="sub">· {{ alcanceTexto(detalle) }} · {{ detalle.estado }}</span></div>
        <div class="inv__resumen">
          <span class="inv__chip">Contadas <strong>{{ detalle.resumen.contadas }}/{{ detalle.resumen.total }}</strong></span>
          <span class="inv__chip" :class="{ 'inv__chip--dif': detalle.resumen.con_diferencia }">Con diferencia <strong>{{ detalle.resumen.con_diferencia }}</strong></span>
          <span class="inv__chip">Faltante <strong>{{ plata(detalle.resumen.valor_faltante) }}</strong></span>
          <span class="inv__chip">Sobrante <strong>{{ plata(detalle.resumen.valor_sobrante) }}</strong></span>
        </div>
      </div>

      <div v-if="abierto" class="inv__scan">
        <div class="search inv__scanin"><AppIcon name="search" /><input ref="entrada" v-model="codigo" class="form-control" placeholder="Escaneá o escribí un código y Enter…" autocomplete="off" @keydown.enter.prevent="contarCodigo" /></div>
        <div v-if="ultimo" class="inv__ultimo" :class="{ 'inv__ultimo--err': ultimo.error }">
          <template v-if="ultimo.error">{{ ultimo.error }}</template>
          <template v-else><strong>{{ ultimo.np }}</strong> {{ ultimo.descripcion }} → contadas <strong>{{ ultimo.contado }}</strong> <span class="sub">(sistema {{ ultimo.stock_sistema }})</span></template>
        </div>
      </div>

      <div class="inv__filtros">
        <button v-for="f in FILTROS" :key="f.v" class="btn btn-sm" :class="filtro === f.v ? 'btn-primary' : 'btn-outline'" @click="filtro = f.v; cargarDetalle()">{{ f.t }}</button>
        <input v-model="busca" class="form-control inv__busca" placeholder="Filtrar por NP o descripción…" @input="alBuscar" />
      </div>

      <div class="table-wrapper inv__tabla">
        <table>
          <thead><tr><th>NP</th><th>Descripción</th><th>Ubicación</th><th class="num">Sistema</th><th class="num">Contado</th><th class="num">Diferencia</th></tr></thead>
          <tbody>
            <tr v-for="it in detalle.items" :key="it.id">
              <td class="np"><strong>{{ it.np }}</strong></td>
              <td>{{ it.descripcion }}</td>
              <td class="sub">{{ it.ubicacion_fisica || '—' }}</td>
              <td class="num">{{ it.stock_sistema }}</td>
              <td class="num">
                <input v-if="abierto" :value="it.contado" class="form-control inv__cont" inputmode="decimal" placeholder="—" @keydown.enter.prevent="fijar(it, $event.target.value)" @blur="$event.target.value !== String(it.contado ?? '') && fijar(it, $event.target.value)" />
                <template v-else>{{ it.contado ?? '—' }}</template>
              </td>
              <td class="num" :class="it.diferencia > 0 ? 'inv__mas' : it.diferencia < 0 ? 'inv__menos' : ''">{{ it.diferencia === null ? '' : (it.diferencia > 0 ? '+' : '') + it.diferencia }}<div v-if="it.aplicado_cantidad" class="sub">ajustado {{ it.aplicado_cantidad }}</div></td>
            </tr>
            <tr v-if="!detalle.items.length"><td colspan="6" class="empty-state">No hay piezas para mostrar con este filtro.</td></tr>
          </tbody>
        </table>
      </div>

      <div v-if="abierto" class="inv__final">
        <button class="btn btn-success" :disabled="!detalle.resumen.contadas" @click="confirmando = true">Revisar y aplicar al stock</button>
        <button class="btn btn-ghost" @click="cancelarConteo">Cancelar el conteo</button>
      </div>
      <p v-if="error" class="inv__error">{{ error }}</p>

      <div v-if="confirmando" class="modal-overlay" @click.self="confirmando = false">
        <div class="modal-content" style="max-width: 460px;">
          <button class="close-btn" @click="confirmando = false">&times;</button>
          <h2>Aplicar el conteo</h2>
          <p>Se ajustará el stock de <strong>{{ detalle.resumen.con_diferencia }}</strong> pieza(s) con diferencia (de {{ detalle.resumen.contadas }} contadas). Faltante {{ plata(detalle.resumen.valor_faltante) }}, sobrante {{ plata(detalle.resumen.valor_sobrante) }} a costo.</p>
          <p class="sub">{{ detalle.resumen.total - detalle.resumen.contadas }} pieza(s) sin contar no se tocan. Cada ajuste queda en el kardex como «Inventario físico #{{ detalle.id }}» a tu nombre.</p>
          <p v-if="!controlStock" class="inv__error">El control de stock está apagado en Configuración: no se puede aplicar.</p>
          <button class="btn btn-success w-100" :disabled="aplicando || !controlStock" @click="aplicar">Aplicar al stock</button>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useModulos } from '../../composables/useModulos'
import { useEscaner } from '../../composables/useEscaner'
import { analizarNumero } from '../../utils/numeros'

const { fetchJSON } = useApi()
const toast = useToast()
const { controlStock } = useModulos()

const FILTROS = [{ v: 'todas', t: 'Todas' }, { v: 'pendientes', t: 'Sin contar' }, { v: 'diferencias', t: 'Con diferencia' }]
const conteos = ref([]); const cargando = ref(false); const nuevo = ref(null); const creando = ref(false)
const depositos = ref([]); const ubicaciones = ref([]); const varios = ref(false)
const detalle = ref(null); const filtro = ref('todas'); const busca = ref(''); const codigo = ref(''); const ultimo = ref(null)
const error = ref(''); const confirmando = ref(false); const aplicando = ref(false); const entrada = ref(null)
let timer = null

const abierto = computed(() => detalle.value?.estado === 'abierto')
const plata = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n || 0)
const textoUbic = (u) => (varios.value ? `${u.deposito} · ${u.etiqueta}` : u.etiqueta)
const opcionesUbic = computed(() => ubicaciones.value.map(textoUbic))
const alcanceTexto = (c) => ({ todo: 'Todo el catálogo', deposito: `Depósito ${c.deposito || ''}`, ubicacion: `Ubicación ${c.ubicacion || ''}`, categoria: `Categoría ${c.categoria || ''}` }[c.alcance])

const cargar = async () => {
  cargando.value = true
  try { conteos.value = await fetchJSON('/repuestos/conteos') } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false }
}
const elegirUbicacion = () => {
  const t = (nuevo.value.ubicacion_txt || '').trim().toUpperCase()
  const u = ubicaciones.value.find((x) => textoUbic(x).toUpperCase() === t)
  nuevo.value.ubicacion_id = u ? u.id : null
}
const crear = async () => {
  const n = nuevo.value; error.value = ''
  creando.value = true
  try {
    const c = await fetchJSON('/repuestos/conteos', { method: 'POST', body: JSON.stringify({ nombre: n.nombre, alcance: n.alcance, deposito_id: n.deposito_id || undefined, ubicacion_id: n.ubicacion_id || undefined, categoria: n.categoria }) })
    nuevo.value = null; await cargar(); await abrir(c.id)
  } catch (e) { toast.error(errMsg(e)) } finally { creando.value = false }
}
const cargarDetalle = async () => {
  if (!detalle.value) return
  try { detalle.value = await fetchJSON(`/repuestos/conteos/${detalle.value.id}?filtro=${filtro.value}&q=${encodeURIComponent(busca.value.trim())}&limite=500`) } catch (e) { error.value = errMsg(e) }
}
const abrir = async (id) => {
  filtro.value = 'todas'; busca.value = ''; ultimo.value = null; error.value = ''
  detalle.value = { id }
  await cargarDetalle()
  await nextTick(); entrada.value?.focus()
}
const volver = () => { detalle.value = null; cargar() }
const alBuscar = () => { clearTimeout(timer); timer = setTimeout(cargarDetalle, 250) }

const contar = async (body) => {
  error.value = ''
  try {
    const r = await fetchJSON(`/repuestos/conteos/${detalle.value.id}/contar`, { method: 'POST', body: JSON.stringify(body) })
    ultimo.value = { ...r.item }
    detalle.value.resumen = r.resumen
    const f = detalle.value.items.find((x) => x.catalogo_id === r.item.catalogo_id)
    if (f) { f.contado = r.item.contado; f.stock_sistema = r.item.stock_sistema; f.diferencia = r.item.diferencia } else if (filtro.value === 'todas' && !busca.value) await cargarDetalle()
  } catch (e) { ultimo.value = { error: errMsg(e) } }
}
const contarCodigo = async () => { const c = codigo.value.trim(); codigo.value = ''; if (c) await contar({ codigo: c }) }
const fijar = async (it, texto) => {
  const t = String(texto ?? '').trim()
  if (t === '') return
  const v = analizarNumero(t).valor
  if (!(v >= 0)) { error.value = 'La cantidad no es un número válido.'; return }
  await contar({ catalogo_id: it.catalogo_id, cantidad: v, modo: 'fijar' })
}
const aplicar = async () => {
  aplicando.value = true
  try {
    const r = await fetchJSON(`/repuestos/conteos/${detalle.value.id}/aplicar`, { method: 'POST', body: JSON.stringify({}) })
    toast.success(`Conteo aplicado: ${r.ajustadas} ajuste(s) en el stock.`)
    confirmando.value = false; await cargarDetalle()
  } catch (e) { error.value = errMsg(e); confirmando.value = false } finally { aplicando.value = false }
}
const cancelarConteo = async () => {
  if (!window.confirm('¿Cancelar este conteo? No se toca el stock.')) return
  try { await fetchJSON(`/repuestos/conteos/${detalle.value.id}/cancelar`, { method: 'POST', body: JSON.stringify({}) }); toast.success('Conteo cancelado.'); volver() } catch (e) { error.value = errMsg(e) }
}

// El lector: cada lectura suma una unidad a la pieza (aunque el cursor esté en otro campo).
useEscaner((c) => { if (abierto.value && !confirmando.value) contar({ codigo: c }) }, { activo: computed(() => !!detalle.value && !confirmando.value) })

onMounted(async () => {
  cargar()
  try {
    const [est, ub] = await Promise.all([fetchJSON('/repuestos/estructura'), fetchJSON('/repuestos/ubicaciones?limite=5000')])
    depositos.value = est.depositos.filter((d) => d.activo); varios.value = depositos.value.length > 1; ubicaciones.value = ub
  } catch (e) { /* los selectores quedan vacíos */ }
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.inv__barra { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
.inv__h { margin: 0; font-size: 1.1rem; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 6px; }
.inv__nuevo { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; padding: 12px; border: 1px solid var(--border, #ddd); border-radius: 10px; margin-bottom: 12px; }
.inv__nuevo label { display: grid; gap: 2px; font-size: .8rem; flex: 1 1 180px; }
.inv__resumen { display: flex; gap: 8px; flex-wrap: wrap; }
.inv__chip { padding: 3px 10px; border-radius: 999px; background: var(--chip-bg); font-size: .85rem; }
.inv__chip--dif { outline: 1px solid var(--status-warn-text, #a15c00); }
.inv__scan { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; margin: 10px 0; }
.inv__scanin { flex: 1 1 300px; }
.inv__ultimo { flex: 2 1 320px; padding: 8px 12px; border-radius: 8px; background: var(--chip-bg); }
.inv__ultimo--err { color: var(--danger-solid); }
.inv__filtros { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.inv__busca { flex: 1 1 200px; max-width: 320px; }
.inv__tabla { max-height: 50vh; overflow: auto; }
.inv__cont { width: 90px; text-align: right; }
.inv__mas { color: var(--success-solid); font-weight: 650; }
.inv__menos { color: var(--danger-solid); font-weight: 650; }
.inv__final { display: flex; gap: 8px; margin-top: 12px; }
.inv__error { color: var(--danger-solid); font-size: .9rem; }
.inv__acc { text-align: right; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.np { font-variant-numeric: tabular-nums; }
</style>
