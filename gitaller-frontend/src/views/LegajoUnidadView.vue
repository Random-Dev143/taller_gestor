<template>
  <div class="lu">
    <div class="lu__top">
      <router-link to="/clientes" class="btn btn-ghost btn-sm">← Clientes y unidades</router-link>
    </div>

    <div v-if="cargando" class="loading-state"><div class="spinner"></div>Cargando legajo...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>

    <template v-else-if="data">
      <header class="card lu__cab">
        <div>
          <div class="lu__patente">{{ data.unidad.patente }}</div>
          <div class="lu__modelo" :title="$unidadCompleta(data.unidad.unidad)">{{ $modelo(data.unidad.unidad) }}</div>
        </div>
        <dl class="lu__datos">
          <div><dt>Cliente</dt><dd>{{ data.unidad.cliente }}</dd></div>
          <div v-if="data.unidad.chasis"><dt>Chasis</dt><dd>{{ data.unidad.chasis }}</dd></div>
          <div v-if="contacto"><dt>Contacto</dt><dd>{{ contacto }}</dd></div>
          <div v-if="data.unidad.telefono || data.unidad.cliente_telefono"><dt>Teléfono</dt><dd>{{ data.unidad.telefono || data.unidad.cliente_telefono }}</dd></div>
        </dl>
        <button type="button" class="btn btn-secondary btn-sm" @click="descargarLegajo(`/ot-documentos/unidad/${encodeURIComponent(data.unidad.patente)}/zip`)">Descargar legajo completo</button>
        <BotonExportar :titulo="`Legajo de la unidad ${data.unidad.patente}`" :subtitulo="`${data.unidad.cliente} · ${$modelo(data.unidad.unidad)}`" :nombre="`legajo-${data.unidad.patente}`" :hojas="hojasExport" />
      </header>

      <div class="lu__kpis">
        <div class="kpi"><small>Órdenes de trabajo</small><strong>{{ data.resumen.total_ots }}</strong><span v-if="data.resumen.ots_abiertas">{{ data.resumen.ots_abiertas }} en taller</span></div>
        <div class="kpi"><small>Primera / última visita</small><strong>{{ fecha(data.resumen.primera_visita) }}</strong><span>{{ fecha(data.resumen.ultima_visita) }}</span></div>
        <div class="kpi"><small>Último kilometraje</small><strong>{{ data.resumen.km_ultimo != null ? numero(data.resumen.km_ultimo) + ' km' : '—' }}</strong></div>
        <div class="kpi"><small>Horas de taller</small><strong>{{ numero(data.resumen.horas_empleadas, 1) }} h</strong></div>
        <div class="kpi"><small>Facturado al cliente</small><strong>{{ moneda(data.resumen.facturado) }}</strong><span v-if="data.resumen.garantias || data.resumen.retrabajos">{{ data.resumen.garantias }} garantía(s) · {{ data.resumen.retrabajos }} retrabajo(s)</span></div>
      </div>

      <p v-if="data.turnos_pendientes.length" class="lu__aviso">
        <AppIcon name="calendar" /> Tiene un turno próximo: {{ fechaHora(data.turnos_pendientes[0].fecha_hora) }}<template v-if="data.turnos_pendientes[0].motivo"> · {{ data.turnos_pendientes[0].motivo }}</template>
      </p>

      <EstadoCuentaCliente v-if="data.unidad.cliente_id" :key="`ec-${data.unidad.cliente_id}`" :cliente-id="data.unidad.cliente_id" />
      <FichaServicio :key="data.unidad.patente" :patente="data.unidad.patente" />

      <nav class="lu__tabs" role="tablist">
        <button v-for="t in pestanias" :key="t.clave" role="tab" :aria-selected="tab === t.clave" :class="{ on: tab === t.clave }" @click="tab = t.clave">
          {{ t.texto }} <span class="lu__n">{{ t.n }}</span>
        </button>
      </nav>

      <!-- ═══ Cronología ═══ -->
      <section v-if="tab === 'cronologia'" class="card">
        <p v-if="!meses.length" class="empty-state">Todavía no hay movimientos para esta unidad.</p>
        <div v-else class="lu__acc">
          <button class="btn btn-ghost btn-sm" @click="abrirTodas">Desplegar todo</button>
          <button class="btn btn-ghost btn-sm" @click="desplegadas = []">Plegar todo</button>
        </div>
        <div v-for="g in meses" :key="g.clave" class="lu__mes">
          <h4>{{ g.titulo }}</h4>
          <ol class="lu__linea">
            <li v-for="it in g.items" :key="it.ot ? 'ot' + it.ot : 'ev' + it.evento.fecha + it.evento.titulo" :class="it.tipo === 'ot' ? 'ev ev--ot ev--grupo' : `ev ev--${it.evento.tipo}`">
              <template v-if="it.tipo === 'evento'">
                <span class="ev__punto"><AppIcon :name="iconoDe(it.evento.tipo)" /></span>
                <div class="ev__cuerpo">
                  <div class="ev__tit">{{ it.evento.titulo }}</div>
                  <div v-if="it.evento.detalle" class="ev__det">{{ it.evento.detalle }}</div>
                </div>
                <div class="ev__cuando">{{ fechaHora(it.evento.fecha) }}</div>
              </template>
              <template v-else>
                <span class="ev__punto"><AppIcon name="clipboard" /></span>
                <div class="ev__cuerpo">
                  <button class="ev__cab" :aria-expanded="estaDesplegada(it.ot)" @click="alternar(it.ot)">
                    <span class="ev__flecha">{{ estaDesplegada(it.ot) ? '▾' : '▸' }}</span>
                    <strong>OT {{ it.ot }}</strong>
                    <span v-if="it.estado" :class="['pill', it.estado === 'Finalizada' ? 'pill--ok' : 'pill--prog']">{{ it.estado }}</span>
                    <span v-if="it.garantia" class="pill pill--warn">Garantía</span>
                    <span v-if="it.retrabajo" class="pill pill--warn">Retrabajo</span>
                    <span class="ev__rango">{{ fechaHora(it.inicio) }} → {{ it.fin ? fechaHora(it.fin) : 'en curso' }}</span>
                  </button>
                  <div v-if="it.descripcion" class="ev__det ev__desc">{{ it.descripcion }}</div>
                  <div v-if="estaDesplegada(it.ot)" class="ev__abierto">
                    <ol class="ev__sub">
                      <li v-for="(e, i) in it.hitos" :key="'h' + i"><span class="ev__subpunto"><AppIcon :name="iconoDe(e.tipo)" /></span>
                        <div><div class="ev__tit">{{ e.titulo }}</div><div v-if="e.detalle" class="ev__det">{{ e.detalle }}</div></div>
                        <div class="ev__cuando">{{ fechaHora(e.fecha) }}</div></li>
                    </ol>
                    <template v-if="it.otros.length">
                      <h5 class="ev__otros">Otros movimientos</h5>
                      <ol class="ev__sub ev__sub--otros">
                        <li v-for="(e, i) in it.otros" :key="'o' + i"><span class="ev__subpunto"><AppIcon :name="iconoDe(e.tipo)" /></span>
                          <div><div class="ev__tit">{{ e.titulo }}</div><div v-if="e.detalle" class="ev__det">{{ e.detalle }}</div></div>
                          <div class="ev__cuando">{{ fechaHora(e.fecha) }}</div></li>
                      </ol>
                    </template>
                    <button class="ev__ot" @click="irAOt(it.ot)">Ver la OT completa</button>
                  </div>
                </div>
              </template>
            </li>
          </ol>
        </div>
      </section>

      <!-- ═══ OT ═══ -->
      <section v-else-if="tab === 'ots'" class="lu__ots">
        <p v-if="!data.ordenes.length" class="card empty-state">Esta unidad todavía no tiene OT.</p>
        <article v-for="o in data.ordenes" :id="`ot-${o.ot}`" :key="o.ot" :class="['card', 'ot', { 'ot--anulada': o.anulada }]">
          <button class="ot__cab" :aria-expanded="abierta === o.ot" @click="abierta = abierta === o.ot ? null : o.ot">
            <strong class="ot__num">OT {{ o.ot }}</strong>
            <span :class="['pill', o.estado_actual === 'Finalizada' ? 'pill--ok' : 'pill--prog']">{{ o.anulada ? 'Anulada' : o.estado_actual }}</span>
            <span v-if="o.es_garantia" class="pill pill--warn">Garantía</span>
            <span v-if="o.es_retrabajo" class="pill pill--warn">Retrabajo</span>
            <span class="ot__fechas">{{ fecha(o.fecha_apertura) }}<template v-if="o.fecha_cierre"> → {{ fecha(o.fecha_cierre) }}</template></span>
            <span class="ot__km" v-if="o.kilometraje">{{ o.kilometraje }} km</span>
            <span class="ot__monto">{{ moneda(o.facturado) }}</span>
          </button>
          <div v-if="abierta === o.ot" class="ot__det">
            <div class="ot__grid">
              <div><small>Asesor</small><strong>{{ o.asesor || '—' }}</strong></div>
              <div><small>Horas asignadas / empleadas / facturadas</small><strong>{{ numero(o.tiempo_asignado_horas, 1) }} / {{ numero(o.tiempo_empleado_horas, 1) }} / {{ numero(o.tiempo_facturado_horas, 1) }} h</strong></div>
              <div><small>Repuestos</small><strong>{{ moneda(o.monto_repuestos) }}</strong></div>
              <div><small>Mano de obra</small><strong>{{ moneda(o.monto_mano_obra) }}</strong></div>
              <div v-if="o.turno"><small>Turno</small><strong>{{ fechaHora(o.turno.fecha_hora) }}</strong></div>
              <div v-if="o.ot_retrabajo_origen"><small>Retrabajo de</small><strong>OT {{ o.ot_retrabajo_origen }}</strong></div>
            </div>
            <p v-if="o.causa" class="ot__causa"><small>Causa / explicación</small>{{ o.causa }}</p>
            <p v-if="o.anulada" class="ot__causa"><small>Anulada</small>{{ o.anulada_motivo }}</p>

            <h5>Tareas</h5>
            <p v-if="!o.actividades.length" class="vacio">Sin tareas registradas.</p>
            <table v-else class="tabla-min"><thead><tr><th>Tarea</th><th>Mecánico</th><th class="num">Estimado</th><th class="num">Real</th><th>Estado</th></tr></thead>
              <tbody><tr v-for="a in o.actividades" :key="a.id"><td>{{ a.descripcion }}</td><td>{{ a.mecanico || '—' }}</td><td class="num">{{ numero(a.tiempo_estimado, 1) }} h</td><td class="num">{{ numero(a.tiempo_real, 1) }} h</td><td>{{ a.estado }}</td></tr></tbody></table>

            <h5>Repuestos usados</h5>
            <p v-if="!o.repuestos.length" class="vacio">Sin repuestos registrados.</p>
            <table v-else class="tabla-min"><thead><tr><th>NP</th><th>Descripción</th><th class="num">Cant.</th><th class="num">Importe</th><th>Estado</th></tr></thead>
              <tbody><tr v-for="c in o.repuestos" :key="c.id"><td>{{ c.np || '—' }}</td><td>{{ c.descripcion }}</td><td class="num">{{ c.cantidad }}</td><td class="num">{{ moneda(c.venta_total) }}</td><td>{{ c.estado }}</td></tr></tbody></table>

            <h5>Documentos</h5>
            <p v-if="!o.documentos.length" class="vacio">Sin documentos.</p>
            <ul v-else class="lu__docs"><li v-for="d in o.documentos" :key="d.id"><DocFila :d="d" :puede-ver="puedeVerDocs" @ver="verPdf" @ubicacion="abrirUbicacion" /></li></ul>
          </div>
        </article>
      </section>

      <!-- ═══ Documentos ═══ -->
      <section v-else-if="tab === 'documentos'" class="card">
        <p v-if="!data.documentos.length" class="empty-state">Todavía no hay documentos cargados en las OT de esta unidad.</p>
        <ul v-else class="lu__docs"><li v-for="d in data.documentos" :key="d.id"><DocFila :d="d" :con-ot="true" :puede-ver="puedeVerDocs" @ver="verPdf" @ubicacion="abrirUbicacion" /></li></ul>
      </section>

      <!-- ═══ Repuestos ═══ -->
      <section v-else-if="tab === 'repuestos'" class="card">
        <p v-if="!data.repuestos.length" class="empty-state">No hay repuestos registrados en las OT de esta unidad.</p>
        <div v-else class="table-wrapper">
          <table><thead><tr><th>NP</th><th>Descripción</th><th class="num">Cantidad</th><th class="num">Veces</th><th class="num">Importe</th><th>Última vez</th></tr></thead>
            <tbody><tr v-for="p in data.repuestos" :key="p.np + p.descripcion"><td>{{ p.np || '—' }}</td><td>{{ p.descripcion }}</td><td class="num">{{ p.cantidad }}</td><td class="num">{{ p.veces }}</td><td class="num">{{ moneda(p.venta_total) }}</td>
              <td>{{ fecha(p.ultima_fecha) }} · <button class="ev__ot" @click="irAOt(p.ultima_ot)">OT {{ p.ultima_ot }}</button></td></tr></tbody></table>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, nextTick, h, defineComponent } from 'vue'
import { useRoute } from 'vue-router'
import { useApi } from '../composables/useApi'
import { usePdfOutput } from '../composables/usePdfOutput'
import { useUbicacionDocumento, esEscritorio } from '../composables/useUbicacionDocumento'
import FichaServicio from '../components/crm/FichaServicio.vue'
import EstadoCuentaCliente from '../components/finanzas/EstadoCuentaCliente.vue'
import { useToast, errMsg } from '../composables/useToast'
import { useAuthStore } from '../stores/useAuthStore'
import { parseUtc } from '../utils/fechas'
import BotonExportar from '../components/common/BotonExportar.vue'
import { hojaAutomatica, hojaDeResumen } from '../utils/exportar.js'
import { moneda, numero } from '../utils/formato'
import { etiquetaTipo } from '../utils/tiposLegajo'
import { TIPOS_EVENTO, armarCronologia, agruparItemsPorMes } from '../utils/legajoUnidad'

const route = useRoute()
const { fetchJSON, API_BASE, getToken } = useApi()
const toast = useToast()
const authStore = useAuthStore()

const data = ref(null)
const cargando = ref(true)
const error = ref('')
const tab = ref('cronologia')
const desplegadas = ref([])   // OT desplegadas en la cronología (por defecto todas colapsadas)
const abierta = ref(null)

const fecha = (v) => (parseUtc(v) ? parseUtc(v).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : '—')
const fechaHora = (v) => (parseUtc(v) ? parseUtc(v).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) : '—')
const iconoDe = (tipo) => (TIPOS_EVENTO.find(t => t.clave === tipo) || {}).icono || 'info'

// Legajo completo para exportar: datos, resumen, OT con sus tareas, repuestos y cronología.
const hojasExport = computed(() => {
  const x = data.value; if (!x) return []
  const tareas = x.ordenes.flatMap(o => (o.actividades || []).map(a => ({ ot: o.ot, tarea: a.descripcion, mecanico: a.mecanico, tiempo_estimado: a.tiempo_estimado, tiempo_real: a.tiempo_real, estado: a.estado })))
  const piezas = x.ordenes.flatMap(o => (o.repuestos || []).map(c => ({ ot: o.ot, np: c.np, descripcion: c.descripcion, cantidad: c.cantidad, importe: c.venta_total, estado: c.estado })))
  return [
    hojaDeResumen('Unidad', { patente: x.unidad.patente, modelo: x.unidad.unidad, cliente: x.unidad.cliente, chasis: x.unidad.chasis, telefono: x.unidad.telefono || x.unidad.cliente_telefono }),
    hojaDeResumen('Resumen', x.resumen),
    hojaAutomatica('Órdenes', x.ordenes),
    hojaAutomatica('Tareas', tareas), hojaAutomatica('Repuestos por OT', piezas),
    hojaAutomatica('Repuestos usados', x.repuestos), hojaAutomatica('Cronología', x.cronologia)
  ].filter(h => h.filas.length)
})
const contacto = computed(() => [data.value?.unidad.contacto_nombre, data.value?.unidad.contacto_apellido].filter(Boolean).join(' '))
const meses = computed(() => agruparItemsPorMes(armarCronologia(data.value?.cronologia || [], data.value?.ordenes || [])))
const estaDesplegada = (ot) => desplegadas.value.includes(ot)
const alternar = (ot) => { desplegadas.value = estaDesplegada(ot) ? desplegadas.value.filter(x => x !== ot) : [...desplegadas.value, ot] }
const abrirTodas = () => { desplegadas.value = (data.value?.ordenes || []).map(o => o.ot) }
const pestanias = computed(() => [
  { clave: 'cronologia', texto: 'Cronología', n: data.value.cronologia.length },
  { clave: 'ots', texto: 'Órdenes de trabajo', n: data.value.ordenes.length },
  { clave: 'documentos', texto: 'Documentos', n: data.value.documentos.length },
  { clave: 'repuestos', texto: 'Repuestos usados', n: data.value.repuestos.length }
])
// Mismos permisos con los que el servidor deja ver los documentos de una OT ('ot_documento_ver' no existe: el botón nunca aparecía).
const puedeVerDocs = computed(() => ['turno_ver', 'turno_gestionar', 'ot_ver_detalle', 'ot_documento_subir'].some(p => (authStore.usuario?.permisos || []).includes(p)))

const irAOt = async (ot) => {
  tab.value = 'ots'; abierta.value = String(ot)
  await nextTick()
  document.getElementById(`ot-${ot}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

const { previsualizarPDF } = usePdfOutput()
const { abrirUbicacion, descargarLegajo } = useUbicacionDocumento()
const verPdf = async (d) => {
  try {
    const res = await fetch(`${API_BASE}/ot-documentos/item/${d.id}/archivo`, { headers: { Authorization: `Bearer ${getToken()}` } })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo abrir el archivo')
    await previsualizarPDF(await res.blob(), d.nombre_original || `${d.tipo || 'documento'}.pdf`)   // app: visor integrado; web: pestaña nueva
  } catch (e) { toast.error(errMsg(e)) }
}

// Una fila de documento, usada en la OT y en la pestaña de documentos.
const DocFila = defineComponent({
  props: { d: Object, conOt: Boolean, puedeVer: Boolean },
  emits: ['ver', 'ubicacion'],
  setup(props, { emit }) {
    return () => h('div', { class: 'doc' }, [
      h('span', { class: 'doc__tit' }, [
        props.d.tipo === 'presupuesto' ? `Presupuesto v${props.d.version}${props.d.es_revision ? ' (revisión)' : ''}` : etiquetaTipo(props.d.tipo),
        props.conOt ? ` · OT ${props.d.ot}` : '', props.d.nombre_original ? ` · ${props.d.nombre_original}` : ''
      ]),
      props.d.monto ? h('span', { class: 'doc__monto' }, moneda(props.d.monto)) : null,
      props.d.tipo === 'presupuesto' ? h('span', { class: 'pill' }, String(props.d.estado_presupuesto).replace('_', ' ')) : null,
      h('span', { class: 'doc__f' }, fechaHora(props.d.subido_en)),
      props.puedeVer ? h('button', { class: 'btn btn-outline btn-sm', onClick: () => emit('ver', props.d) }, props.d.tipo === 'foto' ? 'Ver foto' : 'Ver PDF') : null,
      props.puedeVer && esEscritorio() ? h('button', { class: 'btn btn-outline btn-sm', onClick: () => emit('ubicacion', props.d) }, 'Abrir ubicación') : null
    ])
  }
})

onMounted(async () => {
  try {
    data.value = await fetchJSON(`/unidades/${encodeURIComponent(route.params.patente)}/legajo`)
    if (route.query.ot) irAOt(route.query.ot)
  } catch (e) { error.value = errMsg(e) }
  finally { cargando.value = false }
})
</script>

<style scoped>
.lu { display: grid; gap: 14px; max-width: 1100px; margin: 0 auto; }
.lu__cab { display: flex; gap: 24px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.lu__patente { font-family: var(--font-mono); font-size: 1.7rem; font-weight: 800; letter-spacing: .04em; }
.lu__modelo { color: var(--text-soft); font-weight: 600; }
.lu__datos { display: flex; gap: 22px; flex-wrap: wrap; margin: 0; }
.lu__datos dt { font-size: .74rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
.lu__datos dd { margin: 0; font-weight: 600; }
.lu__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
.kpi { background: var(--surface); border: 1px solid var(--border-soft); border-radius: var(--radius); padding: 12px 14px; display: grid; gap: 2px; }
.kpi small { color: var(--muted); font-size: .76rem; }
.kpi strong { font-size: 1.25rem; }
.kpi span { font-size: .8rem; color: var(--text-soft); }
.lu__aviso { margin: 0; padding: 10px 14px; border-radius: var(--radius); background: var(--warning-light); color: var(--warning); font-weight: 600; display: flex; gap: 8px; align-items: center; }
.lu__tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border); overflow-x: auto; }
.lu__tabs button { background: none; border: 0; padding: 10px 14px; font: inherit; font-weight: 600; color: var(--muted); cursor: pointer; border-bottom: 3px solid transparent; white-space: nowrap; }
.lu__tabs button.on { color: var(--primary-text); border-bottom-color: var(--primary); }
.lu__n { background: var(--chip-bg); border-radius: 20px; padding: 1px 8px; font-size: .78rem; margin-left: 4px; }
.lu__chips { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.chip { display: inline-flex; gap: 6px; align-items: center; border: 1px solid var(--border); background: var(--surface); border-radius: 20px; padding: 4px 12px; font: inherit; font-size: .85rem; cursor: pointer; }
.chip.on { background: var(--primary-light); border-color: var(--primary); color: var(--primary-text); }
.lu__mes h4 { margin: 14px 0 6px; text-transform: capitalize; color: var(--text-soft); }
.lu__linea { list-style: none; margin: 0; padding: 0 0 0 16px; border-left: 2px solid var(--border-soft); display: grid; gap: 10px; }
.ev { display: grid; grid-template-columns: 1fr auto; gap: 12px; position: relative; }
.ev__punto { position: absolute; left: -29px; top: 0; width: 24px; height: 24px; border-radius: 50%; background: var(--surface); border: 2px solid var(--border); display: grid; place-items: center; color: var(--muted); }
.ev__punto svg { width: 13px; height: 13px; }
.ev--ot .ev__punto { border-color: var(--primary); color: var(--primary); }
.ev--documento .ev__punto { border-color: var(--violet); color: var(--violet); }
.ev--repuesto .ev__punto { border-color: var(--amber); color: var(--amber); }
.ev--tarea .ev__punto { border-color: var(--success); color: var(--success); }
.lu__acc { display: flex; gap: 6px; justify-content: flex-end; margin-bottom: 6px; }
.ev--grupo { grid-template-columns: 1fr; }
.ev__cab { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: pointer; text-align: left; }
.ev__flecha { color: var(--muted); width: 12px; }
.ev__rango { color: var(--muted); font-size: .84rem; }
.ev__desc { margin: 2px 0 0 20px; }
.ev__abierto { margin: 8px 0 0 20px; padding: 8px 12px; border-left: 2px solid var(--border-soft); display: grid; gap: 8px; }
.ev__sub { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.ev__sub li { display: grid; grid-template-columns: 22px 1fr auto; gap: 8px; align-items: start; }
.ev__subpunto { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--border); display: grid; place-items: center; color: var(--muted); }
.ev__subpunto svg { width: 11px; height: 11px; }
.ev__abierto > .ev__ot { justify-self: start; }
.ev__otros { margin: 4px 0 0; color: var(--muted); font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; }
.ev__sub--otros { opacity: .85; }
.ev__tit { font-weight: 600; }
.ev__det { font-size: .86rem; color: var(--text-soft); }
.ev__cuando { font-size: .82rem; color: var(--muted); text-align: right; display: grid; gap: 2px; justify-items: end; }
.ev__ot { background: none; border: 0; padding: 0; color: var(--primary-text); font: inherit; font-weight: 600; cursor: pointer; text-decoration: underline; }
.lu__ots { display: grid; gap: 10px; }
.ot { padding: 0; overflow: hidden; }
.ot--anulada { opacity: .7; }
.ot__cab { width: 100%; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 12px 16px; background: none; border: 0; font: inherit; text-align: left; cursor: pointer; }
.ot__num { font-size: 1.05rem; }
.ot__fechas, .ot__km { color: var(--text-soft); font-size: .88rem; }
.ot__monto { margin-left: auto; font-weight: 700; }
.pill { font-size: .76rem; font-weight: 700; padding: 2px 10px; border-radius: 20px; background: var(--chip-bg); text-transform: capitalize; }
.pill--ok { background: var(--status-done-bg); color: var(--status-done-text); }
.pill--prog { background: var(--status-progress-bg); color: var(--status-progress-text); }
.pill--warn { background: var(--status-warn-bg); color: var(--status-warn-text); }
.ot__det { padding: 4px 16px 16px; border-top: 1px solid var(--border-soft); display: grid; gap: 8px; }
.ot__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin-top: 8px; }
.ot__grid small, .ot__causa small { display: block; color: var(--muted); font-size: .74rem; text-transform: uppercase; letter-spacing: .04em; }
.ot__causa { margin: 0; }
.ot__det h5 { margin: 10px 0 2px; }
.vacio { margin: 0; color: var(--muted); font-size: .88rem; }
.tabla-min { width: 100%; border-collapse: collapse; font-size: .88rem; }
.tabla-min th, .tabla-min td { padding: 6px 8px; border-bottom: 1px solid var(--border-soft); text-align: left; }
.tabla-min .num, th.num, td.num { text-align: right; }
.lu__docs { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.doc { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 8px 10px; border: 1px solid var(--border-soft); border-radius: var(--radius-sm); }
.doc__tit { font-weight: 600; flex: 1 1 220px; }
.doc__f { color: var(--muted); font-size: .82rem; }
.doc__monto { font-weight: 700; }
@media (max-width: 640px) { .ev { grid-template-columns: 1fr; } .ev__cuando { text-align: left; justify-items: start; } }
</style>
