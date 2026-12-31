<template>
  <section class="pl">
    <div class="pl__barra">
      <div class="pl__chips" role="group" aria-label="Tipo de llamada">
        <button v-for="t in filtros" :key="t.clave" class="chip" :class="{ on: tipo === t.clave }" @click="elegirTipo(t.clave)">
          {{ t.texto }} <span v-if="t.n" class="pl__n">{{ t.n }}</span>
        </button>
      </div>
      <div class="pl__nav">
        <label class="check-line"><input type="checkbox" v-model="mias" @change="cargar" /> Solo las mías</label>
        <BotonExportar titulo="Llamadas de posventa" :subtitulo="filtros.find(x => x.clave === tipo)?.texto || ''" :columnas="columnasExport" :filas="filasExport" />
        <div class="pl__modo" role="group" aria-label="Vista">
          <button class="btn btn-sm" :class="modo === 'calendario' ? 'btn-primary' : 'btn-ghost'" @click="modo = 'calendario'">Calendario</button>
          <button class="btn btn-sm" :class="modo === 'lista' ? 'btn-primary' : 'btn-ghost'" @click="modo = 'lista'">Lista</button>
        </div>
        <template v-if="modo === 'calendario'">
          <button class="btn btn-ghost btn-sm" @click="mover(-7)" aria-label="Semana anterior">←</button>
          <button class="btn btn-ghost btn-sm" @click="irAHoy">Hoy</button>
          <button class="btn btn-ghost btn-sm" @click="mover(7)" aria-label="Semana siguiente">→</button>
        </template>
      </div>
    </div>

    <div v-if="otraMarca.length && (tipo === '' || tipo === 'encuesta')" v-can="'crm_gestionar'" class="pl__marca" role="status">
      <span><strong>{{ otraMarca.length }}</strong> encuesta(s) pendiente(s) de unidades de otra marca ({{ resumenMarca }}).</span>
      <template v-if="!confirmandoMarca">
        <button class="btn btn-secondary btn-sm" @click="confirmandoMarca = true">Descartarlas…</button>
      </template>
      <template v-else>
        <span>¿Descartar las {{ otraMarca.length }} con la causa «Otra marca»?</span>
        <button class="btn btn-primary btn-sm" :disabled="descartandoMarca" @click="descartarOtraMarca">Sí, descartar</button>
        <button class="btn btn-ghost btn-sm" :disabled="descartandoMarca" @click="confirmandoMarca = false">No</button>
      </template>
    </div>

    <div v-if="cargando && !cal" class="loading-state"><div class="spinner"></div>Armando la lista de llamadas...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>

    <!-- Calendario semanal -->
    <div v-else-if="modo === 'calendario' && cal" class="pl__cal">
      <div v-if="cal.vencidos.length" class="pl__dia pl__dia--atrasadas">
        <header><strong>Atrasadas</strong><span class="pl__n">{{ cal.vencidos.length }}</span></header>
        <button v-for="it in cal.vencidos" :key="it.id" class="pl__item" :class="'pl__item--' + it.tipo" @click="abierta = it">
          <strong>{{ it.cliente }}</strong>
          <span>{{ it.patente ? it.patente + ' · ' : '' }}{{ textoSeguimiento(it.tipo) }}</span>
          <small v-if="it.tipo === 'turno'" class="pl__turno-hora">Turno {{ fechaHoraTurno(it.datos.fecha_hora) }}</small>
          <small>{{ textoDia(it.fecha_objetivo, cal.hoy) }}</small>
        </button>
      </div>
      <div v-for="d in cal.dias" :key="d.fecha" class="pl__dia" :class="{ 'pl__dia--hoy': d.fecha === cal.hoy }">
        <header><strong>{{ nombreDia(d.fecha) }}</strong><span v-if="d.items.length" class="pl__n">{{ d.items.length }}</span></header>
        <p v-if="!d.items.length" class="pl__vacio">—</p>
        <button v-for="it in d.items" :key="it.id" class="pl__item" :class="'pl__item--' + it.tipo" @click="abierta = it">
          <strong>{{ it.cliente }}</strong>
          <span>{{ it.patente ? it.patente + ' · ' : '' }}{{ textoSeguimiento(it.tipo) }}</span>
          <small v-if="it.tipo === 'turno'" class="pl__turno-hora">Turno {{ fechaHoraTurno(it.datos.fecha_hora) }}</small>
          <small v-if="it.intentos">{{ it.intentos }} intento(s)</small>
        </button>
      </div>
    </div>

    <!-- Lista -->
    <div v-else-if="modo === 'lista'" class="card">
      <p v-if="!lista.length" class="empty-state">No hay llamadas pendientes para este filtro. 🎉</p>
      <div v-else class="table-wrapper">
        <table>
          <thead><tr><th>Llamar</th><th>Motivo</th><th>Cliente</th><th>Unidad</th><th>Teléfono</th><th>Detalle</th><th></th></tr></thead>
          <tbody>
            <tr v-for="it in lista" :key="it.id" :class="{ 'pl__vencida': it.vencido }">
              <td>{{ fechaCorta(it.fecha_objetivo) }}<small class="sub"> · {{ textoDia(it.fecha_objetivo, hoy) }}</small></td>
              <td><span class="pl__tipo" :class="'pl__tipo--' + it.tipo">{{ textoSeguimiento(it.tipo) }}</span></td>
              <td>{{ it.cliente }}</td>
              <td><span class="patente">{{ it.patente }}</span> <span class="sub" :title="$unidadCompleta(it.unidad)">{{ $modelo(it.unidad) }}</span></td>
              <td>{{ it.telefono || '—' }}</td>
              <td class="sub">{{ detalle(it) }}</td>
              <td><button class="btn btn-sm btn-primary" @click="abierta = it">Llamar</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <ModalLlamada v-if="abierta" :seguimiento="abierta" @close="abierta = null" @hecho="abierta = null; cargar()" />
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import ModalLlamada from './ModalLlamada.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { textoSeguimiento, textoDia, MOTIVOS_VENCIMIENTO } from '../../utils/crm.js'
import { hoyIso, fechaCorta } from '../../utils/esperas.js'
import { lunesDe, sumarDias } from '../../utils/lineaTiempo.js'
import { parseUtc } from '../../utils/fechas'

const emit = defineEmits(['cambio'])
const { fetchJSON } = useApi()
const toast = useToast()
const hoy = hoyIso()
const route = useRoute(), router = useRouter()
const TIPOS_VALIDOS = ['turno', 'servicio', 'pdi', 'presupuesto', 'encuesta', 'inactivo']
const tipoDeRuta = () => (TIPOS_VALIDOS.includes(route.query.tipo) ? route.query.tipo : '')
// El tipo de llamada vive en la dirección (?tipo=presupuesto): así los accesos directos del menú abren la lista ya filtrada y se puede volver con "atrás".
const tipo = ref(tipoDeRuta()), mias = ref(false), modo = ref('calendario')
const elegirTipo = (t) => router.replace({ query: { ...route.query, tipo: t || undefined } })
watch(() => route.query.tipo, () => { const t = tipoDeRuta(); if (t !== tipo.value) { tipo.value = t; cargar() } })
const desde = ref(lunesDe(hoy))
const cal = ref(null), lista = ref([]), resumen = ref(null)
const cargando = ref(false), error = ref('')
const abierta = ref(null)
let primera = true
const otraMarca = ref([]), confirmandoMarca = ref(false), descartandoMarca = ref(false)
const resumenMarca = computed(() => { const l = otraMarca.value.slice(0, 3).map(x => `OT ${x.ot}`).join(', '); return otraMarca.value.length > 3 ? `${l}…` : l })
const cargarOtraMarca = async () => { try { otraMarca.value = await fetchJSON('/crm/encuestas/otra-marca') } catch (_) { otraMarca.value = [] } }
const descartarOtraMarca = async () => {
  descartandoMarca.value = true
  try {
    const r = await fetchJSON('/crm/encuestas/descartar-otra-marca', { method: 'POST', body: JSON.stringify({}) })
    toast.success(`${r.descartadas} encuesta(s) descartada(s)`)
    confirmandoMarca.value = false
    await cargar()
  } catch (err) { toast.error(errMsg(err)) }
  finally { descartandoMarca.value = false }
}

const filtros = computed(() => {
  const n = (t) => ((resumen.value?.por_tipo || []).find(x => x.tipo === t) || {}).para_hoy || 0
  return [
    { clave: '', texto: 'Todas', n: resumen.value ? (resumen.value.vencidos + resumen.value.hoy) : 0 },
    { clave: 'turno', texto: 'Confirmar turnos', n: n('turno') },
    { clave: 'servicio', texto: 'Próximo servicio', n: n('servicio') },
    { clave: 'pdi', texto: 'PDI / primer servicio', n: n('pdi') },
    { clave: 'presupuesto', texto: 'Presupuestos', n: n('presupuesto') },
    { clave: 'encuesta', texto: 'Encuestas', n: n('encuesta') },
    { clave: 'inactivo', texto: 'Dejaron de venir', n: n('inactivo') }
  ]
})
const filasExport = computed(() => (modo.value === 'calendario' && cal.value ? [...cal.value.vencidos, ...cal.value.dias.flatMap(d => d.items)] : lista.value))
const columnasExport = [
  { t: 'Llamar el', v: 'fecha_objetivo', tipo: 'fecha' }, { t: 'Motivo', v: (i) => textoSeguimiento(i.tipo) }, { t: 'Cliente', v: 'cliente' },
  { t: 'Patente', v: 'patente' }, { t: 'Unidad', v: 'unidad' }, { t: 'Teléfono', v: 'telefono' }, { t: 'Detalle', v: (i) => detalle(i) },
  { t: 'Intentos', v: 'intentos', tipo: 'entero' }, { t: 'Atrasada', v: (i) => (i.vencido ? 'Sí' : 'No') }
]
const fechaHoraTurno = (v) => { const d = parseUtc(v); return d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '' }
const NOMBRES = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const nombreDia = (f) => { const d = new Date(+f.slice(0, 4), +f.slice(5, 7) - 1, +f.slice(8, 10), 12); return `${NOMBRES[d.getDay()]} ${f.slice(8, 10)}/${f.slice(5, 7)}` }
const detalle = (it) => {
  if (it.tipo === 'servicio' || it.tipo === 'pdi') return `Vence ${fechaCorta(it.datos.vence)} ${MOTIVOS_VENCIMIENTO[it.datos.motivo] || ''}`
  if (it.tipo === 'turno') return `Turno ${fechaHoraTurno(it.datos.fecha_hora)}${it.datos.motivo ? ' · ' + it.datos.motivo : ''} · llamar antes del ${fechaCorta(it.datos.llamar_antes_del)}`
  if (it.tipo === 'encuesta') return `OT ${it.ot}`
  if (it.tipo === 'inactivo') return `${it.datos.meses_sin_venir} meses sin venir · ${it.datos.visitas_previas} visitas antes`
  return it.datos && it.datos.monto ? `Monto ${it.datos.monto.toLocaleString('es-AR')}` : ''
}

const cargar = async () => {
  cargando.value = true; error.value = ''
  const base = `${tipo.value ? '&tipo=' + tipo.value : ''}${mias.value ? '&mios=1' : ''}${primera ? '&forzar=1' : ''}`
  try {
    resumen.value = await fetchJSON(`/crm/resumen${primera ? '?forzar=1' : ''}`)
    if (modo.value === 'calendario' || !lista.value.length) cal.value = await fetchJSON(`/crm/calendario?desde=${desde.value}${base.replace('&forzar=1', '')}`)
    lista.value = await fetchJSON(`/crm/seguimientos?estado=pendiente${base.replace('&forzar=1', '')}`)
    primera = false
    cargarOtraMarca()
    emit('cambio', resumen.value)
  } catch (err) { error.value = 'No se pudo cargar: ' + errMsg(err); toast.error(error.value) }
  finally { cargando.value = false }
}
const mover = (n) => { desde.value = sumarDias(desde.value, n); cargar() }
const irAHoy = () => { desde.value = lunesDe(hoy); cargar() }
onMounted(cargar)
</script>

<style scoped>
.chip { border: 1px solid var(--border); background: var(--surface); cursor: pointer; padding: 4px 12px; font: inherit; font-size: .82rem; font-weight: 500; }
.chip.on { background: var(--primary, #2563eb); border-color: var(--primary, #2563eb); color: #fff; }
.pl { display: grid; gap: 12px; }
.pl__marca { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 8px 12px; margin: 8px 0; border: 1px solid var(--border-soft); border-left: 4px solid #f59e0b; border-radius: 8px; background: rgba(245, 158, 11, .08); font-size: .88rem; }
.pl__barra { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: center; }
.pl__chips { display: flex; gap: 6px; flex-wrap: wrap; }
.pl__nav { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.pl__modo { display: flex; gap: 2px; }
.pl__n { background: var(--primary, #2563eb); color: #fff; border-radius: 999px; font-size: .68rem; padding: 0 6px; margin-left: 4px; }
.pl__cal { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; align-items: start; }
.pl__dia { border: 1px solid var(--border-soft); border-radius: 8px; padding: 8px; display: grid; gap: 6px; background: var(--surface); }
.pl__dia header { display: flex; justify-content: space-between; align-items: center; font-size: .82rem; }
.pl__dia--hoy { border-color: var(--primary, #2563eb); }
.pl__dia--atrasadas { border-color: var(--danger, #b91c1c); }
.pl__vacio { color: var(--muted); margin: 0; text-align: center; }
.pl__item { display: grid; gap: 1px; text-align: left; border: 0; border-left: 3px solid var(--muted); background: color-mix(in srgb, var(--muted) 8%, transparent); border-radius: 4px; padding: 5px 7px; cursor: pointer; font-size: .78rem; }
.pl__item span, .pl__item small { color: var(--muted); font-size: .72rem; }
.pl__item:hover { filter: brightness(.96); }
.pl__item--servicio { border-left-color: #2563eb; }
.pl__item--pdi { border-left-color: #7c3aed; }
.pl__item--presupuesto { border-left-color: #b45309; }
.pl__item--encuesta { border-left-color: #15803d; }
.pl__item--inactivo { border-left-color: #64748b; }
/* Confirmar turno: rojo/magenta con fondo propio, para que no se confunda con las encuestas (verde) ni con el resto. */
.pl__item--turno { border-left: 5px solid #db2777; background: color-mix(in srgb, #db2777 12%, transparent); }
.pl__item--turno strong { color: #be185d; }
.pl__turno-hora { font-weight: 600; color: #be185d !important; }
.pl__tipo { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: .74rem; font-weight: 600; background: color-mix(in srgb, var(--muted) 14%, transparent); }
.pl__tipo--turno { background: color-mix(in srgb, #db2777 16%, transparent); color: #be185d; }
.pl__tipo--encuesta { background: color-mix(in srgb, #15803d 16%, transparent); color: #15803d; }
.pl__vencida td:first-child { color: var(--danger, #b91c1c); font-weight: 600; }
</style>
