<template>
  <div class="im-group">
    <!-- CABECERA Y FILTROS -->
    <header class="header-with-actions mb-25 pb-15 border-bottom">
      <span class="im-eyebrow">Evaluación de Rendimiento Individual</span>

      <div class="header-controls">
        <BotonExportar titulo="Rendimiento del personal" nombre="rendimiento-personal" :columnas="colsExport" :filas="tiempos" />
        <select v-model="mecanicoSeleccionado" class="form-control select-sm">
          <option value="todos">Ver Taller Completo (Consolidado)</option>
          <option v-for="m in tiempos" :key="m.legajo" :value="m.legajo">{{ m.nombre }} ({{ m.legajo }})</option>
        </select>

        <div class="view-toggle">
          <button class="btn btn-sm" :class="vistaOcio === 'semanal' ? 'btn-primary' : 'btn-secondary'" @click="vistaOcio = 'semanal'">Vista Semanal</button>
          <button class="btn btn-sm" :class="vistaOcio === 'mensual' ? 'btn-primary' : 'btn-secondary'" @click="vistaOcio = 'mensual'">Vista Mensual</button>
        </div>
      </div>
    </header>

    <!-- ESTADOS DE CARGA / VACÍO -->
    <div v-if="store.loading" class="empty-state">Cargando informe de rendimiento...</div>
    <div v-else-if="!tiempos?.length" class="empty-state">No hay actividad registrada para el personal.</div>

    <!-- VISTA CONSOLIDADA (TALLER) -->
    <section v-else-if="mecanicoSeleccionado === 'todos'" class="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>Personal</th>
            <th>Hs Productivas</th>
            <th>Ocio Total</th>
            <th>Días sin login</th>
            <th>Eficacia</th>
            <th>Eficiencia</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in tiempos" :key="m.legajo">
            <td><strong>{{ m.nombre }}</strong></td>
            <td><span class="text-success">{{ formatHoras(m.hs_productivas) }} hs</span></td>
            <td><strong :class="{'text-danger': m.tiempo_muerto > 10}">{{ formatHoras(m.tiempo_muerto) }} hs</strong></td>
            <td>
              <button v-if="m.dias_ausentes_count > 0" class="btn btn-sm" v-can="'ausencia_justificar'" :class="sinJustificar(m) > 0 ? 'btn-danger' : 'btn-secondary'" @click="verAusencias(m)">
                {{ m.dias_ausentes_count }} día(s)
              </button>
              <span v-else class="text-muted">-</span>
            </td>
            <td><span :class="['badge', eficaciaDe(m) >= 85 ? 'bg-success' : 'bg-warning']">{{ eficaciaDe(m) }}%</span></td>
            <td><span :class="['badge', m.eficiencia_porcentaje >= 100 ? 'bg-success' : 'bg-danger']">{{ m.eficiencia_porcentaje }}%</span></td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- VISTA INDIVIDUAL -->
    <section v-else-if="mecanicoFiltrado" class="individual-view">
      
      <!-- Métricas Principales -->
      <div class="stats-grid mb-20">
        <div class="stat-card">
          <span class="stat-label">Días Asistidos</span>
          <span class="stat-value">{{ mecanicoFiltrado.dias_asistidos }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Horas Trabajadas</span>
          <span class="stat-value">{{ formatHoras(mecanicoFiltrado.hs_empleadas) }} hs</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">OTs Finalizadas</span>
          <span class="stat-value">{{ mecanicoFiltrado.ot_trabajadas }}</span>
        </div>
        <div class="stat-card stat-card--danger">
          <span class="stat-label">Tiempo Ocioso</span>
          <span class="stat-value">{{ formatHoras(mecanicoFiltrado.tiempo_muerto) }} hs</span>
        </div>
      </div>

      <!-- Gráficos -->
      <div class="charts-grid mb-20">
        <div class="card p-15">
          <h3 class="chart-title">Distribución del Tiempo</h3>
          <p class="chart-hint">Cómo se repartieron las horas: trabajo facturable, tareas internas y tiempo sin actividad registrada.</p>
          <div class="chart-wrapper">
            <Doughnut v-if="chartDistribucion" :data="chartDistribucion" :options="opcionesGraficoTorta" />
          </div>
        </div>
        <div class="card p-15">
          <h3 class="chart-title">Eficacia</h3>
          <p class="chart-hint">
            % de las horas exigidas que fueron productivas. Se apila lo hecho en <strong>OT de cliente</strong> más lo hecho en <strong>tareas internas extraordinarias</strong> (las rutinas, como limpieza, no suman ni restan acá).
          </p>
          <div class="chart-wrapper">
            <Bar v-if="chartEficacia" :data="chartEficacia" :options="opcionesEficacia" />
          </div>
        </div>
        <div class="card p-15">
          <h3 class="chart-title">Eficiencia</h3>
          <p class="chart-hint">
            Tiempo estimado vs. tiempo real de cada grupo por separado (más de 100% = más rápido de lo estimado). No se suman entre sí porque son dos comparaciones independientes.
          </p>
          <div class="chart-wrapper">
            <Bar v-if="chartEficiencia" :data="chartEficiencia" :options="opcionesEficiencia" />
          </div>
        </div>
      </div>

      <!-- Detalle de Ausencias -->
      <div v-if="mecanicoFiltrado.dias_ausentes_count > 0" class="alert mb-20">
        <strong>Días hábiles sin registro:</strong>
        <ul>
          <li v-for="aus in mecanicoFiltrado.dias_ausentes" :key="aus.fecha">
            {{ formatFecha(aus.fecha) }} - {{ aus.motivo || 'FALTA INJUSTIFICADA' }}
          </li>
        </ul>
      </div>

      <!-- Visualización Temporal (Mapa/Serie) -->
      <div class="visual-time-data mt-20">
        <div v-if="vistaOcio === 'semanal'" class="card p-15">
          <h3 class="chart-title">Mapa de Calor: Ocio Semanal</h3>
          <div class="table-wrapper">
            <table class="heatmap-table">
              <thead>
                <tr>
                  <th>Día \ Hora</th>
                  <th v-for="h in horasHeatmap" :key="h">{{ h }}:00</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in diasHeatmap" :key="d.id">
                  <td><strong>{{ d.nombre }}</strong></td>
                  <td v-for="h in horasHeatmap" :key="h" 
                      :style="{ backgroundColor: getHeatColor(d.id, h) }"
                      class="heatmap-cell"
                      :title="`${d.nombre} a las ${h}:00 - ${getOcioMins(d.id, h)} min ocio`">
                    <span v-if="getOcioMins(d.id, h) > 0" class="heat-text">{{ getOcioMins(d.id, h) }}m</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        
        <div v-else class="card p-15">
          <h3 class="chart-title">Evolución de Ocio Diario</h3>
          <div class="chart-wrapper">
            <Bar v-if="chartSerieMensual" :data="chartSerieMensual" :options="opcionesGraficoSerieMensual" />
            <p v-else class="text-muted text-center mt-10">Sin datos mensuales registrados</p>
          </div>
        </div>
      </div>
    </section>

    <ModalAusencias v-if="mecanicoModalLegajo" :mecanico="mecanicoModal" @close="mecanicoModalLegajo = null" @justificado="store.cargarInformes" />
  </div>
</template>


<script setup>
import { computed, ref } from 'vue'
import { useInformesStore } from '../../stores/useInformesStore'
import ModalAusencias from '../jefe/ModalAusencias.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { Doughnut, Bar } from 'vue-chartjs'
import { Chart as ChartJS, Title, Tooltip, Legend, ArcElement, BarElement, CategoryScale, LinearScale } from 'chart.js'

ChartJS.register(Title, Tooltip, Legend, ArcElement, BarElement, CategoryScale, LinearScale)

const store = useInformesStore()
const tiempos = computed(() => store.operativo?.tiempos_mecanicos || [])

const mecanicoSeleccionado = ref('todos')
const mecanicoFiltrado = computed(() => tiempos.value.find(m => m.legajo === mecanicoSeleccionado.value) || null)

const eficaciaDe = (m) => m.productividad_porcentaje ?? 0
const colsExport = [
  { t: 'Legajo', v: 'legajo' }, { t: 'Nombre', v: 'nombre' }, { t: 'OT trabajadas', v: 'ot_trabajadas', tipo: 'entero' }, { t: 'Hs exigidas', v: 'hs_exigidas', tipo: 'numero' },
  { t: 'Hs productivas', v: 'hs_productivas', tipo: 'numero' }, { t: 'Hs internas', v: 'hs_internas', tipo: 'numero' }, { t: 'Hs estimadas', v: 'hs_estimadas', tipo: 'numero' },
  { t: 'Tiempo muerto (hs)', v: 'tiempo_muerto', tipo: 'numero' }, { t: 'Días asistidos', v: 'dias_asistidos', tipo: 'entero' }, { t: 'Días sin login', v: 'dias_ausentes_count', tipo: 'entero' },
  { t: 'Eficacia (%)', v: (m) => eficaciaDe(m), tipo: 'numero' }, { t: 'Eficiencia (%)', v: 'eficiencia_porcentaje', tipo: 'numero' }, { t: 'Facturación generada', v: 'facturacion_generada', tipo: 'moneda' }
]

const mecanicoModalLegajo = ref(null)
const mecanicoModal = computed(() => tiempos.value.find(m => m.legajo === mecanicoModalLegajo.value) || null)

const sinJustificar = (m) => (m.dias_ausentes || []).filter(d => !d.motivo).length
const verAusencias = (m) => { mecanicoModalLegajo.value = m.legajo }

const formatFecha = (f) => new Date(f + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'long', day: '2-digit', month: '2-digit' })
const formatHoras = (n) => (n ?? 0).toLocaleString('es-AR', { maximumFractionDigits: 1 })

// --- CONFIGURACIÓN DE GRÁFICOS (Chart.js) ---
const opcionesGraficoTorta = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 15 } } }
}

// Eficacia SÍ es aditiva (OT + Interna extraordinaria = el total sobre
// hs_exigidas), así que se puede apilar en una sola barra sin falsear nada.
const opcionesEficacia = {
  responsive: true,
  maintainAspectRatio: false,
  scales: {
    x: { stacked: true },
    y: { stacked: true, beginAtZero: true, max: 120 }
  },
  plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } } }
}

// Eficiencia NO es aditiva (cada barra es su propio ratio: estimado/real de
// ESE grupo) — nunca deben apilarse, van una al lado de la otra.
const opcionesEficiencia = {
  responsive: true,
  maintainAspectRatio: false,
  scales: { y: { beginAtZero: true, max: 150 } },
  plugins: { legend: { display: false } }
}

const chartDistribucion = computed(() => {
  if (!mecanicoFiltrado.value) return null;
  const m = mecanicoFiltrado.value;
  return {
    labels: ['Productivo (hs)', 'Internas (hs)', 'Ocio (hs)'],
    datasets: [{
      data: [m.hs_productivas, m.hs_internas, m.tiempo_muerto],
      backgroundColor: ['#2e9e60', '#3b7ddd', '#d9534f']
    }]
  }
})

// Barra apilada: cuánto de la Eficacia total vino de OTs de cliente y
// cuánto de tareas internas extraordinarias (las rutinas no aportan nada acá).
const chartEficacia = computed(() => {
  if (!mecanicoFiltrado.value) return null;
  const m = mecanicoFiltrado.value;
  return {
    labels: ['Eficacia'],
    datasets: [
      { label: 'OT de cliente', data: [m.productividad_ot_porcentaje ?? 0], backgroundColor: '#3b7ddd' },
      { label: 'Tareas internas', data: [m.productividad_interna_porcentaje ?? 0], backgroundColor: '#d79a1e' }
    ]
  }
})

// Dos barras independientes lado a lado: cada una compara su propio
// estimado contra su propio real, no se pueden sumar entre sí. Si el
// mecánico no tuvo tareas internas extraordinarias en el período, esa
// barra directamente no se dibuja (eficiencia_interna_porcentaje = null).
const chartEficiencia = computed(() => {
  if (!mecanicoFiltrado.value) return null;
  const m = mecanicoFiltrado.value;
  const labels = ['Eficiencia OT']
  const data = [m.eficiencia_ot_porcentaje ?? 0]
  const colores = ['#2e9e60']
  if (m.eficiencia_interna_porcentaje !== null && m.eficiencia_interna_porcentaje !== undefined) {
    labels.push('Eficiencia Interna')
    data.push(m.eficiencia_interna_porcentaje)
    colores.push('#d79a1e')
  }
  return {
    labels,
    datasets: [{ data, backgroundColor: colores, borderRadius: 4 }]
  }
})

// --- LÓGICA DEL MAPA DE CALOR ---
const nombresTipoDescanso = {
  normal: 'Día normal',
  fin_de_semana: 'Después de finde',
  fin_de_semana_largo: 'Después de finde largo / feriado',
  permiso_previo: 'Después de permiso'
}
const coloresTipoDescanso = {
  normal: '#8b95a5',
  fin_de_semana: '#3b7ddd',
  fin_de_semana_largo: '#2e9e60',
  permiso_previo: '#d79a1e'
}

const vistaOcio = ref('semanal') // 'semanal' | 'mensual'

const patronesDescanso = computed(() => store.operativo?.patrones_descanso || [])

const chartPatrones = computed(() => {
  if (!patronesDescanso.value.length) return null
  return {
    labels: patronesDescanso.value.map(p => nombresTipoDescanso[p.tipo_descanso] || p.tipo_descanso),
    datasets: [{
      label: '% de ocio promedio',
      data: patronesDescanso.value.map(p => p.ocio_promedio_porcentaje),
      backgroundColor: patronesDescanso.value.map(p => coloresTipoDescanso[p.tipo_descanso] || '#8b95a5')
    }]
  }
})

const opcionesGraficoPatrones = {
  responsive: true, maintainAspectRatio: false, indexAxis: 'y',
  scales: { x: { beginAtZero: true, max: 100, title: { display: true, text: '% de tiempo ocioso' } } },
  plugins: { legend: { display: false } }
}

const serieDiariaMecanico = computed(() => mecanicoFiltrado.value?.serie_diaria || [])
const formatFechaCorta = (f) => new Date(f + 'T12:00:00Z').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })

const chartSerieMensual = computed(() => {
  if (!serieDiariaMecanico.value.length) return null
  return {
    labels: serieDiariaMecanico.value.map(d => formatFechaCorta(d.fecha)),
    datasets: [{
      label: '% de ocio',
      data: serieDiariaMecanico.value.map(d => d.ocio_porcentaje),
      backgroundColor: serieDiariaMecanico.value.map(d => coloresTipoDescanso[d.tipo_descanso] || '#8b95a5')
    }]
  }
})

const opcionesGraficoSerieMensual = {
  responsive: true, maintainAspectRatio: false,
  scales: { y: { beginAtZero: true, max: 100 } },
  plugins: { legend: { display: false } }
}

const horasHeatmap = [8, 9, 10, 11, 12, 14, 15, 16, 17];
const diasHeatmap = [
  {id: 1, nombre: 'Lunes'}, {id: 2, nombre: 'Martes'}, {id: 3, nombre: 'Miércoles'},
  {id: 4, nombre: 'Jueves'}, {id: 5, nombre: 'Viernes'}, {id: 6, nombre: 'Sábado'}
];

const mapaOcioIndexado = computed(() => {
  const mapa = mecanicoFiltrado.value?.mapa_ocio
  if (!mapa) return new Map()
  return new Map(mapa.map(celda => [`${celda.dia}-${celda.hora}`, celda.minutos_ocio]))
})

const getOcioMins = (dia, hora) => mapaOcioIndexado.value.get(`${dia}-${hora}`) || 0

const getHeatColor = (dia, hora) => {
  if (dia === 6 && hora >= 13) return 'var(--border-soft)';
  const mins = getOcioMins(dia, hora);
  if (mins <= 0) return 'var(--border-soft)';
  const opacity = Math.min(mins / 60, 1) * 0.9;
  return `rgba(217, 83, 79, ${opacity + 0.1})`;
}
</script>

<style scoped>
.im-group { padding-top: 10px; }
.header-with-actions {
  display: flex;
  justify-content: space-between;
  align-items: start;
  flex-wrap: wrap;
  gap: 15px;
  position: relative;
  z-index: 2;
}
.im-eyebrow { font-size: 0.85rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--primary-text); display: block; }
.header-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.header-controls .select-sm {
  min-width: 220px;
}
.table-wrapper { overflow-x: auto; background: var(--surface); border: 1px solid var(--border-soft); border-radius: var(--radius); box-shadow: var(--shadow-sm); }
.badge { padding: 3px 10px; border-radius: 999px; color: #fff; font-weight: 650; font-size: 0.8rem; }
.bg-success { background: var(--success-solid); }
.bg-warning { background: var(--warning-solid); color: #fff; }
.bg-danger { background: var(--danger-solid); }
.text-success { color: var(--success); font-weight: 600; }
.text-muted { color: var(--muted); }
.text-danger { color: var(--danger); }
.mb-15 { margin-bottom: 15px; }
.mt-15 { margin-top: 15px; }
.mt-10 { margin-top: 10px; }
/* Estas 4 clases las usa el template (header, stats-grid, charts-grid)
   pero no existían definidas en ningún lado del CSS del proyecto —
   por eso no había separación real entre el header, las tarjetas y los
   gráficos, aunque el markup "pedía" el espaciado. */
.mb-20 { margin-bottom: 20px; }
.mb-25 { margin-bottom: 25px; }
.pb-15 { padding-bottom: 15px; }
.border-bottom { border-bottom: 1px solid var(--border-soft); }
.stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 16px; }
.stat-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: var(--surface-raised, var(--surface));
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px 14px;
  text-align: center;
  box-shadow: var(--shadow-sm);
  min-height: 90px;
}
.stat-label {
  font-size: 0.78rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: var(--text-soft);
}
.stat-value {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--text);
}
.stat-card--danger {
  border-color: var(--danger);
  background: var(--danger-light, var(--surface-raised));
}
.stat-card--danger .stat-label,
.stat-card--danger .stat-value {
  color: var(--danger);
}
.chart-hint { font-size: 0.85rem; color: var(--muted); text-align: center; margin: 0 0 12px; }
.card {
  background: var(--surface);
  border-radius: 8px;
  border: 1px solid var(--border-soft);
  box-shadow: var(--shadow-sm);
  position: relative;
  z-index: 0;
  overflow: hidden;
  min-width: 0;
}
.view-toggle { display: flex; gap: 8px; }
.legend-inline { display: flex; flex-wrap: wrap; gap: 14px; font-size: 0.8rem; color: var(--text-soft); }
.legend-item { display: flex; align-items: center; gap: 6px; }
.legend-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }

.chart-title { font-size: 1rem; color: var(--primary-text); text-align: center; margin-bottom: 10px; }
.charts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 20px;
  align-items: start;
}

/*  
  Contenedor envolvente fundamental para Chart.js 
  Evita que vue-chartjs crezca de forma infinita cuando maintainAspectRatio=false
*/
.chart-wrapper {
  position: relative;
  height: 250px;
  width: 100%;
}

/* Estilos para el Mapa de Calor */
.heatmap-table th, .heatmap-table td { 
  padding: 6px; 
  text-align: center; 
  border: 1px solid var(--border-soft); 
  font-size: 0.8rem; 
}
.heatmap-cell { 
  min-width: 45px; 
  transition: filter 0.2s; 
}
.heatmap-cell:hover { 
  filter: brightness(0.9); 
}
.heat-text { 
  font-size: 0.75rem; 
  font-weight: bold; 
  color: #842029; 
}

</style>
