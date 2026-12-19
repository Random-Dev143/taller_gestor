<template>
  <section class="pn">
    <div class="pn__barra">
      <div class="pn__chips" role="group" aria-label="Período">
        <button v-for="p in periodos" :key="p.clave" class="chip" :class="{ on: periodo === p.clave }" @click="periodo = p.clave; cargar()">{{ p.texto }}</button>
      </div>
      <select v-if="puedeVerTodos && d && d.por_asesor.length > 1" v-model="asesor" class="pn__sel" aria-label="Asesor" @change="cargar">
        <option value="">Todos los asesores</option>
        <option v-for="a in asesores" :key="a.legajo" :value="a.legajo">{{ a.nombre }}</option>
      </select>
      <BotonExportar v-if="d" titulo="Encuestas y NPS" :subtitulo="`${periodos.find(x => x.clave === periodo)?.texto || ''} · objetivo ${d.objetivo}`" :hojas="hojasExport" />
    </div>

    <div v-if="cargando && !d" class="loading-state"><div class="spinner"></div>Calculando el NPS...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>
    <template v-else-if="d">
      <div class="pn__kpis">
        <KpiCard label="NPS (concesionario)" :value="d.nps == null ? '—' : d.nps.toLocaleString('es-AR')" :tone="tono" :sub="`Objetivo ${d.objetivo} · ${d.total} respuesta(s)`" icon="target" />
        <KpiCard label="Promotores (9–10)" :value="porc(d.promotores)" tone="ok" :sub="`${d.promotores} cliente(s)`" />
        <KpiCard label="Neutrales (7–8)" :value="porc(d.neutros)" tone="neutral" :sub="`${d.neutros} cliente(s)`" />
        <KpiCard label="Detractores (1–6)" :value="porc(d.detractores)" :tone="d.detractores ? 'danger' : 'neutral'" :sub="`${d.detractores} cliente(s)`" />
        <KpiCard label="Nota promedio" :value="d.promedio == null ? '—' : d.promedio.toLocaleString('es-AR')" sub="Sobre 10" />
        <KpiCard label="Cobertura" :value="d.cobertura_pct == null ? '—' : d.cobertura_pct + ' %'" :tone="d.cobertura_pct != null && d.cobertura_pct < 100 ? 'warn' : 'ok'" :sub="`${d.total} de ${d.controladas} servicios controlados`" />
      </div>
      <div v-if="d.por_pregunta && d.por_pregunta.respuestas" class="card pn__preg">
        <h3>Las tres preguntas</h3>
        <p class="pn__aviso">El NPS de arriba es solo el del concesionario. {{ d.por_pregunta.respuestas }} respuesta(s) con las tres notas.</p>
        <table>
          <thead><tr><th>Pregunta</th><th class="num">Nota media</th><th class="num">Promotores</th><th class="num">Neutros</th><th class="num">Detractores</th><th class="num">NPS</th></tr></thead>
          <tbody>
            <tr v-for="q in PREGUNTAS_NPS" :key="q.clave"><td>{{ q.rotulo }}</td><td class="num">{{ fmt(d.por_pregunta[q.clave].promedio) }}</td><td class="num">{{ d.por_pregunta[q.clave].promotores }}</td><td class="num">{{ d.por_pregunta[q.clave].neutros }}</td><td class="num">{{ d.por_pregunta[q.clave].detractores }}</td><td class="num"><strong>{{ fmt(d.por_pregunta[q.clave].nps) }}</strong></td></tr>
            <tr class="pn__prom"><td>Promedio de las tres</td><td class="num"><strong>{{ fmt(d.por_pregunta.promedio_general) }}</strong></td><td colspan="4"></td></tr>
          </tbody>
        </table>
      </div>
      <p v-if="d.descartadas && (d.descartadas.total || d.no_atendieron)" class="pn__aviso pn__aviso--sec">
        En el período: <strong>{{ d.descartadas.total }}</strong> encuesta(s) descartada(s)<template v-if="d.descartadas.por_motivo.length"> ({{ d.descartadas.por_motivo.map(m => `${m.motivo}: ${m.n}`).join(', ') }})</template>
        y <strong>{{ d.no_atendieron }}</strong> cliente(s) que no atendieron las 3 llamadas. Las descartadas no cuentan para la cobertura.
      </p>
      <p v-if="d.pendientes_de_llamar" class="pn__aviso">Hay {{ d.pendientes_de_llamar }} encuesta(s) esperando la llamada. <router-link :to="{ query: { tab: 'llamadas' } }">Ir a llamadas</router-link></p>

      <div class="card pn__serie">
        <h3>Evolución mensual</h3>
        <p v-if="!serie.length" class="empty-state">Todavía no hay respuestas cargadas.</p>
        <svg v-else viewBox="0 0 520 190" role="img" aria-label="NPS por mes">
          <line :x1="40" :x2="510" :y1="y(d.objetivo)" :y2="y(d.objetivo)" class="pn__meta" />
          <text :x="44" :y="y(d.objetivo) - 4" class="pn__tmeta">objetivo {{ d.objetivo }}</text>
          <line :x1="40" :x2="510" :y1="y(0)" :y2="y(0)" class="pn__cero" />
          <polyline v-if="serie.length > 1" :points="serie.map((m, i) => `${x(i)},${y(m.nps)}`).join(' ')" class="pn__linea" />
          <g v-for="(m, i) in serie" :key="m.mes">
            <circle :cx="x(i)" :cy="y(m.nps)" r="4" class="pn__punto" :class="{ ok: m.nps >= d.objetivo }" />
            <text :x="x(i)" :y="y(m.nps) - 9" text-anchor="middle" class="pn__val">{{ m.nps.toLocaleString('es-AR') }}</text>
            <text :x="x(i)" y="182" text-anchor="middle" class="pn__mes">{{ etiquetaMes(m.mes) }}</text>
          </g>
        </svg>
      </div>

      <div class="pn__dos">
        <div class="card">
          <h3>Por asesor</h3>
          <p v-if="!d.por_asesor.length" class="empty-state">Sin respuestas en el período.</p>
          <div v-else class="table-wrapper"><table>
            <thead><tr><th>Asesor</th><th class="num">Resp.</th><th class="num">Prom.</th><th class="num">Det.</th><th class="num">NPS</th></tr></thead>
            <tbody><tr v-for="a in d.por_asesor" :key="a.legajo || 'x'"><td>{{ a.nombre }}</td><td class="num">{{ a.total }}</td><td class="num">{{ a.promedio ?? '—' }}</td><td class="num">{{ a.detractores }}</td><td class="num"><strong>{{ a.nps == null ? '—' : a.nps.toLocaleString('es-AR') }}</strong></td></tr></tbody>
          </table></div>
        </div>
        <div class="card">
          <h3>Detractores recientes</h3>
          <p v-if="!d.detractores_recientes.length" class="empty-state">Ninguno en el período. 🎉</p>
          <ul v-else class="pn__det">
            <li v-for="x in d.detractores_recientes" :key="x.id">
              <strong>{{ x.nota }}</strong><small v-if="x.nota_marca" class="sub"> (marca {{ x.nota_marca }} · unidad {{ x.nota_unidad }} · concesionario {{ x.nota_concesionario }})</small> · {{ x.cliente || 'Cliente' }} <span class="patente">{{ x.patente }}</span> <small class="sub">OT {{ x.ot }}</small>
              <p v-if="x.comentario">{{ x.comentario }}</p>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup>
import BotonExportar from '../common/BotonExportar.vue'
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useAuthStore } from '../../stores/useAuthStore'
import KpiCard from '../common/KpiCard.vue'
import { estadoNps, PREGUNTAS_NPS } from '../../utils/crm.js'
import { hoyIso } from '../../utils/esperas.js'
import { sumarDias } from '../../utils/lineaTiempo.js'

const { fetchJSON } = useApi()
const toast = useToast()
const authStore = useAuthStore()
const puedeVerTodos = computed(() => (authStore.usuario?.permisos || []).includes('crm_ver_todos'))
const hoy = hoyIso()
const periodos = [{ clave: 'mes', texto: 'Este mes' }, { clave: '30', texto: '30 días' }, { clave: '90', texto: '90 días' }, { clave: 'anio', texto: '12 meses' }]
const periodo = ref('mes'), asesor = ref('')
const d = ref(null), asesores = ref([]), cargando = ref(false), error = ref('')

const rango = () => {
  if (periodo.value === 'mes') return { desde: hoy.slice(0, 8) + '01', hasta: hoy }
  if (periodo.value === '30') return { desde: sumarDias(hoy, -29), hasta: hoy }
  if (periodo.value === '90') return { desde: sumarDias(hoy, -89), hasta: hoy }
  return { desde: sumarDias(hoy, -364), hasta: hoy }
}
const cargar = async () => {
  cargando.value = true; error.value = ''
  try {
    const r = rango()
    d.value = await fetchJSON(`/crm/nps?desde=${r.desde}&hasta=${r.hasta}${asesor.value ? '&asesor=' + encodeURIComponent(asesor.value) : ''}`)
    if (!asesor.value) asesores.value = d.value.por_asesor.filter(a => a.legajo)
  } catch (err) { error.value = 'No se pudo cargar: ' + errMsg(err); toast.error(error.value) }
  finally { cargando.value = false }
}
const tono = computed(() => ({ ok: 'ok', cerca: 'warn', lejos: 'danger' }[estadoNps(d.value?.nps, d.value?.objetivo)] || 'neutral'))
const fmt = (n) => (n == null ? '—' : n.toLocaleString('es-AR'))
const porc = (n) => (d.value && d.value.total ? `${Math.round(1000 * n / d.value.total) / 10} %` : '—')
const serie = computed(() => (d.value?.meses || []).filter(m => m.nps != null))
const x = (i) => (serie.value.length === 1 ? 275 : 50 + i * (450 / (serie.value.length - 1)))
const y = (v) => 150 - (Math.max(-100, Math.min(100, v)) + 100) * 0.7
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const etiquetaMes = (m) => `${MESES[+m.slice(5) - 1]} ${m.slice(2, 4)}`
onMounted(cargar)
const hojasExport = computed(() => !d.value ? [] : [
  { nombre: 'Resumen', columnas: [{ t: 'Indicador', v: 0 }, { t: 'Valor', v: 1 }], filas: [
    ['NPS', d.value.nps], ['Objetivo', d.value.objetivo], ['Respuestas', d.value.total], ['Promotores', d.value.promotores], ['Neutros', d.value.neutros],
    ['Detractores', d.value.detractores], ['Promedio', d.value.promedio], ['Cobertura (%)', d.value.cobertura_pct], ['Pendientes de llamar', d.value.pendientes_de_llamar], ['Descartadas', d.value.descartadas ? d.value.descartadas.total : 0], ['No atendieron (3 llamadas)', d.value.no_atendieron || 0]] },
  ...(d.value.por_pregunta && d.value.por_pregunta.respuestas ? [{ nombre: 'Por pregunta', columnas: [{ t: 'Pregunta', v: 0 }, { t: 'Nota media', v: 1, tipo: 'numero' }, { t: 'Promotores', v: 2, tipo: 'entero' }, { t: 'Neutros', v: 3, tipo: 'entero' }, { t: 'Detractores', v: 4, tipo: 'entero' }, { t: 'NPS', v: 5, tipo: 'numero' }],
    filas: [...PREGUNTAS_NPS.map((q) => { const x = d.value.por_pregunta[q.clave]; return [q.rotulo, x.promedio, x.promotores, x.neutros, x.detractores, x.nps] }), ['Promedio de las tres', d.value.por_pregunta.promedio_general, null, null, null, null]] }] : []),
  { nombre: 'Por mes', columnas: [{ t: 'Mes', v: 'mes' }, { t: 'Respuestas', v: 'total', tipo: 'entero' }, { t: 'Promotores', v: 'promotores', tipo: 'entero' }, { t: 'Neutros', v: 'neutros', tipo: 'entero' }, { t: 'Detractores', v: 'detractores', tipo: 'entero' }, { t: 'NPS', v: 'nps', tipo: 'numero' }], filas: d.value.meses },
  { nombre: 'Por asesor', columnas: [{ t: 'Asesor', v: 'nombre' }, { t: 'Respuestas', v: 'total', tipo: 'entero' }, { t: 'Promotores', v: 'promotores', tipo: 'entero' }, { t: 'Neutros', v: 'neutros', tipo: 'entero' }, { t: 'Detractores', v: 'detractores', tipo: 'entero' }, { t: 'Promedio', v: 'promedio', tipo: 'numero' }, { t: 'NPS', v: 'nps', tipo: 'numero' }], filas: d.value.por_asesor },
  { nombre: 'Detractores', columnas: [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'OT', v: 'ot' }, { t: 'Patente', v: 'patente' }, { t: 'Cliente', v: 'cliente' }, { t: 'Nota (concesionario)', v: 'nota', tipo: 'entero' }, { t: 'Marca', v: 'nota_marca', tipo: 'entero' }, { t: 'Unidad', v: 'nota_unidad', tipo: 'entero' }, { t: 'Comentario', v: 'comentario' }], filas: d.value.detractores_recientes }
])
</script>

<style scoped>
.chip { border: 1px solid var(--border); background: var(--surface); cursor: pointer; padding: 4px 12px; font: inherit; font-size: .82rem; font-weight: 500; }
.chip.on { background: var(--primary, #2563eb); border-color: var(--primary, #2563eb); color: #fff; }
.pn { display: grid; gap: 12px; }
.pn__barra { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.pn__chips { display: flex; gap: 6px; flex-wrap: wrap; }
.pn__sel { width: auto; min-height: 32px; }
.pn__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
.pn__aviso { margin: 0; font-size: .85rem; }
.pn__preg { padding: 14px; }
.pn__preg h3 { margin: 0 0 4px; font-size: 1rem; }
.pn__preg table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: .88rem; }
.pn__preg th, .pn__preg td { padding: 6px 8px; text-align: left; border-bottom: 1px solid var(--border-soft); }
.pn__preg .num { text-align: right; }
.pn__prom td { border-bottom: 0; }
.pn__serie h3, .pn__dos h3 { margin: 0 0 8px; font-size: .95rem; }
.pn__serie svg { width: 100%; max-height: 230px; }
.pn__meta { stroke: var(--ok, #15803d); stroke-dasharray: 5 4; }
.pn__cero { stroke: var(--border-soft); }
.pn__tmeta, .pn__mes, .pn__val { font-size: 10px; fill: var(--muted); }
.pn__val { fill: var(--text); font-weight: 600; }
.pn__linea { fill: none; stroke: var(--primary, #2563eb); stroke-width: 2; }
.pn__punto { fill: var(--danger, #b91c1c); }
.pn__punto.ok { fill: var(--ok, #15803d); }
.pn__dos { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 12px; }
.pn__det { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.pn__det p { margin: 2px 0 0; font-size: .85rem; color: var(--muted); }
</style>
