<template>
  <div class="motivos">
    <div class="header-row">
      <div class="rango">
        <label>Desde <input type="date" v-model="desde" @change="cargar()" /></label>
        <label>Hasta <input type="date" v-model="hasta" @change="cargar()" /></label>
      </div>
      <div class="presets">
        <button class="btn btn-secondary btn-sm" @click="preset('30')">Últimos 30 días</button>
        <button class="btn btn-secondary btn-sm" @click="preset('mes')">Este mes</button>
        <button class="btn btn-secondary btn-sm" @click="preset('mesAnt')">Mes anterior</button>
        <button class="btn btn-secondary btn-sm" @click="preset('90')">90 días</button>
        <button class="btn btn-secondary btn-sm" @click="preset('365')">Último año</button>
        <button class="btn btn-secondary btn-sm" :disabled="cargando" @click="cargar(true)">Actualizar</button>
      </div>
      <BotonExportar v-if="d" titulo="Motivos de ingreso y tareas" :subtitulo="`Del ${desde} al ${hasta}`" :hojas="hojasExport" />
    </div>

    <div v-if="cargando && !d" class="loading-state"><div class="spinner"></div>Calculando...</div>
    <template v-else-if="d">
      <div v-if="!d.total_ot" class="card"><p class="vacio">No hay OT abiertas en este período.</p></div>
      <template v-else>
        <div class="kpis">
          <KpiCard label="OT del período" icon="wrench" :value="numero(d.total_ot, 0)" :sub="`${d.origen.turno} con turno · ${d.origen.sin_turno} por mostrador`" tone="primary" />
          <KpiCard label="Servicio + reparación" icon="target" :value="numero(d.servicio_mas_reparacion, 0)" sub="OT con un servicio programado y además una reparación" tone="primary" />
          <KpiCard label="Garantías" icon="file" :value="porcentaje(pct(d.origen.garantia), 1)" :sub="`${d.origen.garantia} OT en garantía`" tone="neutral" />
          <KpiCard label="Retrabajos" icon="alert" :value="porcentaje(pct(d.origen.retrabajo), 1)" :sub="`${d.origen.retrabajo} OT`" :tone="d.origen.retrabajo / d.total_ot <= 0.03 ? 'ok' : d.origen.retrabajo / d.total_ot <= 0.08 ? 'warn' : 'danger'" />
          <KpiCard label="Con tipo de servicio cargado" icon="check" :value="porcentaje(100 - d.calidad_dato.pct_sin_tipo, 1)"
            :sub="d.calidad_dato.sin_tipo ? `${d.calidad_dato.sin_tipo} OT sin tipo: no entran en las estadísticas por tipo` : 'Todas las OT tienen tipo'" :tone="d.calidad_dato.pct_sin_tipo <= 10 ? 'ok' : d.calidad_dato.pct_sin_tipo <= 30 ? 'warn' : 'danger'" />
        </div>

        <div class="dos">
          <section class="card">
            <h3>¿Por qué vienen las unidades?</h3>
            <p class="text-muted nota">Un motivo principal por OT: retrabajo, garantía y después el tipo de servicio.</p>
            <ul class="barras">
              <li v-for="m in d.motivos" :key="m.motivo">
                <div class="barras__cab"><span>{{ m.motivo }}</span><span class="num"><strong>{{ m.ot }}</strong> <small>· {{ porcentaje(m.pct, 1) }}</small></span></div>
                <div class="barra"><div class="barra__fill" :style="{ width: m.pct + '%' }"></div></div>
              </li>
            </ul>
          </section>

          <section class="card">
            <h3>Por tipo de servicio</h3>
            <p class="text-muted nota">Una OT puede tener varios tipos, por eso la suma supera el total.</p>
            <table class="tabla">
              <thead><tr><th>Tipo</th><th class="r">OT</th><th class="r">%</th><th class="r">Horas prom.</th><th class="r">Días prom.</th></tr></thead>
              <tbody>
                <tr v-for="t in d.por_tipo" :key="t.clave">
                  <td>{{ t.etiqueta }}</td><td class="r"><strong>{{ t.ot }}</strong></td><td class="r">{{ porcentaje(t.pct, 1) }}</td>
                  <td class="r">{{ t.horas_promedio === null ? '—' : numero(t.horas_promedio, 1) }}</td><td class="r">{{ t.ciclo_dias === null ? '—' : numero(t.ciclo_dias, 1) }}</td>
                </tr>
                <tr v-if="!d.por_tipo.length"><td colspan="5" class="vacio">Todavía no hay OT con tipo de servicio.</td></tr>
              </tbody>
            </table>
            <div v-if="d.combinaciones.length" class="mini">
              <h4>Combinaciones más usadas</h4>
              <ul><li v-for="(c, i) in d.combinaciones" :key="i"><span>{{ c.tipos.join(' + ') }}</span><strong class="num">{{ c.ot }}</strong></li></ul>
            </div>
          </section>
        </div>

        <div class="dos">
          <section class="card">
            <h3>Tareas realizadas</h3>
            <p class="text-muted nota">{{ numero(d.tareas.total, 0) }} tareas en las OT del período; {{ numero(d.tareas.total - d.tareas.sin_srt, 0) }} con operación del catálogo (SRT).</p>
            <div class="mini" style="border-top: 0; margin-top: 0; padding-top: 0">
              <div>
                <h4>Por clase</h4>
                <ul><li v-for="c in d.tareas.por_clase" :key="c.clase"><span>{{ nombreClase(c.clase) }}</span><span class="num"><strong>{{ c.tareas }}</strong> <small>· {{ numero(c.horas, 1) }} h</small></span></li></ul>
              </div>
              <div>
                <h4>Por grupo de operación</h4>
                <ul><li v-for="g in d.tareas.por_grupo" :key="g.grupo"><span>{{ g.grupo }}</span><span class="num"><strong>{{ g.tareas }}</strong> <small>· {{ numero(g.horas, 1) }} h</small></span></li>
                  <li v-if="!d.tareas.por_grupo.length" class="vacio">Sin operaciones del catálogo.</li></ul>
              </div>
            </div>
          </section>

          <section class="card">
            <h3>Trabajos más frecuentes</h3>
            <table class="tabla">
              <thead><tr><th>Operación</th><th class="r">Tareas</th><th class="r">OT</th><th class="r">Horas</th></tr></thead>
              <tbody>
                <tr v-for="o in d.tareas.top_operaciones" :key="o.codigo"><td><small class="cod">{{ o.codigo }}</small> {{ o.descripcion }}</td><td class="r"><strong>{{ o.tareas }}</strong></td><td class="r">{{ o.ot }}</td><td class="r">{{ numero(o.horas, 1) }}</td></tr>
                <tr v-if="!d.tareas.top_operaciones.length"><td colspan="4" class="vacio">Sin operaciones del catálogo en el período.</td></tr>
              </tbody>
            </table>
            <div v-if="d.tareas.top_texto_libre.length" class="mini">
              <h4>Tareas escritas a mano (sin catálogo)</h4>
              <ul><li v-for="t in d.tareas.top_texto_libre" :key="t.texto"><span class="cortar">{{ t.texto }}</span><span class="num"><strong>{{ t.tareas }}</strong> <small>· {{ t.ot }} OT</small></span></li></ul>
            </div>
          </section>
        </div>

        <div class="dos">
          <section class="card">
            <h3>Qué unidades vienen</h3>
            <div class="mini" style="border-top: 0; margin-top: 0; padding-top: 0">
              <div>
                <h4>Modelos</h4>
                <ul><li v-for="m in d.modelos" :key="m.modelo"><span>{{ m.modelo }}</span><span class="num"><strong>{{ m.ot }}</strong> <small>· {{ porcentaje(m.pct, 1) }}</small></span></li></ul>
              </div>
              <div>
                <h4>Kilometraje al ingreso</h4>
                <ul><li v-for="k in d.kilometraje" :key="k.rango"><span>{{ k.rango }}</span><strong class="num">{{ k.ot }}</strong></li></ul>
              </div>
            </div>
          </section>

          <section class="card">
            <h3>Clientes y unidades que vuelven</h3>
            <div class="mini" style="border-top: 0; margin-top: 0; padding-top: 0">
              <div>
                <h4>Clientes con más OT</h4>
                <ul><li v-for="c in d.clientes_frecuentes" :key="c.cliente"><span class="cortar">{{ c.cliente }}</span><strong class="num">{{ c.ot }}</strong></li></ul>
              </div>
              <div>
                <h4>Unidades con más de una OT</h4>
                <ul><li v-for="u in d.unidades_que_vuelven" :key="u.patente"><span>{{ u.patente }}</span><strong class="num">{{ u.ot }}</strong></li>
                  <li v-if="!d.unidades_que_vuelven.length" class="vacio">Ninguna repitió en el período.</li></ul>
              </div>
            </div>
          </section>
        </div>

        <section class="card" v-if="d.tendencia.length > 1">
          <h3>Evolución (6 meses)</h3>
          <p class="text-muted nota">Cantidad de tipos de servicio cargados por mes, según categoría.</p>
          <table class="tabla">
            <thead><tr><th>Mes</th><th v-for="c in categorias" :key="c.clave" class="r">{{ c.etiqueta }}</th></tr></thead>
            <tbody><tr v-for="m in d.tendencia" :key="m.mes"><td>{{ m.mes }}</td><td v-for="c in categorias" :key="c.clave" class="r">{{ m[c.clave] || 0 }}</td></tr></tbody>
          </table>
        </section>
      </template>

      <details class="definiciones">
        <summary>Cómo se calculan estas cifras</summary>
        <ul>
          <li><strong>Período:</strong> OT abiertas entre las fechas elegidas (máximo 10 años; los períodos de más de un año pueden tardar unos segundos), sin las anuladas ni las tareas internas.</li>
          <li><strong>Motivo principal:</strong> retrabajo, si no garantía y, si no, el tipo de servicio (pre-entrega, servicios programados, reparaciones, chapa y pintura, otros). Sin tipo cargado queda "Sin clasificar".</li>
          <li><strong>Horas y días promedio:</strong> promedio de las OT que tienen ese tipo (si la OT tiene dos tipos, cuenta en ambos).</li>
          <li><strong>Resultados guardados:</strong> el cálculo se reutiliza por 2 minutos para no recargar la computadora; "Actualizar" lo recalcula.</li>
        </ul>
      </details>
    </template>
  </div>
</template>

<script setup>
import BotonExportar from '../common/BotonExportar.vue'
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { numero, porcentaje } from '../../utils/formato'
import KpiCard from '../common/KpiCard.vue'
import { CATEGORIAS_TIPO_SERVICIO } from '../../utils/tiposServicio.js'

const { fetchJSON } = useApi()
const toast = useToast()

const pad = (n) => String(n).padStart(2, '0')
const iso = (f) => `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`
const haceDias = (n) => { const f = new Date(); f.setDate(f.getDate() - n); return iso(f) }
const desde = ref(haceDias(29))
const hasta = ref(iso(new Date()))
const d = ref(null)
const cargando = ref(false)
const categorias = Object.entries(CATEGORIAS_TIPO_SERVICIO).map(([clave, etiqueta]) => ({ clave, etiqueta }))

const cargar = async (fresco = false) => {
  if (desde.value > hasta.value) { toast.error('La fecha "Desde" no puede ser posterior a "Hasta"'); return }
  cargando.value = true
  try { d.value = await fetchJSON(`/informes/mensual/motivos?desde=${desde.value}&hasta=${hasta.value}${fresco === true ? '&fresco=1' : ''}`) }
  catch (err) { toast.error(errMsg(err)) }
  finally { cargando.value = false }
}
const preset = (clave) => {
  const h = new Date()
  if (clave === '30') { desde.value = haceDias(29); hasta.value = iso(h) }
  if (clave === '90') { desde.value = haceDias(89); hasta.value = iso(h) }
  if (clave === '365') { desde.value = haceDias(364); hasta.value = iso(h) }
  if (clave === 'mes') { desde.value = iso(new Date(h.getFullYear(), h.getMonth(), 1)); hasta.value = iso(h) }
  if (clave === 'mesAnt') { desde.value = iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)); hasta.value = iso(new Date(h.getFullYear(), h.getMonth(), 0)) }
  cargar()
}
const pct = (n) => d.value && d.value.total_ot ? Math.round(1000 * n / d.value.total_ot) / 10 : 0
const NOMBRE_CLASE = { ligero: 'Ligeros', regular: 'Regular', pesado: 'Pesado', electrico: 'Reparación eléctrica' }
const nombreClase = (c) => NOMBRE_CLASE[c] || c

onMounted(() => cargar())

const hojasExport = computed(() => {
  const x = d.value; if (!x) return []
  return [
    { nombre: 'Motivos', columnas: [{ t: 'Motivo', v: 'motivo' }, { t: 'OT', v: 'ot', tipo: 'entero' }, { t: '%', v: 'pct', tipo: 'numero' }], filas: x.motivos },
    { nombre: 'Tipos de servicio', columnas: [{ t: 'Tipo', v: 'etiqueta' }, { t: 'OT', v: 'ot', tipo: 'entero' }, { t: '%', v: 'pct', tipo: 'numero' }, { t: 'Horas promedio', v: 'horas_promedio', tipo: 'numero' }, { t: 'Días promedio', v: 'ciclo_dias', tipo: 'numero' }], filas: x.por_tipo },
    { nombre: 'Trabajos frecuentes', columnas: [{ t: 'Código', v: 'codigo' }, { t: 'Operación', v: 'descripcion' }, { t: 'Tareas', v: 'tareas', tipo: 'entero' }, { t: 'OT', v: 'ot', tipo: 'entero' }, { t: 'Horas', v: 'horas', tipo: 'numero' }], filas: x.tareas.top_operaciones },
    { nombre: 'Modelos', columnas: [{ t: 'Modelo', v: 'modelo' }, { t: 'OT', v: 'ot', tipo: 'entero' }, { t: '%', v: 'pct', tipo: 'numero' }], filas: x.modelos }
  ]
})
</script>

<style scoped>
.rango { display: flex; gap: 14px; flex-wrap: wrap; }
.rango label { display: inline-flex; align-items: center; gap: 8px; font-size: 0.88rem; color: var(--text-soft); }
.rango input { width: auto; }
.presets { display: flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; margin-bottom: 20px; }
.dos { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 16px; align-items: start; }
@media (max-width: 1100px) { .dos { grid-template-columns: 1fr; } }
.card { margin-bottom: 16px; }
.dos .card { margin-bottom: 0; }
.card h3 { margin-bottom: 2px; }
.nota { font-size: 0.84rem; margin: 0 0 14px; }
.vacio { color: var(--muted); font-size: 0.86rem; }
.barras { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.barras__cab { display: flex; justify-content: space-between; gap: 12px; font-size: 0.88rem; margin-bottom: 4px; }
.barras__cab small { color: var(--muted); }
.barra { height: 10px; background: var(--border-soft); border-radius: 6px; overflow: hidden; }
.barra__fill { height: 100%; background: var(--primary); border-radius: 6px; min-width: 2px; }
.tabla { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
.tabla th { text-align: left; font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-soft); padding: 4px 6px; border-bottom: 1px solid var(--border-soft); }
.tabla td { padding: 6px; border-bottom: 1px solid var(--border-soft); }
.tabla .r { text-align: right; }
.cod { color: var(--muted); margin-right: 4px; }
.mini { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--border-soft); }
.mini h4 { margin: 0 0 6px; font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-soft); }
.mini ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; font-size: 0.86rem; }
.mini li { display: flex; justify-content: space-between; gap: 10px; }
.mini small { color: var(--muted); }
.card > .mini:not(:has(> div)) { display: block; }
.cortar { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 700px) { .mini { grid-template-columns: 1fr; } }
</style>
