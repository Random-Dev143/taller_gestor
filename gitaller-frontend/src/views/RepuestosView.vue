<template>
  <div class="rv">
    <header class="rv__cab">
      <div>
        <h1>Repuestos</h1>
        <p v-if="conConfirmacion" class="sub">Los asesores y el jefe de taller piden las piezas a medida que se usan; acá repuestos las entrega<template v-if="controlStock"> y se descuenta el stock</template>.</p>
        <p v-else class="sub">El catálogo se va armando de a poco: las piezas se cargan la primera vez que se usan y después se buscan por código o palabra clave.</p>
      </div>
      <div class="rv__tabs" role="tablist">
        <button v-if="puedeConfirmar && conConfirmacion" role="tab" :aria-selected="tab === 'pedidos'" :class="{ on: tab === 'pedidos' }" @click="tab = 'pedidos'">
          Pedidos <span v-if="pendientes.length" class="rv__n">{{ pendientes.length }}</span>
        </button>
        <button role="tab" :aria-selected="tab === 'catalogo'" :class="{ on: tab === 'catalogo' }" @click="tab = 'catalogo'">Catálogo y stock</button>
        <button v-if="puedeGestionar && controlStock" role="tab" :aria-selected="tab === 'recepcion'" :class="{ on: tab === 'recepcion' }" @click="tab = 'recepcion'">Recepción</button>
        <button v-if="puedeGestionar && controlStock" role="tab" :aria-selected="tab === 'inventario'" :class="{ on: tab === 'inventario' }" @click="tab = 'inventario'">Inventario</button>
        <button v-if="puedeGestionar && controlStock" role="tab" :aria-selected="tab === 'reportes'" :class="{ on: tab === 'reportes' }" @click="tab = 'reportes'">Reportes</button>
        <button v-if="puedeGestionar" role="tab" :aria-selected="tab === 'ubicaciones'" :class="{ on: tab === 'ubicaciones' }" @click="tab = 'ubicaciones'">Ubicaciones y etiquetas</button>
      </div>
    </header>

    <section v-if="!repuestosActivo" class="card"><p class="empty-state">El módulo de repuestos está desactivado. Se enciende en Configuración → Módulos y tiempos.</p></section>

    <!-- ═══ Cola de pedidos ═══ -->
    <section v-else-if="tab === 'pedidos' && conConfirmacion" class="card">
      <p v-if="cargandoPedidos" class="sub">Cargando…</p>
      <p v-else-if="!pendientes.length" class="empty-state">No hay pedidos pendientes. 🎉</p>
      <div v-else class="table-wrapper">
        <div class="rv__export"><BotonExportar titulo="Pedidos de repuestos pendientes" :columnas="colsPedidos" :filas="pendientes" /></div>
        <table>
          <thead><tr><th>OT</th><th>Unidad</th><th>Pieza</th><th class="num">Falta</th><th v-if="controlStock" class="num">Stock</th><th>Pidió</th><th></th></tr></thead>
          <tbody>
            <tr v-for="c in pendientes" :key="c.id">
              <td><router-link :to="{ path: '/ordenes', query: { q: c.ot } }"><strong>{{ c.ot }}</strong></router-link><span v-if="c.es_garantia" class="etiqueta">Garantía</span></td>
              <td><span class="patente">{{ c.patente }}</span> <span class="sub" :title="$unidadCompleta(c.unidad)">{{ $modelo(c.unidad) }}</span></td>
              <td>
                <strong v-if="c.np_referencia" class="np">{{ c.np_referencia }}</strong> {{ c.descripcion_cargo }}
                <div v-if="c.ubicacion_fisica" class="sub">📍 {{ c.ubicacion_fisica }}</div>
                <div v-if="c.nota" class="sub">«{{ c.nota }}»</div>
                <span v-if="c.estado === 'parcial'" class="status-tag status-warn">Entrega parcial</span>
                <span v-if="sinCodigo(c)" class="status-tag status-warn" title="Lo pidieron escrito a mano: falta elegir la pieza del catálogo">Sin código</span>
              </td>
              <td class="num">{{ faltante(c) }}</td>
              <td v-if="controlStock" class="num" :class="hayStockPara(c) ? '' : 'rv__sin'">{{ c.tipo_cargo === 'Catalogo' ? c.stock_actual : '—' }}</td>
              <td class="sub">{{ c.solicitado_por }}<br />{{ fechaHora(c.fecha_cargo) }}</td>
              <td class="rv__acc">
                <button v-if="sinCodigo(c)" class="btn btn-primary btn-sm" @click="abrir('codigo', c)">Poner código</button>
                <button v-else class="btn btn-success btn-sm" @click="abrir('confirmar', c)">Entregar</button>
                <button class="btn btn-secondary btn-sm" @click="abrir('rechazar', c)">Rechazar</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <RecepcionesPanel v-else-if="tab === 'recepcion' && puedeGestionar && controlStock" />
    <InventarioPanel v-else-if="tab === 'inventario' && puedeGestionar && controlStock" />
    <ReportesPanel v-else-if="tab === 'reportes' && puedeGestionar && controlStock" />
    <UbicacionesConfig v-else-if="tab === 'ubicaciones' && puedeGestionar" />

    <!-- ═══ Catálogo y stock ═══ -->
    <section v-else class="card">
      <div class="rv__barra">
        <div class="search rv__buscar">
          <AppIcon name="search" />
          <input v-model="q" class="form-control" placeholder="Buscar por código (NP) o palabra clave…" @input="alBuscar" />
        </div>
        <label v-if="controlStock" class="rv__check"><input type="checkbox" v-model="soloStock" @change="buscarCatalogo" /> Solo con stock</label>
        <button v-if="controlStock && bajos.length" class="btn btn-outline btn-sm" @click="verBajos">⚠ {{ bajos.length }} con stock bajo</button>
        <BotonExportar :titulo="modoBajos ? 'Repuestos con stock bajo' : 'Catálogo de repuestos'" :subtitulo="q.trim() ? `Búsqueda: ${q.trim()}` : 'Catálogo completo'" :columnas="colsPiezas" :obtener="obtenerCatalogo" />
        <button v-if="piezas.length" class="btn btn-outline btn-sm" title="Imprimir las etiquetas de las piezas que se ven" @click="etiquetar(piezas)">Etiquetas de la lista</button>
        <button v-if="puedeCargarPieza" class="btn btn-primary btn-sm" @click="abrirPieza(null)"><AppIcon name="plus" /> Nueva pieza</button>
      </div>
      <p v-if="escaneado" class="rv__scan">
        <span v-if="escaneado.tipo === 'ubicacion'">📍 Ubicación <strong>{{ escaneado.ubicacion.etiqueta }}</strong>: {{ piezas.length }} pieza{{ piezas.length === 1 ? '' : 's' }}.</span>
        <span v-else-if="escaneado.tipo === 'pieza'">Leído <strong>{{ escaneado.codigo }}</strong>.</span>
        <span v-else>El código <strong>{{ escaneado.codigo }}</strong> no está en el catálogo.
          <button v-if="puedeCargarPieza" class="btn btn-primary btn-sm" @click="crearDesdeEscaneo">Crear pieza con este código</button></span>
        <button class="btn btn-ghost btn-sm" @click="escaneado = null">✕</button>
      </p>
      <p v-else-if="usaEscaner" class="sub rv__hint-esc">Lector activo: pasá un código de barras (pieza o ubicación) para buscarlo.</p>
      <p v-if="!q.trim() && !piezas.length && !modoBajos" class="sub rv__hint">Escribí un código o una palabra para buscar. Con o sin guiones: «5801-123.456» y «5801123456» dan lo mismo.</p>
      <p v-else-if="!cargandoPiezas && !piezas.length" class="empty-state">No hay piezas que coincidan.</p>
      <div v-else class="table-wrapper">
        <table>
          <thead><tr><th>NP</th><th>Descripción</th><th v-if="controlStock" class="num">Stock</th><th>Ubicación</th><th class="num">Costo</th><th class="num">Precio</th><th></th></tr></thead>
          <tbody>
            <tr v-for="p in piezas" :key="p.id" :class="{ rv__baja: p.estado === 'Inactivo' }">
              <td class="np"><strong>{{ p.np }}</strong><div v-if="p.np_alternativo" class="sub">alt. {{ p.np_alternativo }}</div></td>
              <td>{{ p.descripcion }}<div class="sub">{{ [p.marca, p.categoria].filter(Boolean).join(' · ') }}</div></td>
              <td v-if="controlStock" class="num" :class="p.stock_actual <= 0 ? 'rv__sin' : (p.stock_minimo > 0 && p.stock_actual <= p.stock_minimo ? 'rv__bajo' : '')">{{ p.stock_actual }}<div v-if="p.stock_minimo" class="sub">mín. {{ p.stock_minimo }}</div></td>
              <td class="sub">{{ p.ubicacion_fisica || '—' }}</td>
              <td class="num">{{ moneda(p.costo_actual) }}</td>
              <td class="num">{{ moneda(p.precio_venta_actual) }}</td>
              <td class="rv__acc">
                <button v-if="puedeGestionar && controlStock" class="btn btn-outline btn-sm" @click="abrirIngreso(p)">Ingresar</button>
                <button class="btn btn-ghost btn-sm" title="Imprimir etiqueta" @click="etiquetar([p])">Etiqueta</button>
                <button v-if="controlStock" class="btn btn-ghost btn-sm" @click="abrirKardex(p)">Kardex</button>
                <button v-if="puedeGestionar" class="btn btn-ghost btn-sm" @click="abrirPieza(p)">Editar</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <EtiquetasModal v-if="etiq" :items="etiq" @close="etiq = null" />
    <ModalAccionRepuesto v-if="accion" :tipo="accion.tipo" :cargo="accion.cargo" @close="accion = null" @hecho="accionHecha" />

    <!-- Ingreso de mercadería / ajuste -->
    <div v-if="ingreso" class="modal-overlay" @click.self="ingreso = null">
      <div class="modal-content" style="max-width: 460px;">
        <button class="close-btn" @click="ingreso = null">&times;</button>
        <h2>Ingresar stock</h2>
        <p><strong class="np">{{ ingreso.pieza.np }}</strong> {{ ingreso.pieza.descripcion }} <span class="sub">· hay {{ ingreso.pieza.stock_actual }}</span></p>
        <div class="form-group"><label>Tipo</label>
          <select v-model="ingreso.tipo" class="form-control">
            <option value="Ingreso_Compra">Compra a proveedor</option>
            <option value="Ingreso_Manual">Ingreso manual</option>
            <option value="Ajuste_Positivo">Ajuste de inventario (+)</option>
          </select></div>
        <div class="rv__fila">
          <div class="form-group"><label>Cantidad</label><input v-model="ingreso.cantidad" class="form-control" inputmode="decimal" /></div>
          <div class="form-group"><label>Costo unitario $</label><input v-model="ingreso.costo" class="form-control" inputmode="decimal" /></div>
        </div>
        <div class="form-group"><label>Referencia (factura / remito)</label><input v-model="ingreso.referencia" class="form-control" /></div>
        <div v-if="ingreso.tipo === 'Ajuste_Positivo'" class="form-group"><label>Motivo (obligatorio)</label><input v-model="ingreso.motivo" class="form-control" /></div>
        <p v-if="ingreso.error" class="rv__error">{{ ingreso.error }}</p>
        <button class="btn btn-success w-100" :disabled="ingreso.enviando" @click="guardarIngreso">Registrar ingreso</button>
        <hr />
        <details>
          <summary>Dar de baja stock (rotura, diferencia de inventario)</summary>
          <div class="rv__fila">
            <div class="form-group"><label>Cantidad</label><input v-model="ingreso.bajaCantidad" class="form-control" inputmode="decimal" /></div>
            <div class="form-group"><label>Motivo (obligatorio)</label><input v-model="ingreso.bajaMotivo" class="form-control" /></div>
          </div>
          <button class="btn btn-danger btn-sm" :disabled="ingreso.enviando" @click="guardarBaja">Dar de baja</button>
        </details>
      </div>
    </div>

    <!-- Alta / edición de pieza -->
    <div v-if="edicion" class="modal-overlay" @click.self="edicion = null">
      <div class="modal-content" style="max-width: 560px;">
        <button class="close-btn" @click="edicion = null">&times;</button>
        <h2>{{ edicion.id ? 'Editar pieza' : 'Nueva pieza' }}</h2>
        <div class="rv__fila">
          <div class="form-group"><label>NP (número de parte)</label><input v-model="edicion.np" class="form-control" /></div>
          <div class="form-group"><label>NP alternativo</label><input v-model="edicion.np_alternativo" class="form-control" /></div>
        </div>
        <div class="form-group"><label>Descripción</label><input v-model="edicion.descripcion" class="form-control" /></div>
        <div class="rv__fila">
          <div class="form-group"><label>Marca</label><input v-model="edicion.marca" class="form-control" /></div>
          <div class="form-group"><label>Categoría</label><input v-model="edicion.categoria" class="form-control" /></div>
        </div>
        <div class="rv__fila">
          <div class="form-group"><label>Costo $</label><input v-model="edicion.costo_actual" class="form-control" inputmode="decimal" /></div>
          <div class="form-group"><label>Margen %</label><input v-model="edicion.margen_ganancia" class="form-control" inputmode="decimal" /></div>
          <div class="form-group"><label>Precio de venta $</label><input v-model="edicion.precio_venta_actual" class="form-control" inputmode="decimal" /></div>
        </div>
        <div class="rv__fila">
          <div v-if="controlStock" class="form-group"><label>Stock mínimo</label><input v-model="edicion.stock_minimo" class="form-control" inputmode="decimal" /></div>
          <div v-if="!edicion.id" class="form-group"><label>Ubicación</label><input v-model="edicion.ubicacion_fisica" class="form-control" placeholder="Estante / posición (se puede ordenar después)" /></div>
        </div>
        <PiezaUbicacionesCodigos v-if="edicion.id" :pieza-id="edicion.id" @actualizado="alActualizarPieza" />
        <div v-if="edicion.id" class="form-group"><label><input type="checkbox" :checked="edicion.estado === 'Inactivo'" @change="edicion.estado = $event.target.checked ? 'Inactivo' : 'Activo'" /> Pieza inactiva (no aparece en los buscadores)</label></div>
        <p v-if="edicion.error" class="rv__error">{{ edicion.error }}</p>
        <button class="btn btn-success w-100" :disabled="edicion.enviando" @click="guardarPieza">Guardar</button>
      </div>
    </div>

    <!-- Kardex -->
    <div v-if="kardex" class="modal-overlay" @click.self="kardex = null">
      <div class="modal-content modal-large">
        <button class="close-btn" @click="kardex = null">&times;</button>
        <h2>Kardex · {{ kardex.pieza.np }}</h2>
        <p class="sub">{{ kardex.pieza.descripcion }} · stock actual {{ kardex.pieza.stock_actual }}. Los movimientos no se editan ni se borran: un error se corrige con un movimiento contrario.</p>
        <div class="rv__export"><BotonExportar :titulo="`Kardex ${kardex.pieza.np}`" :subtitulo="kardex.pieza.descripcion" :columnas="colsKardex" :filas="kardex.filas" /></div>
        <div class="table-wrapper">
          <table>
            <thead><tr><th>Fecha</th><th>Movimiento</th><th class="num">Cant.</th><th class="num">Saldo</th><th class="num">Costo</th><th>Quién</th><th>Referencia</th></tr></thead>
            <tbody>
              <tr v-for="m in kardex.filas" :key="m.id">
                <td class="sub">{{ fechaHora(m.fecha_movimiento) }}</td>
                <td>{{ nombreMov(m.tipo_movimiento) }}</td>
                <td class="num" :class="esEntrada(m.tipo_movimiento) ? 'rv__ent' : 'rv__sal'">{{ esEntrada(m.tipo_movimiento) ? '+' : '−' }}{{ m.cantidad }}</td>
                <td class="num">{{ m.saldo_stock }}</td>
                <td class="num">{{ moneda(m.costo_unitario) }}</td>
                <td class="sub">{{ m.usuario_nombre || m.legajo_usuario || '—' }}</td>
                <td class="sub">{{ [m.referencia, m.motivo].filter(Boolean).join(' · ') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import ModalAccionRepuesto from '../components/asesor/ModalAccionRepuesto.vue'
import { useApi } from '../composables/useApi'
import { useAlCambiar } from '../composables/useCambios'
import { useAuthStore } from '../stores/useAuthStore'
import { useToast, errMsg } from '../composables/useToast'
import { useResumen } from '../composables/useResumen'
import { moneda } from '../utils/formato'
import BotonExportar from '../components/common/BotonExportar.vue'
import { faltante, hayStockPara, sinCodigo } from '../utils/repuestos'
import { useModulos } from '../composables/useModulos'
import { useEscaner } from '../composables/useEscaner'
import { parseNumero } from '../utils/numeros'
import { itemDePieza } from '../utils/etiquetas'
import EtiquetasModal from '../components/repuestos/EtiquetasModal.vue'
import PiezaUbicacionesCodigos from '../components/repuestos/PiezaUbicacionesCodigos.vue'
import RecepcionesPanel from '../components/repuestos/RecepcionesPanel.vue'
import InventarioPanel from '../components/repuestos/InventarioPanel.vue'
import UbicacionesConfig from '../components/repuestos/UbicacionesConfig.vue'
import ReportesPanel from '../components/repuestos/ReportesPanel.vue'

const { fetchJSON } = useApi()
const authStore = useAuthStore()
const toast = useToast()
const { refrescarResumen } = useResumen()

const permisos = computed(() => authStore.usuario?.permisos || [])
const puedeConfirmar = computed(() => permisos.value.includes('repuesto_confirmar'))
const puedeGestionar = computed(() => permisos.value.includes('repuesto_gestionar'))
const puedeCargarPieza = computed(() => puedeGestionar.value || permisos.value.includes('repuesto_cargar'))
const { repuestosActivo, conConfirmacion, controlStock } = useModulos()
const tab = ref(puedeConfirmar.value && conConfirmacion.value ? 'pedidos' : 'catalogo')

const fechaHora = (s) => {
  if (!s) return ''
  const utc = s.includes('T') ? s : s.replace(' ', 'T') + 'Z'
  return new Date(utc).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' })
}

// ── Pedidos ──
const pendientes = ref([]); const cargandoPedidos = ref(false); const accion = ref(null)
const cargarPedidos = async () => {
  if (!puedeConfirmar.value || !conConfirmacion.value) return
  cargandoPedidos.value = true
  try { pendientes.value = await fetchJSON('/repuestos/pendientes') } catch (e) { toast.error(errMsg(e)) } finally { cargandoPedidos.value = false }
}
const abrir = (tipo, cargo) => { accion.value = { tipo, cargo } }
const accionHecha = async () => { accion.value = null; await cargarPedidos(); refrescarResumen(); if (q.value.trim()) buscarCatalogo() }

// ── Catálogo ──
const q = ref(''); const soloStock = ref(false); const piezas = ref([]); const cargandoPiezas = ref(false); const bajos = ref([]); const modoBajos = ref(false)
let timer = null; let ultimo = 0
const buscarCatalogo = async () => {
  modoBajos.value = false
  const texto = q.value.trim()
  if (!texto) { piezas.value = []; return }
  const mio = ++ultimo; cargandoPiezas.value = true
  try {
    const r = await fetchJSON(`/repuestos/buscar?q=${encodeURIComponent(texto)}&limite=50&incluir_inactivos=true${soloStock.value ? '&con_stock=1' : ''}`)
    if (mio === ultimo) piezas.value = r
  } catch (e) { toast.error(errMsg(e)) } finally { if (mio === ultimo) cargandoPiezas.value = false }
}
const alBuscar = () => { clearTimeout(timer); timer = setTimeout(buscarCatalogo, 250) }
const cargarBajos = async () => { if (!controlStock.value) { bajos.value = []; return } try { bajos.value = await fetchJSON('/repuestos/stock-bajo') } catch { bajos.value = [] } }
const verBajos = () => { q.value = ''; modoBajos.value = true; piezas.value = bajos.value }

// ── Ingreso ──
const ingreso = ref(null)
// Acepta «1.234,56» y «1,234.56»: la coma o el punto decimal los decide parseNumero, no un replace.
const num = (v) => parseNumero(v)
const abrirIngreso = (pieza) => { ingreso.value = { pieza, tipo: 'Ingreso_Compra', cantidad: '', costo: String(pieza.costo_actual || ''), referencia: '', motivo: '', bajaCantidad: '', bajaMotivo: '', error: '', enviando: false } }
const refrescarPieza = (nueva) => { const i = piezas.value.findIndex(p => p.id === nueva.id); if (i >= 0) piezas.value[i] = nueva; cargarBajos() }
const guardarIngreso = async () => {
  const f = ingreso.value; f.error = ''
  if (!(num(f.cantidad) > 0)) { f.error = 'La cantidad tiene que ser mayor a 0.'; return }
  f.enviando = true
  try {
    const nueva = await fetchJSON(`/repuestos/piezas/${f.pieza.id}/ingreso`, { method: 'POST', body: JSON.stringify({ tipo: f.tipo, cantidad: num(f.cantidad), costo_unitario: f.costo === '' ? undefined : num(f.costo), referencia: f.referencia, motivo: f.motivo }) })
    refrescarPieza(nueva); toast.success('Ingreso registrado.'); ingreso.value = null
  } catch (e) { f.error = errMsg(e) } finally { f.enviando = false }
}
const guardarBaja = async () => {
  const f = ingreso.value; f.error = ''
  if (!(num(f.bajaCantidad) > 0)) { f.error = 'Indicá la cantidad a dar de baja.'; return }
  f.enviando = true
  try {
    const nueva = await fetchJSON(`/repuestos/piezas/${f.pieza.id}/ajuste-negativo`, { method: 'POST', body: JSON.stringify({ cantidad: num(f.bajaCantidad), motivo: f.bajaMotivo }) })
    refrescarPieza(nueva); toast.success('Baja registrada.'); ingreso.value = null
  } catch (e) { f.error = errMsg(e) } finally { f.enviando = false }
}

// ── Alta / edición ──
const edicion = ref(null)
const abrirPieza = (p) => {
  edicion.value = p
    ? { ...p, error: '', enviando: false }
    : { id: null, np: '', np_alternativo: '', descripcion: '', marca: '', categoria: '', costo_actual: '', margen_ganancia: '40', precio_venta_actual: '', stock_minimo: '', ubicacion_fisica: '', estado: 'Activo', error: '', enviando: false }
}
const guardarPieza = async () => {
  const f = edicion.value; f.error = ''
  const body = { np: f.np, np_alternativo: f.np_alternativo, descripcion: f.descripcion, marca: f.marca, categoria: f.categoria, estado: f.estado }
  // En una pieza existente la ubicación se maneja con las ubicaciones asignadas (ya se guardaron aparte).
  if (!f.id) body.ubicacion_fisica = f.ubicacion_fisica
  for (const k of ['costo_actual', 'margen_ganancia', 'precio_venta_actual', 'stock_minimo']) if (f[k] !== '' && f[k] !== null && f[k] !== undefined) body[k] = num(f[k])
  f.enviando = true
  try {
    const guardada = await fetchJSON(f.id ? `/repuestos/piezas/${f.id}` : '/repuestos/piezas', { method: f.id ? 'PUT' : 'POST', body: JSON.stringify(body) })
    toast.success(f.id ? 'Pieza actualizada.' : 'Pieza creada.')
    edicion.value = null
    if (f.id) refrescarPieza(guardada); else { q.value = guardada.np; await buscarCatalogo() }
  } catch (e) { f.error = errMsg(e) } finally { f.enviando = false }
}

// ── Etiquetas y lector de códigos ──
const etiq = ref(null)
const etiquetar = (lista) => { etiq.value = lista.slice(0, 200).map((p) => itemDePieza(p)) }
const escaneado = ref(null)
const alActualizarPieza = async () => { if (q.value.trim()) await buscarCatalogo() }
// El lector solo escucha en el catálogo y con ningún cuadro abierto, para no pisar lo que se esté escribiendo.
const usaEscaner = computed(() => repuestosActivo.value && tab.value === 'catalogo' && !accion.value && !ingreso.value && !edicion.value && !kardex.value && !etiq.value)
const alEscanear = async (codigo) => {
  try {
    const r = await fetchJSON(`/repuestos/escaneo?codigo=${encodeURIComponent(codigo)}`)
    escaneado.value = r; modoBajos.value = false
    if (r.tipo === 'pieza') { q.value = r.pieza.np; await buscarCatalogo() }
    else if (r.tipo === 'ubicacion') { q.value = ''; piezas.value = await fetchJSON(`/repuestos/ubicaciones/${r.ubicacion.id}/piezas`) }
    else { q.value = codigo; piezas.value = [] }
  } catch (e) { toast.error(errMsg(e)) }
}
const crearDesdeEscaneo = () => { const c = escaneado.value.codigo; abrirPieza(null); edicion.value.np = c; escaneado.value = null }
useEscaner(alEscanear, { activo: usaEscaner })

// ── Kardex ──
const obtenerCatalogo = () => (modoBajos.value
  ? Promise.resolve(piezas.value)
  : fetchJSON(`/repuestos/buscar?todo=1&q=${encodeURIComponent(q.value.trim())}${soloStock.value ? '&con_stock=1' : ''}`))
const kardex = ref(null)
const colsPedidos = [
  { t: 'OT', v: 'ot' }, { t: 'Patente', v: 'patente' }, { t: 'Unidad', v: 'unidad' }, { t: 'NP', v: 'np_referencia' }, { t: 'Pieza', v: 'descripcion_cargo' },
  { t: 'Estado', v: 'estado' }, { t: 'Falta', v: (c) => faltante(c), tipo: 'numero' }, { t: 'Garantía', v: (c) => (c.es_garantia ? 'Sí' : 'No') }, { t: 'Pedido', v: 'fecha_cargo', tipo: 'fecha' }, { t: 'Nota', v: 'nota' }
]
const colsPiezas = [
  { t: 'NP', v: 'np' }, { t: 'NP alternativo', v: 'np_alternativo' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Marca', v: 'marca' }, { t: 'Categoría', v: 'categoria' },
  { t: 'Stock', v: 'stock_actual', tipo: 'numero' }, { t: 'Stock mínimo', v: 'stock_minimo', tipo: 'numero' }, { t: 'Ubicación', v: 'ubicacion_fisica' },
  { t: 'Costo', v: 'costo_actual', tipo: 'moneda' }, { t: 'Precio de venta', v: 'precio_venta_actual', tipo: 'moneda' }, { t: 'Estado', v: 'estado' }
]
const colsKardex = [
  { t: 'Fecha', v: 'fecha_movimiento', tipo: 'fecha' }, { t: 'Movimiento', v: (m) => nombreMov(m.tipo_movimiento) }, { t: 'Cantidad', v: 'cantidad', tipo: 'numero' },
  { t: 'Saldo', v: 'saldo_stock', tipo: 'numero' }, { t: 'Costo', v: 'costo_unitario', tipo: 'moneda' }, { t: 'Quién', v: (m) => m.usuario_nombre || m.legajo_usuario },
  { t: 'Referencia', v: (m) => [m.referencia, m.motivo].filter(Boolean).join(' · ') }
]
const ENTRADAS = ['Ingreso_Excel', 'Ingreso_Manual', 'Ingreso_Compra', 'Ajuste_Positivo', 'Reverso_Salida_OT']
const esEntrada = (t) => ENTRADAS.includes(t)
const nombreMov = (t) => ({ Ingreso_Excel: 'Ingreso (planilla)', Ingreso_Manual: 'Ingreso manual', Ingreso_Compra: 'Compra a proveedor', Ajuste_Positivo: 'Ajuste (+)', Ajuste_Negativo: 'Baja de stock', Salida_OT: 'Salida a OT', Reverso_Salida_OT: 'Reverso de salida' }[t] || t)
const abrirKardex = async (pieza) => {
  try { kardex.value = { pieza, filas: await fetchJSON(`/repuestos/piezas/${pieza.id}/kardex?limite=200`) } } catch (e) { toast.error(errMsg(e)) }
}

onMounted(() => { cargarPedidos(); cargarBajos() })
useAlCambiar(['repuestos'], cargarPedidos)
onBeforeUnmount(() => { clearTimeout(timer) })
</script>

<style scoped>
.rv__export { display: flex; justify-content: flex-end; margin-bottom: 8px; }
.rv { display: grid; gap: 16px; }
.rv__cab { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
.rv__cab h1 { margin: 0; font-size: 1.4rem; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 0; }
.rv__tabs { display: inline-flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--chip-bg); }
.rv__tabs button { border: 0; background: transparent; color: var(--text-soft); padding: 7px 14px; border-radius: 8px; font-weight: 600; cursor: pointer; }
.rv__tabs button.on { background: var(--surface); color: var(--text); box-shadow: 0 1px 3px rgba(0,0,0,.12); }
.rv__n { display: inline-block; min-width: 20px; padding: 0 6px; margin-left: 4px; border-radius: 999px; background: var(--danger-solid); color: #fff; font-size: .75rem; text-align: center; }
.rv__barra { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.rv__buscar { flex: 1 1 280px; }
.rv__check { display: flex; gap: 6px; align-items: center; font-size: .88rem; }
.rv__hint { padding: 16px 4px; }
.rv__hint-esc { margin: -4px 0 8px; }
.rv__scan { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 0 0 10px; padding: 8px 12px; border-radius: 8px; background: var(--chip-bg); }
.rv__fila { display: flex; gap: 10px; }
.rv__fila > .form-group { flex: 1; }
.rv__acc { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
.rv__baja td { opacity: .55; }
.rv__sin { color: var(--danger-solid); font-weight: 650; }
.rv__bajo { color: var(--status-warn-text); font-weight: 650; }
.rv__ent { color: var(--success-solid); }
.rv__sal { color: var(--danger-solid); }
.rv__error { color: var(--danger-solid); font-size: .88rem; margin: 6px 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.np { font-variant-numeric: tabular-nums; }
.etiqueta { margin-left: 6px; padding: 1px 8px; border-radius: 999px; font-size: .72rem; font-weight: 650; background: var(--chip-bg); color: var(--text-soft); }
</style>
