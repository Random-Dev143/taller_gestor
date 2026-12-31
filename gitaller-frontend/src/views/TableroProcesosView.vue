<template>
  <div class="tp">
    <header class="tp__top">
      <div>
        <h2 class="tp__titulo">Tablero de procesos</h2>
        <p class="tp__sub">Del turno a la entrega. Las tarjetas se mueven solas según lo que pasa con el turno, los repuestos, la OT y la factura; cada paso queda con fecha, hora y quién lo hizo.</p>
      </div>
      <div class="tp__tabs" role="tablist">
        <button v-for="t in pestanias" :key="t.clave" role="tab" :aria-selected="tab === t.clave" :class="['tp__tab', { 'tp__tab--on': tab === t.clave }]" @click="tab = t.clave">
          {{ t.texto }}<span v-if="t.n" class="tp__n">{{ t.n }}</span>
        </button>
      </div>
    </header>

    <PanelIndicadores v-if="tab === 'indicadores'" />
    <div v-else-if="cargando && !datos" class="loading-state"><div class="spinner"></div>Armando el tablero...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>

    <!-- ═══ TABLERO ═══ -->
    <template v-else-if="tab === 'tablero' && datos">
      <div class="tp__barra">
        <input v-model="q" type="search" class="form-control tp__buscar" placeholder="Buscar por turno, OT, cliente, patente o mecánico…" aria-label="Buscar en el tablero" />
        <span class="tp__ayuda">Se actualiza solo cada minuto.</span>
      </div>
      <div v-for="b in bandas" :key="b.titulo" class="banda">
      <h3 class="banda__tit">{{ b.titulo }}</h3>
      <div class="tp__tablero" :style="{ gridTemplateColumns: b.cols }">
        <section v-for="e in b.etapas" :key="e.clave" :class="['col', `col--${e.clave}`]">
          <header class="col__cab" :title="e.ayuda">
            <strong>{{ e.titulo }}</strong><span class="col__n">{{ columnas[e.clave].length }}</span>
          </header>
          <div class="col__cuerpo">
            <template v-for="g in grupos(e.clave)" :key="g.titulo || 'todas'">
            <h4 v-if="g.titulo" class="grupo" :class="g.clase"><i class="grupo__pt"></i>{{ g.titulo }} <span class="col__n">{{ g.tarjetas.length }}</span></h4>
            <button v-for="c in g.tarjetas" :key="c.clave" class="tarj" :class="[pausaClase(c), { 'tarj--sel': sel && sel.clave === c.clave, 'tarj--gar': c.es_garantia || c.tipo === 'garantia' }]" @click="abrir(c)">
              <div class="tarj__fila">
                <strong>{{ titulo(c) }}</strong>
                <span class="tarj__tiempo" :title="`En esta etapa desde ${fechaHora(c.etapa_desde)}`">{{ tiempoEnEtapa(c.etapa_desde) }}</span>
              </div>
              <div class="tarj__cli">{{ c.cliente }}</div>
              <div class="tarj__uni"><span class="patente">{{ c.patente }}</span> {{ c.unidad }}</div>
              <div v-if="c.ot && c.codigo_turno" class="tarj__sub">{{ c.codigo_turno }}</div>
              <div class="tarj__chips">
                <span v-if="c.subestado" :class="['chip', 'chip--pausa', pausaClase(c)]">{{ c.subestado }}</span>
                <span v-if="c.fecha_turno && !c.ot" class="chip">{{ fechaHora(c.fecha_turno) }}</span>
                <span v-if="c.tipo === 'garantia'" class="chip chip--warn">Garantía</span>
                <span v-if="c.requiere_dx" :class="['chip', c.dx_hecho ? 'chip--ok' : 'chip--warn']">Diagnóstico {{ c.dx_hecho ? '✓' : 'pendiente' }}</span>
                <span v-if="c.rep_total" :class="['chip', c.rep_pend ? 'chip--warn' : 'chip--ok']">Repuestos {{ c.rep_total - c.rep_pend }}/{{ c.rep_total }}</span>
                <span v-if="c.mecanico && ['en_proceso', 'pausado', 'en_espera'].includes(c.etapa)" class="chip">{{ c.mecanico }}</span>
                <span v-if="c.factura_nro" class="chip chip--ok">Fact. {{ c.factura_nro }}</span>
                <span v-if="c.pendientes && ['a_facturar', 'listo'].includes(c.etapa)" class="chip chip--warn">{{ c.pendientes }} pendiente{{ c.pendientes > 1 ? 's' : '' }}</span>
                <span v-for="a in c.avisos" :key="a" class="chip">{{ a }}</span>
              </div>
            </button>
            </template>
            <p v-if="!columnas[e.clave].length" class="col__vacia">—</p>
          </div>
        </section>
      </div>
      </div>
    </template>

    <!-- ═══ REPUESTOS ═══ -->
    <section v-else-if="tab === 'repuestos'" class="card tp__lista">
      <div class="tp__barra">
        <input v-model="qRep" type="search" class="form-control tp__buscar" placeholder="Buscar turno, OT, cliente, patente o repuesto…" @input="cargarRepuestos" />
        <label class="tp__solo"><input v-model="soloPend" type="checkbox" @change="cargarRepuestos" /> Solo pendientes de confirmar</label>
      </div>
      <p v-if="!repuestos.length" class="empty-state">No hay repuestos {{ soloPend ? 'pendientes ' : '' }}cargados en turnos u OT en curso.</p>
      <details v-for="f in repuestos" :key="f.clave" class="fila" :open="abiertos.has(f.clave)" @toggle="alternarAbierto(f.clave, $event)">
        <summary>
          <strong>{{ f.codigo_turno }}</strong><span v-if="f.ot" class="fila__ot"> · OT {{ f.ot }}</span>
          <span class="fila__cli">{{ f.cliente }} · <span class="patente">{{ f.patente }}</span></span>
          <span :class="['chip', f.pendientes ? 'chip--warn' : 'chip--ok']">{{ f.total - f.pendientes }}/{{ f.total }} confirmados</span>
        </summary>
        <table class="tabla">
          <thead><tr><th>Repuesto</th><th class="num">Cant.</th><th class="c">Confirmado</th><th v-if="puedeCargarRep"></th></tr></thead>
          <tbody>
            <tr v-for="i in f.items" :key="i.id">
              <td>{{ i.descripcion }}<small v-if="i.pedido_enviado_en" class="sub"> · pedido enviado por correo</small></td>
              <td class="num">{{ i.cantidad }}</td>
              <td class="c">
                <button v-if="puedeConfirmarRep" :class="['si-no', i.confirmado ? 'si-no--si' : 'si-no--no']" :aria-pressed="i.confirmado" @click="confirmar(i)">{{ i.confirmado ? 'Sí' : 'No' }}</button>
                <span v-else :class="['si-no', i.confirmado ? 'si-no--si' : 'si-no--no']">{{ i.confirmado ? 'Sí' : 'No' }}</span>
              </td>
              <td v-if="puedeCargarRep" class="c"><button v-if="!i.confirmado" class="btn btn-ghost btn-sm" title="Quitar" @click="quitar(i)">✕</button></td>
            </tr>
          </tbody>
        </table>
        <div class="fila__acc">
          <button v-if="puedeConfirmarRep && f.pendientes" class="btn btn-success btn-sm" @click="confirmarTodos(f)">Confirmar todos</button>
          <button v-if="puedeCargarRep && correoActivo" class="btn btn-secondary btn-sm" @click="pedirPorCorreo(f)">Enviar pedido por correo</button>
        </div>
      </details>
    </section>

    <!-- ═══ FACTURAS ═══ -->
    <section v-else-if="tab === 'facturas'" class="card tp__lista">
      <div class="tp__barra">
        <input v-model="qFac" type="search" class="form-control tp__buscar" placeholder="Buscar OT, cliente, CUIT, patente o N.º de factura…" @input="cargarFacturas" />
        <label class="tp__solo"><input v-model="soloSinFactura" type="checkbox" @change="cargarFacturas" /> Solo sin factura</label>
        <label class="tp__solo"><input v-model="soloUrgentes" type="checkbox" /> Solo urgentes</label>
        <button class="btn btn-ghost btn-sm" @click="verClaims = true">Claims de garantía</button>
        <label class="tp__solo"><input v-model="soloArrastre" type="checkbox" @change="cargarFacturas" /> Arrastre<span v-if="arrastreTotal"> ({{ arrastreTotal }})</span></label>
        <button v-if="puedeFacturar" class="btn btn-ghost btn-sm" @click="verArrastre = true">Marcar arrastre…</button>
      </div>
      <p class="fac__resumen">
        <span v-if="urgentes" class="fac__urg">⚠ {{ urgentes }} para facturar ya</span>
        <span v-if="sinControlar" class="fac__ctl">{{ sinControlar }} sin controlar</span>
        Por facturar: <strong>{{ moneda(tot.por_facturar) }}</strong> · Facturado: <strong>{{ moneda(tot.facturado) }}</strong>
        <span class="sub">· sin IVA</span>
      </p>
      <p v-if="!filasFac.length" class="empty-state">No hay OT {{ soloArrastre ? 'de arrastre' : soloUrgentes ? 'urgentes' : soloSinFactura ? 'sin factura' : 'para facturar' }}.</p>
      <table v-else class="tabla tabla--fac">
        <thead><tr><th></th><th>OT</th><th>Cliente</th><th class="c">C/C</th><th class="r" title="Sin IVA">Total</th><th>Estado</th><th>Factura N.º</th><th></th></tr></thead>
        <tbody>
          <tr v-for="f in paginaFac" :key="f.ot" :class="{ 'fila--urgente': f.alerta }">
            <td class="fac__punto"><span v-if="f.alerta" class="punto" title="Sin cuenta corriente y sin factura: no se puede entregar">!</span></td>
            <td><strong>{{ f.ot }}</strong><div class="sub"><span class="patente">{{ f.patente }}</span> {{ f.unidad }}</div>
              <div v-if="f.es_garantia" class="sub"><span class="fac__gar">Garantía</span> {{ f.claim_numero ? `Claim ${f.claim_numero}` : 'Sin claim' }}</div>
              <div v-if="f.claim_rechazado" class="sub fac__marca fac__marca--rech" :title="f.rechazo_causa">Claim rechazado: {{ f.rechazo_causa }}</div>
              <div v-else-if="f.falta_factura_marca" class="sub fac__marca">{{ f.reclamo_hecho ? 'Falta la factura a la marca' : 'Falta reclamar a la marca' }}</div></td>
            <td>{{ f.cliente }}<div class="sub">{{ f.cuit || 'sin CUIT' }}</div></td>
            <td class="c"><span :class="['si-no', f.cuenta_corriente ? 'si-no--si' : 'si-no--no']" :title="'Cuenta corriente del cliente'">{{ f.cuenta_corriente ? 'Sí' : 'No' }}</span></td>
            <td class="r num"><strong>{{ moneda(f.monto_total) }}</strong><div v-if="f.monto_garantia" class="sub">+ garantía {{ moneda(f.monto_garantia) }}</div></td>
            <td><span :class="['est', estadoFacturacion(f).clase]">{{ estadoFacturacion(f).texto }}</span></td>
            <td>
              <form v-if="puedeFacturar && f.controlada && !f.facturada" class="fac" @submit.prevent="guardarFactura(f)">
                <input v-model="borrador[f.ot]" class="form-control" placeholder="A-0001-00001234" maxlength="40" :aria-label="`Factura de la OT ${f.ot}`" />
                <button class="btn btn-success btn-sm" :disabled="!(borrador[f.ot] || '').trim()">Guardar</button>
              </form>
              <template v-else><strong v-if="f.factura_nro">{{ f.factura_nro }}</strong><span v-else class="sub">—</span>
                <div v-if="f.factura_nro" class="sub"><span v-if="f.facturada_en">{{ fechaHora(f.facturada_en) }}</span><span v-if="f.facturada_por"> · {{ f.facturada_por }}</span></div></template>
            </td>
            <td class="r"><button class="btn btn-ghost btn-sm" @click="facturaOt = f.ot">{{ f.controlada ? 'Abrir' : 'Ver' }}</button>
              <button v-if="f.arrastre && puedeFacturar" class="btn btn-ghost btn-sm" @click="quitarArrastre(f)">Sacar de arrastre</button></td>
          </tr>
        </tbody>
      </table>
      <nav v-if="totalPaginasFac > 1" class="fac__pag" aria-label="Paginación de facturas">
        <button class="btn btn-ghost btn-sm" :disabled="paginaFacN <= 1" @click="paginaFacN--">‹ Anterior</button>
        <span class="sub">Página {{ paginaFacN }} de {{ totalPaginasFac }} · {{ filasFac.length }} OT</span>
        <button class="btn btn-ghost btn-sm" :disabled="paginaFacN >= totalPaginasFac" @click="paginaFacN++">Siguiente ›</button>
      </nav>
    </section>

    <!-- ═══ DETALLE DE TARJETA ═══ -->
    <Teleport to="body"><aside v-if="sel" class="det" role="dialog" aria-label="Detalle de la tarjeta">
      <header class="det__cab">
        <div><strong>{{ titulo(sel) }}</strong><div class="sub">{{ sel.cliente }} · <span class="patente">{{ sel.patente }}</span> {{ sel.unidad }}</div></div>
        <button class="btn btn-ghost btn-sm" aria-label="Cerrar" @click="sel = null">✕</button>
      </header>
      <p class="det__etapa">Etapa: <strong>{{ etapaTitulo(sel.etapa) }}</strong><span v-if="sel.subestado"> · {{ sel.subestado }}</span> <small class="sub">desde {{ fechaHora(sel.etapa_desde) }}</small></p>

      <div class="det__acc">
        <button v-if="sel.ot && puedeVerOt" class="btn btn-secondary btn-sm" @click="otAbierta = sel.ot">Ver la OT</button>
        <router-link v-if="sel.patente" class="btn btn-secondary btn-sm" :to="`/unidades/${encodeURIComponent(sel.patente)}`">Ficha de la unidad</router-link>
        <button v-if="puedeGestionar && sel.requiere_dx && !sel.dx_hecho && sel.turno_id" class="btn btn-success btn-sm" @click="diagnostico(true)">Diagnóstico hecho</button>
        <button v-if="puedeGestionar && sel.requiere_dx && sel.dx_hecho && sel.turno_id && !sel.ot" class="btn btn-ghost btn-sm" @click="diagnostico(false)">Reabrir diagnóstico</button>
        <button v-if="puedeGestionar && sel.etapa === 'listo'" class="btn btn-success btn-sm" @click="entregar">Entregar</button>
      </div>

      <form v-if="sel.turno_id && puedeCargarRep" class="det__rep" @submit.prevent="cargarRepuesto">
        <h4>Cargar repuesto</h4>
        <div class="det__rep-fila">
          <input v-model="nuevoRep.descripcion" class="form-control" placeholder="Repuesto (texto)" maxlength="200" aria-label="Repuesto" />
          <input v-model="nuevoRep.cantidad" type="number" min="1" step="1" class="form-control cant" aria-label="Cantidad" />
          <button class="btn btn-success btn-sm" :disabled="!nuevoRep.descripcion.trim()">Cargar</button>
        </div>
        <small v-if="correoActivo" class="sub">Al cargarlo se envía el pedido por correo.</small>
      </form>

      <h4>Historial</h4>
      <p v-if="!hist" class="sub">Cargando…</p>
      <ol v-else class="hist">
        <li v-for="m in hist.movimientos" :key="m.id">
          <div class="hist__t">{{ MOVIMIENTO_TXT(m, datos.etapas) }}</div>
          <div class="hist__s">{{ fechaHora(m.ts) }} · {{ m.usuario }}<span v-if="m.origen === 'auto'" class="sub"> (automático)</span></div>
          <div v-if="m.causa" class="hist__c">{{ m.causa }}</div>
        </li>
      </ol>
    </aside></Teleport>

    <ModalDetalleOT v-if="otAbierta" :ot-id="String(otAbierta)" @close="otAbierta = null; cargar()" />
    <ModalClaims v-if="verClaims" @close="verClaims = false" />
    <ModalArrastre v-if="verArrastre" @close="verArrastre = false" @cambio="alCambiarArrastre" />
    <ModalFacturar v-if="facturaOt" :ot="facturaOt" @close="facturaOt = null" @cambio="cambioFactura" />
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApi } from '../composables/useApi'
import { useAlCambiar } from '../composables/useCambios'
import { useAuthStore } from '../stores/useAuthStore'
import { useToast, errMsg } from '../composables/useToast'
import { usePdfGenerator } from '../composables/usePdfGenerator'
import { useResumen } from '../composables/useResumen'
import PanelIndicadores from '../components/tablero/PanelIndicadores.vue'
import ModalDetalleOT from '../components/asesor/ModalDetalleOT.vue'
import ModalArrastre from '../components/tablero/ModalArrastre.vue'
import ModalFacturar from '../components/tablero/ModalFacturar.vue'
import { estadoFacturacion, totales } from '../utils/facturacion'
import ModalClaims from '../components/tablero/ModalClaims.vue'
import { agruparPorEtapa, tiempoEnEtapa, titulo, filtrarTarjetas, MOVIMIENTO_TXT } from '../utils/tablero'
import { parseUtc } from '../utils/fechas'

const { fetchJSON } = useApi()
const authStore = useAuthStore()
const toast = useToast()
const { guardarOrdenCierreEnLegajo } = usePdfGenerator()
const permisos = computed(() => authStore.usuario?.permisos || [])
const tiene = (...ps) => ps.some(p => permisos.value.includes(p))
const puedeGestionar = computed(() => tiene('tablero_gestionar'))
const puedeFacturar = computed(() => tiene('factura_cargar'))
const puedeConfirmarRep = computed(() => tiene('repuesto_confirmar'))
const puedeCargarRep = computed(() => tiene('turno_gestionar', 'repuesto_solicitar', 'repuesto_confirmar'))
const puedeVerOt = computed(() => tiene('ot_ver_detalle'))

const fechaHora = (v) => {
  const d = parseUtc(v)
  return d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' }) : ''
}

const route = useRoute()
const router = useRouter()
const VISTAS = ['tablero', 'repuestos', 'facturas', 'indicadores']
const tab = ref(VISTAS.includes(route.query.vista) ? route.query.vista : 'tablero')
// La pestaña y el menú lateral van juntos: ?vista=repuestos | facturas (sin parámetro = tablero).
watch(() => route.query.vista, (v) => { const n = VISTAS.includes(v) ? v : 'tablero'; if (n !== tab.value) tab.value = n })
watch(tab, (t) => { if ((route.query.vista || 'tablero') !== t) router.replace({ path: route.path, query: t === 'tablero' ? {} : { vista: t } }) })
const datos = ref(null)
const cargando = ref(false)
const error = ref('')
const q = ref('')
const sel = ref(null)
const hist = ref(null)
const otAbierta = ref(null)
const nuevoRep = ref({ descripcion: '', cantidad: 1 })
const correoActivo = ref(false)

const repuestos = ref([])
const qRep = ref('')
const soloPend = ref(true)
const abiertos = ref(new Set())
const facturas = ref([])
const { refrescarResumen } = useResumen()
const facturaOt = ref(null)
const verClaims = ref(false)
const verArrastre = ref(false)
const soloArrastre = ref(false)
const arrastreTotal = ref(0)
const soloUrgentes = ref(false)
const filasFac = computed(() => (soloUrgentes.value ? facturas.value.filter(f => f.alerta) : facturas.value))
// Paginación: la lista de facturas puede ser larga. Al guardar una factura se queda en la misma página (no se vuelve a la primera);
// solo se vuelve a la primera al buscar o cambiar un filtro.
const POR_PAGINA_FAC = 40
const paginaFacN = ref(1)
const totalPaginasFac = computed(() => Math.max(1, Math.ceil(filasFac.value.length / POR_PAGINA_FAC)))
const paginaFac = computed(() => filasFac.value.slice((paginaFacN.value - 1) * POR_PAGINA_FAC, paginaFacN.value * POR_PAGINA_FAC))
watch(totalPaginasFac, (n) => { if (paginaFacN.value > n) paginaFacN.value = n })
const urgentes = computed(() => facturas.value.filter(f => f.alerta).length)
const sinControlar = computed(() => facturas.value.filter(f => !f.controlada).length)
const tot = computed(() => totales(facturas.value))
const cambioFactura = () => { cargarFacturas(); refrescarResumen() }
const moneda = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(Number(n) || 0)
const qFac = ref('')
const soloSinFactura = ref(true)
watch([qFac, soloSinFactura, soloUrgentes], () => { paginaFacN.value = 1 })
const borrador = ref({})

const columnas = computed(() => agruparPorEtapa(filtrarTarjetas(datos.value ? datos.value.tarjetas : [], q.value), datos.value ? datos.value.etapas : []))
// Pausado: una sección y un color por motivo (el orden es el de la lista).
const PAUSAS = [
  { sub: 'Aceptación de presupuesto', clase: 'pausa--presupuesto' },
  { sub: 'Trabajos de terceros', clase: 'pausa--terceros' },
  { sub: 'Espera de repuestos', clase: 'pausa--repuestos' },
  { sub: 'Pausa del mecánico', clase: 'pausa--mecanico' }
]
const pausaClase = (c) => (c.etapa === 'pausado' && (PAUSAS.find(p => p.sub === c.subestado) || {}).clase) || ''
const grupos = (clave) => {
  const lista = columnas.value[clave] || []
  if (clave !== 'pausado') return [{ titulo: '', clase: '', tarjetas: lista }]
  const gs = PAUSAS.map(p => ({ titulo: p.sub, clase: p.clase, tarjetas: lista.filter(c => c.subestado === p.sub) }))
  const otras = lista.filter(c => !PAUSAS.some(p => p.sub === c.subestado))
  if (otras.length) gs.push({ titulo: 'Otras pausas', clase: '', tarjetas: otras })
  return gs.filter(g => g.tarjetas.length)
}
const etapaTitulo = (c) => ((datos.value?.etapas || []).find(e => e.clave === c) || {}).titulo || c
const pendRep = computed(() => (datos.value ? datos.value.tarjetas.filter(t => t.rep_pend > 0).length : 0))
const sinFactura = computed(() => (datos.value ? datos.value.conteo.a_facturar : 0))
// Dos franjas para que entre en pantalla: lo previo a la OT y lo que ya está en el taller.
// Las columnas vacías se angostan y las que tienen tarjetas se reparten el ancho.
const PREVIAS = ['turno', 'n3', 'n2', 'n1', 'hoy', 'repuestos', 'diagnostico']
const bandas = computed(() => {
  const et = datos.value ? datos.value.etapas : []
  const arma = (titulo, lista) => ({
    titulo, etapas: lista,
    cols: lista.map(e => (columnas.value[e.clave] || []).length ? 'minmax(0, 1fr)' : 'minmax(0, .65fr)').join(' ')
  })
  return [arma('Antes de la OT', et.filter(e => PREVIAS.includes(e.clave))), arma('Con la OT en el taller', et.filter(e => !PREVIAS.includes(e.clave)))]
})
const pestanias = computed(() => [
  { clave: 'tablero', texto: 'Tablero', n: 0 },
  { clave: 'repuestos', texto: 'Repuestos', n: pendRep.value },
  { clave: 'facturas', texto: 'Facturas', n: sinFactura.value },
  { clave: 'indicadores', texto: 'Indicadores', n: 0 }
])

const cargar = async () => {
  cargando.value = true; error.value = ''
  try {
    datos.value = await fetchJSON('/tablero')
    if (sel.value) { const nueva = datos.value.tarjetas.find(t => t.clave === sel.value.clave); sel.value = nueva || null }
  } catch (e) { error.value = 'No se pudo cargar el tablero: ' + errMsg(e) }
  finally { cargando.value = false }
}
const cargarRepuestos = async () => {
  try { repuestos.value = await fetchJSON(`/tablero/repuestos?q=${encodeURIComponent(qRep.value)}${soloPend.value ? '&estado=pendientes' : ''}`) }
  catch (e) { toast.error(errMsg(e)) }
}
const cargarFacturas = async () => {
  try {
    const estado = soloArrastre.value ? '&estado=arrastre' : (soloSinFactura.value ? '&estado=pendientes' : '')
    facturas.value = await fetchJSON(`/tablero/facturas?q=${encodeURIComponent(qFac.value)}${estado}`)
    arrastreTotal.value = (await fetchJSON('/tablero/arrastre').catch(() => ({ total: 0 }))).total
  } catch (e) { toast.error(errMsg(e)) }
}
const alCambiarArrastre = () => { cargarFacturas(); refrescarResumen() }
const quitarArrastre = async (f) => {
  if (!confirm(`¿Sacar la OT ${f.ot} del arrastre? Vuelve a Facturación.`)) return
  try { await fetchJSON(`/tablero/arrastre/${encodeURIComponent(f.ot)}`, { method: 'DELETE' }); alCambiarArrastre() } catch (e) { toast.error(errMsg(e)) }
}
const alternarAbierto = (clave, ev) => { ev.target.open ? abiertos.value.add(clave) : abiertos.value.delete(clave) }

const abrir = async (c) => {
  sel.value = c; hist.value = null
  try { hist.value = await fetchJSON(`/tablero/tarjetas/${c.id}/historial`) } catch (e) { toast.error(errMsg(e)) }
}
const refrescarTodo = async () => {
  await cargar()
  if (tab.value === 'repuestos') await cargarRepuestos()
  if (tab.value === 'facturas') await cargarFacturas()
  if (sel.value) { try { hist.value = await fetchJSON(`/tablero/tarjetas/${sel.value.id}/historial`) } catch (_) { /* la tarjeta pudo salir del tablero */ } }
}
const accion = async (fn, ok) => {
  try { await fn(); if (ok) toast.success(ok); await refrescarTodo() } catch (e) { toast.error(errMsg(e)) }
}

const diagnostico = (hecho) => accion(() => fetchJSON(`/tablero/turnos/${sel.value.turno_id}/diagnostico`, { method: 'POST', body: JSON.stringify({ hecho }) }), hecho ? 'Diagnóstico registrado' : 'Diagnóstico reabierto')
const entregar = () => accion(async () => {
  const ot = sel.value.ot
  const r = await fetchJSON(`/tablero/tarjetas/${sel.value.id}/entregar`, { method: 'POST', body: '{}' })
  if (ot) guardarOrdenCierreEnLegajo(ot)   // la orden de cierre queda sola en el legajo (avisa si no se pudo)
  return r
}, 'Entregada')
const cargarRepuesto = () => accion(async () => {
  const r = await fetchJSON(`/tablero/turnos/${sel.value.turno_id}/repuestos`, { method: 'POST', body: JSON.stringify({ descripcion: nuevoRep.value.descripcion, cantidad: nuevoRep.value.cantidad }) })
  nuevoRep.value = { descripcion: '', cantidad: 1 }
  if (r.correo && !r.correo.enviado && correoActivo.value) toast.error(r.correo.motivo)
}, 'Repuesto cargado')
const confirmar = (i) => accion(() => fetchJSON(`/tablero/repuestos/${i.id}/confirmar`, { method: 'POST', body: JSON.stringify({ confirmado: !i.confirmado }) }))
const confirmarTodos = (f) => accion(() => fetchJSON(`/tablero/turnos/${f.turno_id}/repuestos/confirmar-todos`, { method: 'POST', body: JSON.stringify({ confirmado: true }) }), 'Todo confirmado')
const quitar = (i) => accion(() => fetchJSON(`/tablero/repuestos/${i.id}`, { method: 'DELETE' }), 'Repuesto quitado')
const pedirPorCorreo = (f) => accion(async () => {
  const r = await fetchJSON(`/tablero/turnos/${f.turno_id}/repuestos/pedir`, { method: 'POST', body: '{}' })
  if (!r.enviado) throw new Error(r.motivo)
}, 'Pedido enviado por correo')
const guardarFactura = (f) => accion(async () => {
  const r = await fetchJSON(`/tablero/facturas/${f.ot}`, { method: 'POST', body: JSON.stringify({ factura_nro: (borrador.value[f.ot] || '').trim() }) })
  borrador.value[f.ot] = ''
  if (r.aviso) toast.error(r.aviso)
  refrescarResumen()
}, 'Factura registrada')

watch(tab, (t) => { if (t === 'repuestos') cargarRepuestos(); if (t === 'facturas') cargarFacturas() })

onMounted(async () => {
  cargar()
  // Si se entra directo a una pestaña (por ejemplo desde el menú Facturación), su lista se carga al abrir.
  if (tab.value === 'repuestos') cargarRepuestos()
  if (tab.value === 'facturas') cargarFacturas()
  try { correoActivo.value = !!(await fetchJSON('/tablero/correo')).activo } catch (_) { /* solo el administrador lo ve */ }
})
// Se actualiza cuando hay algo nuevo (OT, turnos o repuestos), no por reloj.
useAlCambiar(['ot', 'turnos', 'repuestos'], () => { if (!otAbierta.value) return refrescarTodo() })
</script>

<style scoped>
.fac__marca { color: #fbbf24; font-weight: 600; }
.fac__marca--rech { color: #f87171; }
.fac__pag { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 12px 0 2px; }
.tp { display: grid; gap: 12px; max-width: 100%; min-width: 0; }
.tp > * { min-width: 0; }
.tp__top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.tp__titulo { margin: 0; }
.tp__sub { margin: 4px 0 0; color: var(--muted); font-size: .85rem; max-width: 720px; }
.tp__tabs { display: flex; gap: 6px; flex-wrap: wrap; flex-basis: 100%; order: 3; }
.tp__tab { background: var(--surface); border: 1px solid var(--border-soft); color: inherit; padding: 6px 14px; border-radius: 8px; cursor: pointer; font: inherit; }
.tp__tab--on { border-color: var(--primary, #3b82f6); background: rgba(59, 130, 246, .12); }
.tp__n { margin-left: 6px; background: var(--danger, #ef4444); color: #fff; border-radius: 10px; padding: 0 7px; font-size: .75rem; }
.tp__barra { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.tp__buscar { flex: 1; min-width: 240px; max-width: 520px; }
.tp__ayuda { color: var(--muted); font-size: .8rem; }
.tp__solo { display: flex; gap: 6px; align-items: center; font-size: .85rem; cursor: pointer; }
.tp__solo input { width: auto; }

.banda__tit { margin: 4px 0 6px; font-size: .8rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
.tp__tablero { display: grid; gap: 8px; align-items: start; }
.col { min-width: 0; background: var(--surface); border: 1px solid var(--border-soft); border-radius: 10px; display: flex; flex-direction: column; max-height: 46vh; }
.col__cab strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .85rem; }
.col__cab { gap: 4px; display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-bottom: 1px solid var(--border-soft); position: sticky; top: 0; }
.col__n { background: var(--border-soft); border-radius: 10px; padding: 0 8px; font-size: .78rem; }
.col__cuerpo { padding: 8px; display: grid; gap: 8px; overflow-y: auto; }
.col__vacia { color: var(--muted); text-align: center; margin: 4px 0; }
.col--pausado .col__cab { border-bottom-color: #f59e0b; }
.col--a_controlar .col__cab, .col--a_facturar .col__cab { border-bottom-color: #3b82f6; }
.col--listo .col__cab { border-bottom-color: #22c55e; }
.col--repuestos .col__cab, .col--diagnostico .col__cab { border-bottom-color: #a855f7; }

.tarj { text-align: left; background: var(--bg, #0f172a); border: 1px solid var(--border-soft); border-radius: 8px; padding: 8px 10px; color: inherit; font: inherit; cursor: pointer; display: grid; gap: 3px; }
.tarj:hover, .tarj--sel { border-color: var(--primary, #3b82f6); }
.tarj--gar { border-left: 3px solid #f59e0b; }
.tarj__fila { display: flex; justify-content: space-between; gap: 8px; }
.tarj__tiempo { color: var(--muted); font-size: .75rem; white-space: nowrap; }
.tarj__cli { font-size: .84rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tarj { overflow-wrap: anywhere; }
.tarj__uni, .tarj__sub { color: var(--muted); font-size: .78rem; }
.tarj__chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.chip { font-size: .7rem; padding: 1px 7px; border-radius: 10px; background: var(--border-soft); }
.chip--ok { background: rgba(34, 197, 94, .18); color: #4ade80; }
.chip--warn { background: rgba(245, 158, 11, .18); color: #fbbf24; }
.chip--pausa { background: rgba(245, 158, 11, .25); color: #fbbf24; font-weight: 600; }
.pausa--presupuesto { --pc: #3b82f6; }
.pausa--terceros { --pc: #ec4899; }
.pausa--repuestos { --pc: #f97316; }
.pausa--mecanico { --pc: #14b8a6; }
.tarj[class*='pausa--'] { border-left: 4px solid var(--pc); }
.chip[class*='pausa--'] { background: color-mix(in srgb, var(--pc) 22%, transparent); color: var(--pc); }
.grupo { display: flex; align-items: center; gap: 6px; margin: 6px 0 0; font-size: .78rem; font-weight: 700; color: var(--pc, inherit); }
.grupo__pt { width: 9px; height: 9px; border-radius: 50%; background: var(--pc, currentColor); display: inline-block; }

.tp__lista { padding: 12px; display: grid; gap: 10px; }
.fila { border: 1px solid var(--border-soft); border-radius: 8px; padding: 0 10px; }
.fila summary { cursor: pointer; padding: 9px 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.fila__cli { color: var(--muted); flex: 1; }
.fila__acc { display: flex; gap: 8px; padding: 8px 0 10px; }
.tabla { width: 100%; border-collapse: collapse; font-size: .88rem; }
.tabla th, .tabla td { padding: 6px 8px; border-bottom: 1px solid var(--border-soft); text-align: left; }
.tabla .num { text-align: right; } .tabla .c { text-align: center; }
.si-no { border: 0; border-radius: 6px; padding: 3px 14px; font-weight: 700; font: inherit; font-weight: 700; cursor: pointer; }
span.si-no { cursor: default; display: inline-block; }
.si-no--si { background: rgba(34, 197, 94, .2); color: #4ade80; }
.si-no--no { background: rgba(239, 68, 68, .18); color: #f87171; }
.fac { display: flex; gap: 6px; }
.fac__imp { margin-top: 4px; }
.fac__gar { background: var(--status-warn-bg); color: var(--status-warn-text); border-radius: 999px; padding: 0 8px; font-weight: 600; font-size: .75rem; }
.fac input { max-width: 190px; }
.fac .fac__monto { max-width: 150px; }
.fac__resumen { margin: 0 0 10px; font-size: .9rem; display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
.fac__urg { background: rgba(239, 68, 68, .2); color: #f87171; border-radius: 999px; padding: 2px 12px; font-weight: 700; }
.fac__ctl { background: rgba(59, 130, 246, .18); color: #60a5fa; border-radius: 999px; padding: 2px 12px; font-weight: 600; }
.fila--urgente td { background: rgba(239, 68, 68, .08); }
.fila--urgente td:first-child { box-shadow: inset 3px 0 0 #ef4444; }
.fac__punto { width: 28px; }
.punto { display: inline-block; min-width: 20px; height: 20px; line-height: 20px; border-radius: 50%; background: #e5484d; color: #fff; font-size: .75rem; font-weight: 800; text-align: center; }
.est { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: .78rem; font-weight: 650; }
.est--azul { background: rgba(59, 130, 246, .18); color: #60a5fa; }
.est--verde { background: rgba(34, 197, 94, .18); color: #4ade80; }
.est--rojo { background: rgba(239, 68, 68, .2); color: #f87171; }
.est--ambar { background: rgba(245, 158, 11, .2); color: #fbbf24; }
.est--gris { background: var(--border-soft); color: var(--muted); }
.tabla .r { text-align: right; }

.det { position: fixed; right: 0; top: var(--topbar-h, 64px); bottom: 0; width: min(400px, 100vw); background: var(--surface); border-left: 1px solid var(--border-soft); box-shadow: -8px 0 24px rgba(0, 0, 0, .35); padding: 14px; overflow-y: auto; z-index: 120; display: grid; gap: 10px; align-content: start; }
.det__cab { display: flex; justify-content: space-between; gap: 8px; }
.det__etapa { margin: 0; }
.det__acc { display: flex; gap: 6px; flex-wrap: wrap; }
.det h4 { margin: 6px 0 0; }
.det__rep-fila { display: flex; gap: 6px; }
.det__rep-fila input { flex: 1; } .det__rep-fila .cant { flex: 0 0 64px; }
.hist { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; border-left: 2px solid var(--border-soft); padding-left: 12px; }
.hist__t { font-weight: 600; } .hist__s { color: var(--muted); font-size: .8rem; } .hist__c { font-size: .8rem; }
.sub { color: var(--muted); font-size: .8rem; }
</style>
