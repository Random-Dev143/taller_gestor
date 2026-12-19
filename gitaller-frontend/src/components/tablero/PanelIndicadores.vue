<template>
  <div class="ind">
    <div class="ind__barra">
      <div class="ind__rango" role="group" aria-label="Período">
        <button v-for="r in RANGOS" :key="r.dias" type="button" class="btn btn-sm" :class="dias === r.dias ? '' : 'btn-secondary'" @click="elegirRango(r.dias)">{{ r.texto }}</button>
        <label class="ind__fecha">Desde <input type="date" v-model="desde" class="form-control" @change="personalizar" /></label>
        <label class="ind__fecha">Hasta <input type="date" v-model="hasta" class="form-control" @change="personalizar" /></label>
      </div>
      <div class="ind__acc">
        <BotonExportar v-if="datos" titulo="Indicadores del tablero de procesos" :subtitulo="`${datos.desde} al ${datos.hasta}`" :hojas="hojasExport" />
        <div class="ind__rueda" ref="raiz">
          <button type="button" class="btn btn-secondary btn-sm" :aria-expanded="ruedaAbierta" aria-haspopup="dialog" title="Elegí qué indicadores ver" @click="ruedaAbierta = !ruedaAbierta">
            <AppIcon name="gear" /> Indicadores
          </button>
          <div v-if="ruedaAbierta" class="ind__pop" role="dialog" aria-label="Activar o desactivar indicadores">
            <p class="ind__pop-t">Mostrar u ocultar indicadores</p>
            <p class="sub">Es una preferencia tuya: no cambia lo que ven los demás. Los que apagás no se calculan.</p>
            <label v-for="c in catalogo" :key="c.id" class="ind__sw" :title="c.ayuda">
              <input type="checkbox" role="switch" :checked="c.activo" @change="alternar(c, $event.target.checked)" />
              <span>{{ c.titulo }}</span>
            </label>
            <div class="ind__pop-acc">
              <button type="button" class="btn btn-ghost btn-sm" @click="todos(true)">Activar todos</button>
              <button type="button" class="btn btn-ghost btn-sm" @click="todos(false)">Desactivar todos</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="cargando && !datos" class="loading-state"><div class="spinner"></div>Calculando indicadores...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>
    <template v-else-if="datos">
      <p class="sub ind__nota">Período {{ datos.desde }} al {{ datos.hasta }}. Los tiempos son corridos (reloj, no horas de taller) y salen del historial del tablero: solo cuentan las etapas que ya terminaron en el período. Los datos empiezan a juntarse desde que se usa el tablero.</p>
      <p v-if="!activos.length" class="empty-state">No hay indicadores activos. Encendé los que quieras ver con la rueda <AppIcon name="gear" />.</p>

      <div class="ind__grid">
        <section v-for="c in activos" :key="c.id" class="ind__card" :class="{ 'ind__card--ancha': ANCHAS.includes(c.id) }">
          <header>
            <h3>{{ c.titulo }}</h3>
            <button type="button" class="ind__off" :title="`Ocultar «${c.titulo}»`" :aria-label="`Ocultar ${c.titulo}`" @click="alternar(c, false)">✕</button>
          </header>
          <p class="ind__ayuda">{{ c.ayuda }}</p>
          <template v-for="d in [datos.indicadores[c.id]]" :key="c.id">
            <!-- tiempo en una etapa -->
            <template v-if="d && d.tipo === 'tiempo'">
              <p v-if="!d.n" class="ind__vacio">Sin datos en el período.</p>
              <template v-else>
                <p class="ind__big">{{ formatoHoras(d.promedio) }}<small> promedio</small></p>
                <dl class="ind__dl"><div><dt>Mediana</dt><dd>{{ formatoHoras(d.mediana) }}</dd></div><div><dt>Máximo</dt><dd>{{ formatoHoras(d.maximo) }}</dd></div><div><dt>Tarjetas</dt><dd>{{ d.n }}</dd></div></dl>
              </template>
            </template>

            <!-- cuellos de botella -->
            <template v-else-if="d && d.tipo === 'cuellos'">
              <p v-if="!d.filas.length" class="ind__vacio">No hay tarjetas abiertas.</p>
              <template v-else>
                <p v-if="d.mayor_acumulacion" class="ind__dest">Mayor acumulación: <strong>{{ nombreEtapa(d.mayor_acumulacion, d) }}</strong></p>
                <table class="ind__t"><thead><tr><th>Etapa</th><th class="num">Abiertas</th><th class="num">Llevan (prom.)</th><th class="num">La más vieja</th></tr></thead>
                  <tbody><tr v-for="f in d.filas" :key="f.etapa" :class="{ 'ind__peor': f.etapa === d.mayor_acumulacion }">
                    <td>{{ f.nombre }}</td><td class="num">{{ f.abiertas }}</td><td class="num">{{ formatoHoras(f.promedio) }}</td><td class="num">{{ formatoHoras(f.mas_vieja) }} <small class="sub">{{ f.referencia }}</small></td></tr></tbody></table>
              </template>
            </template>

            <!-- ciclo completo -->
            <template v-else-if="d && d.tipo === 'ciclo'">
              <p v-if="!d.general.n" class="ind__vacio">Todavía no hay entregas en el período.</p>
              <template v-else>
                <p class="ind__big">{{ formatoHoras(d.general.promedio) }}<small> promedio</small></p>
                <dl class="ind__dl"><div><dt>Mediana</dt><dd>{{ formatoHoras(d.general.mediana) }}</dd></div><div><dt>Máximo</dt><dd>{{ formatoHoras(d.general.maximo) }}</dd></div><div><dt>Entregadas</dt><dd>{{ d.general.n }}</dd></div></dl>
                <table class="ind__t"><thead><tr><th>Tipo</th><th class="num">Entregadas</th><th class="num">Promedio</th><th class="num">Mediana</th></tr></thead>
                  <tbody><tr v-for="t in d.por_tipo" :key="t.tipo"><td>{{ TIPOS[t.tipo] || t.tipo }}</td><td class="num">{{ t.n }}</td><td class="num">{{ formatoHoras(t.promedio) }}</td><td class="num">{{ formatoHoras(t.mediana) }}</td></tr></tbody></table>
              </template>
            </template>

            <!-- serie semanal -->
            <template v-else-if="d && d.tipo === 'serie'">
              <p v-if="!d.filas.length" class="ind__vacio">Sin movimientos en el período.</p>
              <div v-else class="ind__barras" role="img" :aria-label="'Ingresos y entregas por semana'">
                <div v-for="s in d.filas" :key="s.semana" class="ind__sem">
                  <div class="ind__cols"><i class="b-ing" :style="{ height: alto(s.ingresos, d) }" :title="`${s.ingresos} ingresos`"></i><i class="b-ent" :style="{ height: alto(s.entregas, d) }" :title="`${s.entregas} entregas`"></i></div>
                  <span class="ind__num">{{ s.ingresos }}/{{ s.entregas }}</span>
                  <small>{{ corta(s.semana) }}</small>
                </div>
              </div>
              <p v-if="d.filas.length" class="sub ind__leyenda"><i class="b-ing"></i> Ingresos <i class="b-ent"></i> Entregas · semana que empieza el lunes</p>
            </template>

            <!-- pausas -->
            <template v-else-if="d && d.tipo === 'pausas'">
              <table class="ind__t"><thead><tr><th>Motivo</th><th class="num">Veces</th><th class="num">Promedio</th><th class="num">Total</th><th class="num">%</th></tr></thead>
                <tbody><tr v-for="f in d.filas" :key="f.motivo"><td><i class="ind__pt" :class="PAUSA_CLASE[f.motivo]"></i>{{ f.motivo }}</td><td class="num">{{ f.veces }}</td><td class="num">{{ formatoHoras(f.promedio) }}</td><td class="num">{{ formatoHoras(f.total) }}</td><td class="num">{{ f.porcentaje == null ? '—' : String(f.porcentaje).replace('.', ',') + ' %' }}</td></tr></tbody></table>
            </template>

            <!-- retrocesos -->
            <template v-else-if="d && d.tipo === 'retrocesos'">
              <p v-if="!d.total" class="ind__vacio">Ninguna tarjeta retrocedió en el período.</p>
              <template v-else>
                <p class="ind__big">{{ d.total }}<small> retroceso(s)</small></p>
                <table class="ind__t"><thead><tr><th>De</th><th>A</th><th class="num">Veces</th></tr></thead><tbody><tr v-for="f in d.filas" :key="f.de + f.a"><td>{{ f.de }}</td><td>{{ f.a }}</td><td class="num">{{ f.veces }}</td></tr></tbody></table>
              </template>
            </template>

            <!-- confirmación de repuestos -->
            <template v-else-if="d && d.tipo === 'repuestos'">
              <p v-if="d.n" class="ind__big">{{ formatoHoras(d.promedio) }}<small> promedio hasta confirmar</small></p>
              <p v-else class="ind__vacio">Todavía no se confirmó ningún repuesto cargado en el período.</p>
              <dl class="ind__dl"><div><dt>Cargados</dt><dd>{{ d.cargados }}</dd></div><div><dt>Confirmados</dt><dd>{{ d.confirmados }}</dd></div><div><dt>Mediana</dt><dd>{{ formatoHoras(d.mediana) }}</dd></div><div :class="{ 'ind__alerta': d.sin_confirmar_mas_24h }"><dt>Sin confirmar &gt; 24 h</dt><dd>{{ d.sin_confirmar_mas_24h }}</dd></div></dl>
            </template>

            <!-- acciones -->
            <template v-else-if="d && d.tipo === 'acciones'">
              <dl class="ind__dl"><div><dt>Automáticos</dt><dd>{{ d.automaticos }}</dd></div><div><dt>A mano</dt><dd>{{ d.manuales }}</dd></div></dl>
              <table v-if="d.por_usuario.length" class="ind__t"><thead><tr><th>Persona</th><th class="num">Pasos</th></tr></thead><tbody><tr v-for="u in d.por_usuario" :key="u.usuario"><td>{{ u.usuario }}</td><td class="num">{{ u.pasos }}</td></tr></tbody></table>
              <p v-else class="ind__vacio">Nadie movió tarjetas a mano en el período.</p>
            </template>
          </template>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import AppIcon from '../common/AppIcon.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { formatoHoras } from '../../utils/tablero'

const { fetchJSON } = useApi()
const toast = useToast()

const RANGOS = [{ dias: 7, texto: '7 días' }, { dias: 30, texto: '30 días' }, { dias: 90, texto: '90 días' }]
const ANCHAS = ['cuellos', 'entregas_semana', 'pausas', 'ciclo_total']
const TIPOS = { normal: 'Normal', garantia: 'Garantía', retrabajo: 'Retrabajo' }
const PAUSA_CLASE = { 'Aceptación de presupuesto': 'pausa--presupuesto', 'Trabajos de terceros': 'pausa--terceros', 'Espera de repuestos': 'pausa--repuestos', 'Pausa del mecánico': 'pausa--mecanico' }

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const haceDias = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const dias = ref(30), desde = ref(haceDias(29)), hasta = ref(iso(new Date()))
const datos = ref(null), cargando = ref(false), error = ref('')
const ruedaAbierta = ref(false), raiz = ref(null)

const catalogo = computed(() => (datos.value ? datos.value.catalogo : []))
const activos = computed(() => catalogo.value.filter(c => c.activo))

const cargar = async () => {
  cargando.value = true; error.value = ''
  try { datos.value = await fetchJSON(`/tablero/indicadores?desde=${desde.value}&hasta=${hasta.value}`) }
  catch (e) { error.value = errMsg(e) }
  finally { cargando.value = false }
}
const elegirRango = (n) => { dias.value = n; desde.value = haceDias(n - 1); hasta.value = iso(new Date()); cargar() }
const personalizar = () => { dias.value = 0; if (desde.value && hasta.value) cargar() }

// La rueda: se guarda por usuario y se recalcula (lo apagado no se calcula).
const guardar = async (cambios) => {
  try {
    await fetchJSON('/tablero/indicadores/preferencias', { method: 'PUT', body: JSON.stringify({ activos: cambios }) })
    await cargar()
  } catch (e) { toast.error(errMsg(e)) }
}
const alternar = (c, v) => guardar({ [c.id]: !!v })
const todos = (v) => guardar(Object.fromEntries(catalogo.value.map(c => [c.id, v])))

const nombreEtapa = (clave, d) => (d.filas.find(f => f.etapa === clave) || {}).nombre || clave
const maxSerie = (d) => Math.max(1, ...d.filas.flatMap(s => [s.ingresos, s.entregas]))
const alto = (v, d) => `${Math.max(v ? 6 : 1, Math.round(60 * v / maxSerie(d)))}px`
const corta = (f) => `${f.slice(8, 10)}/${f.slice(5, 7)}`

const hojasExport = computed(() => {
  if (!datos.value) return []
  const i = datos.value.indicadores, hojas = [], h = formatoHoras
  const resumen = []
  for (const c of activos.value) {
    const d = i[c.id]
    if (d && d.tipo === 'tiempo') resumen.push([c.titulo, d.n, h(d.promedio), h(d.mediana), h(d.maximo)])
  }
  if (i.ciclo_total) { const g = i.ciclo_total.general; resumen.push(['Del turno a la entrega', g.n, h(g.promedio), h(g.mediana), h(g.maximo)]) }
  if (resumen.length) hojas.push({ nombre: 'Tiempos', columnas: ['Indicador', 'Tarjetas', 'Promedio', 'Mediana', 'Máximo'].map((t, v) => ({ t, v })), filas: resumen })
  if (i.cuellos) hojas.push({ nombre: 'Acumulación', columnas: ['Etapa', 'Abiertas', 'Promedio', 'La más vieja', 'Referencia'].map((t, v) => ({ t, v })), filas: i.cuellos.filas.map(f => [f.nombre, f.abiertas, h(f.promedio), h(f.mas_vieja), f.referencia]) })
  if (i.pausas) hojas.push({ nombre: 'Pausas', columnas: ['Motivo', 'Veces', 'Promedio', 'Total', '%'].map((t, v) => ({ t, v })), filas: i.pausas.filas.map(f => [f.motivo, f.veces, h(f.promedio), h(f.total), f.porcentaje]) })
  if (i.entregas_semana) hojas.push({ nombre: 'Por semana', columnas: ['Semana (lunes)', 'Ingresos', 'Entregas'].map((t, v) => ({ t, v })), filas: i.entregas_semana.filas.map(s => [s.semana, s.ingresos, s.entregas]) })
  if (i.retrocesos) hojas.push({ nombre: 'Retrocesos', columnas: ['De', 'A', 'Veces'].map((t, v) => ({ t, v })), filas: i.retrocesos.filas.map(f => [f.de, f.a, f.veces]) })
  if (i.acciones_usuarios) hojas.push({ nombre: 'Pasos por persona', columnas: ['Persona', 'Pasos'].map((t, v) => ({ t, v })), filas: i.acciones_usuarios.por_usuario.map(u => [u.usuario, u.pasos]) })
  if (!hojas.length) hojas.push({ nombre: 'Indicadores', columnas: [{ t: 'Indicador', v: 0 }], filas: activos.value.map(c => [c.titulo]) })
  return hojas
})

const fuera = (e) => { if (ruedaAbierta.value && raiz.value && !raiz.value.contains(e.target)) ruedaAbierta.value = false }
onMounted(() => { cargar(); document.addEventListener('click', fuera) })
onBeforeUnmount(() => document.removeEventListener('click', fuera))
</script>

<style scoped>
.ind { display: grid; gap: 12px; min-width: 0; }
.ind__barra { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
.ind__rango { display: flex; gap: 6px; flex-wrap: wrap; align-items: flex-end; }
.ind__fecha { display: grid; gap: 2px; font-size: .75rem; color: var(--muted); }
.ind__fecha input { padding: 4px 8px; }
.ind__acc { display: flex; gap: 8px; align-items: center; }
.ind__rueda { position: relative; }
.ind__pop { position: absolute; right: 0; top: calc(100% + 6px); z-index: 130; width: 340px; max-height: 70vh; overflow: auto; background: var(--surface); border: 1px solid var(--border-soft); border-radius: 10px; padding: 12px; box-shadow: 0 10px 30px rgba(0, 0, 0, .25); }
.ind__pop-t { margin: 0 0 2px; font-weight: 700; }
.ind__pop .sub { margin: 0 0 8px; font-size: .78rem; }
.ind__sw { display: flex; align-items: center; gap: 10px; padding: 5px 0; cursor: pointer; font-size: .88rem; }
.ind__sw input { appearance: none; width: 34px; height: 20px; border-radius: 10px; background: var(--border-soft, #94a3b8); position: relative; cursor: pointer; flex: none; transition: background .15s; }
.ind__sw input::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .15s; }
.ind__sw input:checked { background: var(--primary, #2563eb); }
.ind__sw input:checked::after { transform: translateX(14px); }
.ind__sw input:focus-visible { outline: 2px solid var(--primary, #2563eb); outline-offset: 2px; }
.ind__pop-acc { display: flex; justify-content: space-between; margin-top: 8px; }
.ind__nota { margin: 0; font-size: .8rem; max-width: 900px; }
.ind__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; align-items: start; }
.ind__card { background: var(--surface); border: 1px solid var(--border-soft); border-radius: 10px; padding: 12px 14px; min-width: 0; }
.ind__card--ancha { grid-column: span 2; }
@media (max-width: 760px) { .ind__card--ancha { grid-column: span 1; } }
.ind__card header { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
.ind__card h3 { margin: 0; font-size: .95rem; }
.ind__off { background: none; border: 0; color: var(--muted); cursor: pointer; font-size: .85rem; padding: 0 2px; opacity: .6; }
.ind__off:hover { opacity: 1; }
.ind__ayuda { margin: 2px 0 8px; font-size: .76rem; color: var(--muted); }
.ind__big { margin: 4px 0; font-size: 1.9rem; font-weight: 700; line-height: 1.1; }
.ind__big small { font-size: .75rem; font-weight: 400; color: var(--muted); }
.ind__vacio { color: var(--muted); font-size: .85rem; margin: 6px 0; }
.ind__dl { display: flex; gap: 16px; flex-wrap: wrap; margin: 6px 0; }
.ind__dl dt { font-size: .72rem; color: var(--muted); }
.ind__dl dd { margin: 0; font-weight: 600; }
.ind__alerta dd { color: var(--danger, #dc2626); }
.ind__dest { margin: 0 0 6px; font-size: .88rem; }
.ind__t { width: 100%; border-collapse: collapse; font-size: .82rem; margin-top: 6px; }
.ind__t th { text-align: left; font-weight: 600; color: var(--muted); font-size: .74rem; padding: 3px 6px; border-bottom: 1px solid var(--border-soft); }
.ind__t td { padding: 4px 6px; border-bottom: 1px solid var(--border-soft); }
.ind__t .num { text-align: right; font-variant-numeric: tabular-nums; }
.ind__peor td { background: rgba(245, 158, 11, .14); font-weight: 600; }
.ind__pt { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; background: var(--pc, #94a3b8); }
.pausa--presupuesto { --pc: #3b82f6; } .pausa--terceros { --pc: #ec4899; } .pausa--repuestos { --pc: #f97316; } .pausa--mecanico { --pc: #14b8a6; }
.ind__barras { display: flex; gap: 10px; align-items: flex-end; overflow-x: auto; padding: 6px 0; }
.ind__sem { display: grid; justify-items: center; gap: 2px; min-width: 44px; }
.ind__cols { display: flex; gap: 3px; align-items: flex-end; height: 64px; }
.ind__cols i, .ind__leyenda i { display: inline-block; width: 14px; border-radius: 3px 3px 0 0; }
.b-ing { background: #3b82f6; } .b-ent { background: #22c55e; }
.ind__leyenda i { width: 10px; height: 10px; border-radius: 2px; margin: 0 4px 0 8px; }
.ind__leyenda { font-size: .76rem; margin: 2px 0 0; }
.ind__num { font-size: .72rem; font-variant-numeric: tabular-nums; }
.ind__sem small { color: var(--muted); font-size: .7rem; }
</style>
