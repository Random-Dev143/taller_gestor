<template>
  <div class="flat" ref="rootRef">
    <div class="header-row">
      <span class="toolbar-spacer"></span>
      <div class="pdf-actions" v-if="store.financiero">
        <button class="btn btn-outline btn-sm" @click="exportarPDF" :disabled="exportando">
          {{ exportando ? 'Generando PDF...' : 'Previsualizar PDF' }}
        </button>
        <button class="btn btn-sm" @click="descargarPDF" :disabled="exportando || !ultimoPdf"><AppIcon name="download" /> Descargar</button>
        <BotonExportar titulo="Informe mensual (datos)" :subtitulo="`Del ${store.desde} al ${store.hasta}`" nombre="informe-mensual" :hojas="hojasDatos" />
      </div>
    </div>

    <div class="dashboard-controls">
      <div class="date-group">
        <label>Desde:</label>
        <input type="date" v-model="store.desde" class="form-control date-input" />
      </div>
      <div class="date-group">
        <label>Hasta:</label>
        <input type="date" v-model="store.hasta" class="form-control date-input" />
      </div>
      <button class="btn" @click="store.cargarInformes" :disabled="store.loading">
        {{ store.loading ? 'Cargando...' : 'Generar Reporte' }}
      </button>
    </div>

    <div v-if="store.loading" class="loading-state"><div class="spinner"></div>Procesando métricas...</div>
    <p v-else-if="!store.financiero" class="empty-state">Seleccione el rango de fechas y presione "Generar Reporte".</p>

    <div v-else>
      <div class="stats-grid mt-15" ref="kpisRef">
        <div class="stat-card stat-card--eficiencia">
          <span class="stat-label">Eficiencia (Total Cerradas)</span>
          <span class="stat-value" v-if="store.financiero.resumen.eficiencia_pct !== null">{{ store.financiero.resumen.eficiencia_pct }}%</span>
          <span class="stat-value" v-else>—</span>
          <span class="stat-sub">
            {{ store.financiero.resumen.cantidad_mismo_dia }} de {{ store.financiero.resumen.total_ot }} OTs se abrieron y cerraron el mismo día
            <template v-if="deltaPuntosEficiencia !== null">
              ({{ deltaPuntosEficiencia >= 0 ? '▲' : '▼' }} {{ Math.abs(deltaPuntosEficiencia).toFixed(1) }} pts vs. período anterior)
            </template>
          </span>
        </div>
        <div class="stat-card stat-card--eficiencia" v-if="enPlazo">
          <span class="stat-label">{{ enPlazo.nombre }}</span>
          <span class="stat-value" v-if="enPlazo.pct !== null">{{ enPlazo.pct }}%</span>
          <span class="stat-value" v-else>—</span>
          <span class="stat-sub">
            <template v-if="enPlazo.total">{{ enPlazo.a_tiempo }} de {{ enPlazo.total }} tareas ({{ textoClases }}) terminadas dentro de {{ enPlazo.horas }} h desde que se comenzaron.</template>
            <template v-else>Todavía no hay tareas terminadas en el período.</template>
            Meta: {{ enPlazo.meta_pct }} %<template v-if="enPlazo.cumple !== null"> — {{ enPlazo.cumple ? 'cumplida' : 'sin cumplir' }}</template>
            <template v-if="deltaPuntosEnPlazo !== null">
              ({{ deltaPuntosEnPlazo >= 0 ? '▲' : '▼' }} {{ Math.abs(deltaPuntosEnPlazo).toFixed(1) }} pts vs. período anterior)
            </template>
          </span>
        </div>
        <div class="stat-card highlight-card">
          <span class="stat-label">Facturación Total</span>
          <span class="stat-value">{{ formatCurrency(store.financiero.resumen.total_facturado) }}</span>
          <DeltaBadge :valor="deltaFacturacion" />
        </div>
        <div class="stat-card">
          <span class="stat-label">Ticket Promedio</span>
          <span class="stat-value">{{ formatCurrency(store.financiero.resumen.facturacion_promedio) }}</span>
          <DeltaBadge :valor="deltaTicket" />
        </div>
        <div class="stat-card">
          <span class="stat-label">Mano de Obra</span>
          <span class="stat-value">{{ formatCurrency(store.financiero.resumen.total_mano_obra) }}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Repuestos</span>
          <span class="stat-value">{{ formatCurrency(store.financiero.resumen.total_repuestos) }}</span>
        </div>
        <div class="stat-card" title="Compras directas y servicios de terceros cargados en las OT, sin IVA">
          <span class="stat-label">Cargos directos</span>
          <span class="stat-value">{{ formatCurrency(store.financiero.resumen.total_cargos_directos || 0) }}</span>
          <small v-if="store.financiero.resumen.total_cargos_directos" class="stat-sub">Costo {{ formatCurrency(store.financiero.resumen.costo_cargos_directos || 0) }} · margen {{ formatCurrency((store.financiero.resumen.total_cargos_directos || 0) - (store.financiero.resumen.costo_cargos_directos || 0)) }}</small>
        </div>
        <div class="stat-card">
          <span class="stat-label">OT Totales</span>
          <span class="stat-value">{{ store.financiero.resumen.total_ot }}</span>
          <DeltaBadge :valor="deltaOts" invertido />
        </div>
        <div class="stat-card">
          <span class="stat-label">{{ marcaNombre ? `OT ${marcaNombre}` : 'OT de la marca' }}</span>
          <span class="stat-value">{{ store.financiero.resumen.total_iveco }}</span>
          <span class="stat-sub">{{ pctSobreTotalOts(store.financiero.resumen.total_iveco) }}% del total — incluye garantía</span>
          <DeltaBadge :valor="deltaOtsIveco" invertido />
        </div>
        <div class="stat-card">
          <span class="stat-label">{{ marcaNombre ? `OT otras marcas (no ${marcaNombre})` : 'OT otras marcas' }}</span>
          <span class="stat-value">{{ store.financiero.resumen.total_no_iveco || 0 }}</span>
          <span class="stat-sub">{{ pctSobreTotalOts(store.financiero.resumen.total_no_iveco) }}% del total</span>
          <DeltaBadge :valor="deltaOtsOtrasMarcas" invertido />
        </div>
        <div class="stat-card">
          <span class="stat-label">OT Garantía</span>
          <span class="stat-value">{{ store.financiero.resumen.total_garantia }}</span>
          <span class="stat-sub">{{ pctSobreTotalOts(store.financiero.resumen.total_garantia) }}% del total</span>
          <DeltaBadge :valor="deltaOtsGarantia" invertido />
        </div>
        <div class="stat-card">
          <span class="stat-label">Ciclo Promedio</span>
          <span class="stat-value">{{ store.taller.ciclo_promedio }} días</span>
        </div>
        <div class="stat-card stat-card--danger">
          <span class="stat-label">Pérdida por Bonificaciones</span>
          <span class="stat-value">− {{ formatCurrency(store.financiero.resumen.total_descuentos) }}</span>
          <span class="stat-sub">
            {{ store.financiero.resumen.cantidad_descuentos || 0 }} OT{{ (store.financiero.resumen.cantidad_descuentos || 0) === 1 ? '' : 's' }} autorizada{{ (store.financiero.resumen.cantidad_descuentos || 0) === 1 ? '' : 's' }}
          </span>
        </div>
        <div class="stat-card stat-card--warning" v-if="store.financiero.resumen.total_descuentos_pendientes > 0">
          <span class="stat-label">Bonificaciones Pendientes de Autorizar</span>
          <span class="stat-value">{{ formatCurrency(store.financiero.resumen.total_descuentos_pendientes) }}</span>
          <span class="stat-sub">
            {{ store.financiero.resumen.cantidad_descuentos_pendientes }} OT{{ store.financiero.resumen.cantidad_descuentos_pendientes === 1 ? '' : 's' }} esperando aprobación del admin
          </span>
        </div>
        <div class="stat-card stat-card--warning" v-if="store.financiero.resumen.cantidad_finalizadas_sin_montos > 0">
          <span class="stat-label">OTs Cerradas Sin Montos Cargados</span>
          <span class="stat-value">{{ store.financiero.resumen.cantidad_finalizadas_sin_montos }}</span>
          <span class="stat-sub">Posible olvido de carga antes de cerrar — revisar</span>
        </div>
        <div class="stat-card" v-if="store.financiero.resumen.total_garantia > 0">
          <span class="stat-label">Horas Reales en Garantía</span>
          <span class="stat-value">{{ formatHoras(store.financiero.resumen.hs_garantia_reales) }}</span>
          <span class="stat-sub">Trabajadas efectivamente en OTs de garantía</span>
        </div>
        <div class="stat-card" v-if="store.financiero.resumen.total_garantia > 0">
          <span class="stat-label">Horas Facturadas en Garantía</span>
          <span class="stat-value">{{ formatHoras(store.financiero.resumen.hs_garantia_facturacion_estimada) }}</span>
          <span class="stat-sub" v-if="store.financiero.resumen.cantidad_garantia_facturacion_pendiente > 0">
            Estimado: {{ store.financiero.resumen.cantidad_garantia_facturacion_pendiente }} OT{{ store.financiero.resumen.cantidad_garantia_facturacion_pendiente === 1 ? '' : 's' }} todavía sin el dato de fábrica (usa horas reales mientras tanto)
          </span>
          <span class="stat-sub" v-else>Dato de facturación completo para todas las OTs del período</span>
        </div>
      </div>
      <p class="chart-hint" v-if="store.financiero.resumen_anterior">
        Comparado contra el período equivalente inmediatamente anterior.
      </p>

      <hr class="divider" />

      <div class="section-block" ref="financieroRef">
        <div class="header-with-actions">
          <h3>Evolución de Facturación</h3>
          <div style="display:flex; gap: 8px; flex-wrap: wrap;">
            <select v-model="modoFacturacion" class="form-control select-sm no-print">
              <option value="apilado">Apilado (Suma Total)</option>
              <option value="agrupado">Agrupado (Lado a Lado)</option>
            </select>
            <select v-model="agrupacionFinanciera" class="form-control select-sm">
              <option value="diaria">Diaria</option>
              <option value="semanal">Semanal</option>
              <option value="quincenal">Quincenal</option>
              <option value="mensual">Mensual</option>
            </select>
          </div>
        </div>
        <p class="chart-hint">Suma facturada por Mano de Obra y Repuestos en cada período elegido.</p>
        <div class="chart-box">
          <Bar v-if="datosFinancierosAgrupados.length" :data="chartFinanciero" :options="opcionesBarraMonedaConfig" />
          <p v-else class="empty-state">No hay facturación registrada en este período.</p>
        </div>
      </div>

      <hr class="divider" />

      <div class="charts-grid">
        <div class="section-block" ref="tendenciaRef">
          <div class="header-with-actions">
            <h3>Tendencia: Abiertas vs. Cerradas</h3>
            <select v-model="agrupacionTendencia" class="form-control select-sm">
              <option value="diaria">Diaria</option>
              <option value="semanal">Semanal</option>
              <option value="mensual">Mensual</option>
            </select>
          </div>
          <p class="chart-hint">Si "Abiertas" supera a "Cerradas", se acumula trabajo.</p>
          <div class="chart-box">
            <Line v-if="datosTendenciaAgrupados.length" :data="chartTendencia" :options="opcionesLineaCantidad" />
            <p v-else class="empty-state">Sin movimientos en este período.</p>
          </div>
        </div>

        <div class="section-block" ref="diasSemanaRef">
          <div class="header-with-actions">
            <h3>Concentración por Día de la Semana</h3>
          </div>
          <p class="chart-hint">¿Qué días de la semana ingresan y salen más vehículos? El promedio divide el total de cada día por la cantidad de veces que ese día cayó dentro del período elegido.</p>
          <div class="chart-box">
            <Bar v-if="datosDiasSemana.some(d => d.aperturas > 0 || d.cierres > 0)" :data="chartDiasSemana" :options="opcionesBarraCantidades" />
            <p v-else class="empty-state">Sin movimientos en este período.</p>
          </div>
          <div class="table-wrapper mt-15">
            <table>
              <thead><tr><th>Día</th><th>Aperturas</th><th>Prom./día</th><th>Cierres</th><th>Prom./día</th></tr></thead>
              <tbody>
                <tr v-for="d in datosDiasSemana" :key="d.dia">
                  <td>{{ d.etiqueta }}</td>
                  <td>{{ d.aperturas }}</td>
                  <td>{{ d.promedioAperturas.toFixed(1) }}</td>
                  <td>{{ d.cierres }}</td>
                  <td>{{ d.promedioCierres.toFixed(1) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <hr class="divider" />

      <div class="charts-grid">
        <div class="section-block" ref="aperturasDiaSemanaRef">
          <h3>Aperturas por Día de la Semana</h3>
          <p class="chart-hint">Qué días de la semana entran más vehículos al taller — útil para anticipar la carga de trabajo de asesores.</p>
          <div class="chart-box chart-box-doughnut">
            <Doughnut v-if="datosDiasSemana.some(d => d.aperturas > 0)" :data="chartAperturasDiaSemana" :options="opcionesDoughnut" />
            <p v-else class="empty-state">Sin aperturas en este período.</p>
          </div>
        </div>

        <div class="section-block" ref="cierresDiaSemanaRef">
          <h3>Cierres por Día de la Semana</h3>
          <p class="chart-hint">Qué días de la semana se terminan más OTs — útil para nivelar la carga de trabajo de los mecánicos durante la semana.</p>
          <div class="chart-box chart-box-doughnut">
            <Doughnut v-if="datosDiasSemana.some(d => d.cierres > 0)" :data="chartCierresDiaSemana" :options="opcionesDoughnut" />
            <p v-else class="empty-state">Sin cierres en este período.</p>
          </div>
        </div>
      </div>

      <hr class="divider" />

      <div ref="rendimientoOperativoRef">
        <TableroOperativo />
      </div>

      <hr class="divider" />

      <div class="charts-grid">
        <div class="section-block" ref="aporteMecanicosRef">
          <div class="header-with-actions">
            <h3>Aporte por Mecánico (Facturación)</h3>
            <select v-model="modoAporteMecanico" class="form-control select-sm no-print">
              <option value="facturacion">Facturación (Mano de Obra)</option>
              <option value="ordenes">Órdenes Trabajadas</option>
            </select>
          </div>
          <p class="chart-hint">Cuánto facturó (o cuántas OTs trabajó) cada mecánico en el período.</p>
          <div class="chart-box">
            <Bar v-if="store.operativo.tiempos_mecanicos?.length" :data="chartAporteMecanico" :options="opcionesAporteMecanico" />
            <p v-else class="empty-state">Sin datos en este período.</p>
          </div>
        </div>

        <div class="section-block" ref="tiemposRef">
          <div class="header-with-actions">
            <h3>Desviación de Tiempos (Estimado vs Real)</h3>
            <select v-model="mecanicoSeleccionado" class="form-control select-sm">
              <option value="todos">Taller Completo (Suma)</option>
              <option value="separados">Comparativa Mecánicos</option>
              <option v-for="m in store.operativo.tiempos_mecanicos" :key="m.legajo" :value="m.legajo">{{ m.nombre }}</option>
            </select>
          </div>
          <p class="chart-hint">Compara el tiempo presupuestado contra el tiempo real trabajado por OT.</p>
          <div class="chart-box">
            <Bar v-if="datosTiempos.length" :data="chartTiempos" :options="opcionesBarraHoras" />
            <p v-else class="empty-state">Sin actividades finalizadas en este período.</p>
          </div>
        </div>
      </div>

      <hr class="divider" />

      <div class="section-block" ref="rentabilidadMecanicosRef">
        <div class="header-with-actions">
          <h3>Rentabilidad Monetaria por Eficiencia</h3>
          <select v-model="modoRentabilidad" class="form-control select-sm no-print">
            <option value="separados">Comparativa Mecánicos</option>
            <option value="taller">Taller Completo (Consolidado)</option>
          </select>
        </div>
        <p class="chart-hint">Valor monetario del tiempo ahorrado (verde) o excedido (rojo) respecto al presupuestado.</p>
        <div class="chart-box">
          <Bar v-if="datosRentabilidad.length" :data="chartRentabilidad" :options="opcionesBarraRentabilidad" />
          <p v-else class="empty-state">Sin datos de eficiencia en este período.</p>
        </div>
      </div>

      <hr class="divider" />

      <div class="charts-grid">
        <div class="section-block" ref="cuellosRef">
          <div class="header-with-actions">
            <h3>Cuellos de Botella (Tiempos por Estado)</h3>
            <div style="display:flex; gap: 8px;" class="no-print">
              <input type="text" v-model="store.filtroCuellos" placeholder="Filtrar OT o Patente" class="form-control select-sm" @keyup.enter="store.cargarInformes" style="text-transform: uppercase;" />
              <button class="btn btn-sm" @click="store.cargarInformes" title="Buscar" aria-label="Buscar"><AppIcon name="search" /></button>
            </div>
          </div>
          <p class="chart-hint">Tiempo promedio que pasan las OTs en cada estado del taller (dónde se traban).</p>
          <div class="chart-box">
            <Bar v-if="store.taller.permanencia_estado?.length" :data="chartCuellos" :options="opcionesBarraHorasHorizontal" />
            <p v-else class="empty-state">Sin datos de permanencia por estado.</p>
          </div>
        </div>
        
        <div class="section-block" ref="composicionRef">
          <h3>Composición del Trabajo</h3>
          <p class="chart-hint">Proporción de OTs por tipo: garantía, particular, siniestro, etc.</p>
          <div class="chart-box chart-box-doughnut">
            <Doughnut v-if="calidadData.datasets[0].data.some(v => v > 0)" :data="calidadData" :options="opcionesDoughnut" />
            <p v-else class="empty-state">Sin OTs en este período.</p>
          </div>
        </div>
      </div>

      <hr class="divider" />

      <div class="charts-grid">
        <div class="section-block" ref="repuestosManoObraRef">
          <h3>Distribución: Mano de Obra, Repuestos y Cargos directos</h3>
          <p class="chart-hint">Qué parte de lo facturado corresponde a mano de obra, a repuestos y a cargos directos (compras directas y servicios de terceros). Todo sin IVA.</p>
          <div class="chart-box chart-box-doughnut">
            <Doughnut v-if="(store.financiero.resumen.total_repuestos + store.financiero.resumen.total_mano_obra + (store.financiero.resumen.total_cargos_directos || 0)) > 0" :data="chartRepuestosManoObra" :options="opcionesDoughnutMoneda" />
            <p v-else class="empty-state">Sin facturación registrada.</p>
          </div>
        </div>

        <div class="section-block" ref="garantiaRef">
          <h3>Facturación: Garantía vs. Facturable</h3>
          <p class="chart-hint">Cuánto de lo trabajado se cobró al cliente y cuánto quedó cubierto por garantía.</p>
          <div class="chart-box chart-box-doughnut">
            <Doughnut v-if="(store.financiero.resumen.monto_garantia + store.financiero.resumen.monto_facturable) > 0" :data="chartGarantia" :options="opcionesDoughnutMoneda" />
            <p v-else class="empty-state">Sin facturación registrada.</p>
          </div>
        </div>
      </div>

      <hr class="divider" />

      <RankingClientes v-if="verRankingCompleto" :desde="store.desde" :hasta="store.hasta" @cerrar="verRankingCompleto = false" />
      <div class="charts-grid">
        <div class="section-block" ref="clientesRef">
          <h3>Clientes Recurrentes (Top 10)</h3>
          <p class="chart-hint">Clientes que más facturación generaron en el período, ordenados de mayor a menor.
            <button type="button" class="btn btn-ghost btn-sm" @click="verRankingCompleto = true">Ver ranking completo (todos los clientes)</button></p>
          <p v-if="!store.financiero.top_clientes?.length" class="chart-hint">Todavía no hay OTs finalizadas en el período; el ranking completo igual muestra a los clientes que ingresaron.</p>
          <div v-else class="table-wrapper">
            <table>
              <thead><tr><th>Cliente</th><th>OTs</th><th>Facturación</th></tr></thead>
              <tbody>
                <tr v-for="c in store.financiero.top_clientes" :key="c.cliente">
                  <td>{{ c.cliente }}</td>
                  <td>{{ c.cantidad_ot }}</td>
                  <td><span class="highlight">{{ formatCurrency(c.facturacion_total) }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="section-block" ref="rentabilidadRef" v-if="store.financiero.rentabilidad_unidad?.length">
          <h3>Rentabilidad por Tipo de Unidad (Top 10)</h3>
          <p class="chart-hint">Qué tipos de unidad (auto, camioneta, moto, etc.) generaron más facturación.</p>
          <div class="table-wrapper">
            <table>
              <thead><tr><th>Unidad</th><th>Cantidad OTs</th><th>Facturación Total</th></tr></thead>
              <tbody>
                <tr v-for="u in store.financiero.rentabilidad_unidad" :key="u.unidad">
                  <td :title="$unidadCompleta(u.unidad)"><strong>{{ $modelo(u.unidad) }}</strong></td>
                  <td>{{ u.cantidad }}</td>
                  <td><span class="highlight">{{ formatCurrency(u.facturacion_total) }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { Bar, Line, Doughnut } from 'vue-chartjs'
import { Chart as ChartJS, Title, Tooltip, Legend, BarElement, CategoryScale, LinearScale, LineElement, PointElement, ArcElement } from 'chart.js'
import { useInformesStore } from '../../stores/useInformesStore'
import { useChartConfig } from '../../composables/useChartConfig'
import { useDashboardExporter } from '../../composables/useDashboardExporter'
import DeltaBadge from './DeltaBadge.vue'
import { useModulos } from '../../composables/useModulos'
import { textoClase } from '../../utils/clasesServicio.js'
import TableroOperativo from '../informes/TableroOperativo.vue'
import BotonExportar from './BotonExportar.vue'
import RankingClientes from '../informes/RankingClientes.vue'
import { hojaAutomatica, hojaDeResumen } from '../../utils/exportar.js'

ChartJS.register(Title, Tooltip, Legend, BarElement, CategoryScale, LinearScale, LineElement, PointElement, ArcElement)

const store = useInformesStore()
const { formatCurrency, formatHoras, formatNumero, pctEnIndice, pctDeSerie, opcionesBase, getOpcionesBarraMoneda, opcionesDoughnut, opcionesDoughnutMoneda } = useChartConfig()
const { exportarDashboardPDF } = useDashboardExporter()

// Lógica PDF
// Todos los datos del informe en tablas (los gráficos y KPIs de la pantalla salen de acá): una hoja por cada bloque.
const NOMBRES_HOJA = { resumen: 'Resumen', resumen_anterior: 'Resumen anterior', servicios_en_plazo: 'Servicios en plazo', facturacion_diaria: 'Facturación diaria', facturacion_por_marca: 'Por marca',
  rentabilidad_unidad: 'Rentabilidad por unidad', top_clientes: 'Top clientes', permanencia_estado: 'Permanencia por estado', aperturas_por_dia: 'Aperturas por día', cierres_por_dia: 'Cierres por día', ciclo_promedio: 'Ciclo promedio' }
const hojasDe = (obj) => Object.entries(obj || {}).flatMap(([k, v]) => {
  const nombre = NOMBRES_HOJA[k] || k.replace(/_/g, ' ')
  if (Array.isArray(v)) return v.length ? [hojaAutomatica(nombre, v)] : []
  if (v && typeof v === 'object') return [hojaDeResumen(nombre, v)]
  return []
})
const hojasDatos = computed(() => [
  ...hojasDe(store.financiero), ...hojasDe(store.taller),
  ...((store.operativo?.tiempos_mecanicos || []).length ? [hojaAutomatica('Rendimiento por mecánico', store.operativo.tiempos_mecanicos)] : [])
].filter(h => h.columnas.length))
const exportando = ref(false)
const ultimoPdf = ref(null)

const kpisRef = ref(null)
const financieroRef = ref(null)
const tendenciaRef = ref(null)
const diasSemanaRef = ref(null)
const aperturasDiaSemanaRef = ref(null)
const cierresDiaSemanaRef = ref(null)
const rendimientoOperativoRef = ref(null)
const aporteMecanicosRef = ref(null)
const tiemposRef = ref(null)
const rentabilidadMecanicosRef = ref(null)
const cuellosRef = ref(null)
const composicionRef = ref(null)
const repuestosManoObraRef = ref(null)
const garantiaRef = ref(null)
const clientesRef = ref(null)
const verRankingCompleto = ref(false)
const rentabilidadRef = ref(null)

const exportarPDF = async () => {
  exportando.value = true
  try {
    const resultado = await exportarDashboardPDF({
      titulo: 'IVEMAR · Informe de Rendimiento y Facturación',
      subtitulo: `Período: ${store.desde} al ${store.hasta}`,
      filename: `informe_ivemar_${store.desde}_a_${store.hasta}.pdf`,
      blocks: [
        kpisRef.value, financieroRef.value, tendenciaRef.value, diasSemanaRef.value,
        aperturasDiaSemanaRef.value, cierresDiaSemanaRef.value,
        rendimientoOperativoRef.value, aporteMecanicosRef.value, tiemposRef.value, rentabilidadMecanicosRef.value, 
        cuellosRef.value, composicionRef.value, repuestosManoObraRef.value,
        garantiaRef.value, clientesRef.value, rentabilidadRef.value
      ]
    })
    if (resultado) ultimoPdf.value = resultado
  } finally {
    exportando.value = false
  }
}
const descargarPDF = () => { if (ultimoPdf.value) ultimoPdf.value.descargar() }

// Calculadora Deltas
const calcularDelta = (actual, anterior) => (anterior ? ((actual - anterior) / anterior) * 100 : null)
const deltaFacturacion = computed(() => calcularDelta(store.financiero?.resumen.total_facturado, store.financiero?.resumen_anterior.total_facturado))
const deltaTicket = computed(() => calcularDelta(store.financiero?.resumen.facturacion_promedio, store.financiero?.resumen_anterior.facturacion_promedio))
const deltaOts = computed(() => calcularDelta(store.financiero?.resumen.total_ot, store.financiero?.resumen_anterior.total_ot))
const deltaOtsIveco = computed(() => calcularDelta(store.financiero?.resumen.total_iveco, store.financiero?.resumen_anterior.total_iveco))
const deltaOtsOtrasMarcas = computed(() => calcularDelta(store.financiero?.resumen.total_no_iveco, store.financiero?.resumen_anterior.total_no_iveco))
const deltaOtsGarantia = computed(() => calcularDelta(store.financiero?.resumen.total_garantia, store.financiero?.resumen_anterior.total_garantia))

// Eficiencia/Eficacia ya son porcentajes (mismo día / total), así que la
// comparación contra el período anterior se expresa en PUNTOS
// porcentuales (diferencia simple), no como % de cambio relativo — evita
// la ambigüedad de "¿subió 5% relativo o 5 puntos?" que tendría reusar
// DeltaBadge (que siempre agrega el símbolo % pensado para cambios
// relativos). null cuando alguno de los dos períodos no tiene datos.
const deltaPuntos = (actual, anterior) => (actual === null || anterior === null || actual === undefined || anterior === undefined) ? null : actual - anterior
const deltaPuntosEficiencia = computed(() => deltaPuntos(store.financiero?.resumen.eficiencia_pct, store.financiero?.resumen_anterior.eficiencia_pct))
const enPlazo = computed(() => store.financiero?.servicios_en_plazo || null)
const deltaPuntosEnPlazo = computed(() => deltaPuntos(enPlazo.value?.pct, enPlazo.value?.anterior_pct))
const textoClases = computed(() => (enPlazo.value?.clases || []).map(textoClase).join(', '))
const { marcaNombre } = useModulos()

// % que representa cada categoría de OT sobre el total del período (punto 3)
const pctSobreTotalOts = (cantidad) => {
  const total = store.financiero?.resumen.total_ot || 0
  return total > 0 ? (((cantidad || 0) / total) * 100).toFixed(1) : '0.0'
}

// Utilidades Fechas
const getSemana = (fecha) => {
  const d = new Date(fecha); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  const week1 = new Date(d.getFullYear(), 0, 4);
  return `Sem ${1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7)}`;
}
const claveAgrupacion = (fechaStr, modo) => {
  const fechaObj = new Date(fechaStr)
  if (modo === 'semanal') return getSemana(fechaStr)
  if (modo === 'mensual') return fechaStr.substring(0, 7)
  if (modo === 'quincenal') return `${fechaStr.substring(0, 7)} ${fechaObj.getDate() <= 15 ? 'Q1' : 'Q2'}`
  return fechaStr
}

// 1. FINANCIERO
const modoFacturacion = ref('apilado')
const agrupacionFinanciera = ref('diaria')
const opcionesBarraMonedaConfig = computed(() => getOpcionesBarraMoneda(modoFacturacion.value === 'apilado'))

const datosFinancierosAgrupados = computed(() => {
  if (!store.financiero?.facturacion_diaria) return []
  const grupos = {}
  store.financiero.facturacion_diaria.forEach(d => {
    const clave = claveAgrupacion(d.fecha, agrupacionFinanciera.value)
    if (!grupos[clave]) grupos[clave] = { etiqueta: clave, repuestos: 0, mano_obra: 0, cargos_directos: 0 }
    grupos[clave].repuestos += d.repuestos
    grupos[clave].mano_obra += d.mano_obra
    grupos[clave].cargos_directos += d.cargos_directos || 0
  })
  return Object.values(grupos)
})
const chartFinanciero = computed(() => ({
  labels: datosFinancierosAgrupados.value.map(d => d.etiqueta),
  datasets: [
    { label: 'Repuestos', backgroundColor: '#2e9e60', data: datosFinancierosAgrupados.value.map(d => d.repuestos) },
    { label: 'Mano de Obra', backgroundColor: '#3b7ddd', data: datosFinancierosAgrupados.value.map(d => d.mano_obra) },
    { label: 'Cargos directos', backgroundColor: '#8e5bd1', data: datosFinancierosAgrupados.value.map(d => d.cargos_directos) }
  ]
}))

// 2. TENDENCIAS
const agrupacionTendencia = ref('diaria')
const opcionesLineaCantidad = { ...opcionesBase, plugins: { ...opcionesBase.plugins, tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y} OTs (${pctEnIndice(ctx)}%)` } } } }
const datosTendenciaAgrupados = computed(() => {
  if (!store.taller) return []
  const grupos = {}
  store.taller.aperturas_por_dia?.forEach(d => {
    const clave = claveAgrupacion(d.fecha, agrupacionTendencia.value)
    if (!grupos[clave]) grupos[clave] = { etiqueta: clave, aperturas: 0, cierres: 0 }
    grupos[clave].aperturas += d.cantidad
  })
  store.taller.cierres_por_dia?.forEach(d => {
    const clave = claveAgrupacion(d.fecha, agrupacionTendencia.value)
    if (!grupos[clave]) grupos[clave] = { etiqueta: clave, aperturas: 0, cierres: 0 }
    grupos[clave].cierres += d.cantidad
  })
  return Object.values(grupos).sort((a, b) => a.etiqueta.localeCompare(b.etiqueta))
})
const chartTendencia = computed(() => ({
  labels: datosTendenciaAgrupados.value.map(d => d.etiqueta),
  datasets: [
    { label: 'Abiertas', borderColor: '#d79a1e', backgroundColor: '#d79a1e', data: datosTendenciaAgrupados.value.map(d => d.aperturas), tension: 0.3 },
    { label: 'Cerradas', borderColor: '#2e9e60', backgroundColor: '#2e9e60', data: datosTendenciaAgrupados.value.map(d => d.cierres), tension: 0.3 }
  ]
}))

// 3. DIAS DE LA SEMANA
const diasNombres = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const opcionesBarraCantidades = { ...opcionesBase, plugins: { ...opcionesBase.plugins, tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y} OTs (${pctEnIndice(ctx)}%)` } } } }

// Cuántas veces cayó cada día de la semana dentro del rango [desde, hasta]
// (inclusive) — necesario para calcular el promedio por día, no solo el
// total acumulado. Ej: si el período tiene 4 lunes, el promedio de los
// lunes es total_lunes / 4, no total_lunes / 7.
const ocurrenciasPorDiaSemana = computed(() => {
  const ocurrencias = Array(7).fill(0)
  if (!store.desde || !store.hasta) return ocurrencias
  const inicio = new Date(store.desde + 'T00:00:00')
  const fin = new Date(store.hasta + 'T00:00:00')
  for (let d = new Date(inicio); d <= fin; d.setDate(d.getDate() + 1)) {
    ocurrencias[d.getDay()]++
  }
  return ocurrencias
})

const datosDiasSemana = computed(() => {
  if (!store.taller) return []
  const dias = Array(7).fill(0).map((_, i) => ({ dia: i, etiqueta: diasNombres[i], aperturas: 0, cierres: 0 }))
  store.taller.aperturas_por_dia?.forEach(d => { const [y, m, dd] = d.fecha.split('-'); dias[new Date(y, m - 1, dd).getDay()].aperturas += d.cantidad })
  store.taller.cierres_por_dia?.forEach(d => { const [y, m, dd] = d.fecha.split('-'); dias[new Date(y, m - 1, dd).getDay()].cierres += d.cantidad })
  const ocurrencias = ocurrenciasPorDiaSemana.value
  dias.forEach((dd, i) => {
    dd.ocurrencias = ocurrencias[i]
    dd.promedioAperturas = ocurrencias[i] > 0 ? dd.aperturas / ocurrencias[i] : 0
    dd.promedioCierres = ocurrencias[i] > 0 ? dd.cierres / ocurrencias[i] : 0
  })
  const ordenados = [dias[1], dias[2], dias[3], dias[4], dias[5], dias[6], dias[0]]
  if (ordenados[6].aperturas === 0 && ordenados[6].cierres === 0 && ordenados[6].ocurrencias === 0) ordenados.pop()
  return ordenados
})
const chartDiasSemana = computed(() => ({
  labels: datosDiasSemana.value.map(d => d.etiqueta),
  datasets: [
    { label: 'Aperturas', backgroundColor: '#d79a1e', data: datosDiasSemana.value.map(d => d.aperturas) },
    { label: 'Cierres', backgroundColor: '#2e9e60', data: datosDiasSemana.value.map(d => d.cierres) }
  ]
}))

// Tortas de aperturas/cierres por día de la semana (punto 5): reusan la
// misma paleta de colores en el mismo orden de días para que sean fáciles
// de comparar entre sí a simple vista.
const coloresDias = ['#3b7ddd', '#2e9e60', '#d79a1e', '#d9534f', '#8b95a5', '#8b6fd6', '#2aa198']
const chartAperturasDiaSemana = computed(() => ({
  labels: datosDiasSemana.value.map(d => d.etiqueta),
  datasets: [{ data: datosDiasSemana.value.map(d => d.aperturas), backgroundColor: coloresDias }]
}))
const chartCierresDiaSemana = computed(() => ({
  labels: datosDiasSemana.value.map(d => d.etiqueta),
  datasets: [{ data: datosDiasSemana.value.map(d => d.cierres), backgroundColor: coloresDias }]
}))

// 4. APORTE MECANICOS
const modoAporteMecanico = ref('facturacion')
const chartAporteMecanico = computed(() => {
  const datos = store.operativo?.tiempos_mecanicos || []
  const esFact = modoAporteMecanico.value === 'facturacion'
  return {
    labels: datos.map(d => d.nombre),
    datasets: [{
      label: esFact ? 'Facturación Generada ($)' : 'OTs Trabajadas',
      backgroundColor: esFact ? '#2e9e60' : '#3b7ddd',
      data: datos.map(d => esFact ? d.facturacion_generada : d.ot_trabajadas)
    }]
  }
})
const opcionesAporteMecanico = computed(() => {
  const esFact = modoAporteMecanico.value === 'facturacion'
  return {
    ...opcionesBase,
    plugins: { ...opcionesBase.plugins, tooltip: { callbacks: { label: (ctx) => esFact ? `Mano de Obra: ${formatCurrency(ctx.parsed.y)} (${pctDeSerie(ctx)}%)` : `Órdenes: ${ctx.parsed.y} (${pctDeSerie(ctx)}%)` } } },
    scales: { x: opcionesBase.scales.x, y: { ...opcionesBase.scales.y, ticks: { ...opcionesBase.scales.y.ticks, callback: (v) => esFact ? formatCurrency(v) : v } } }
  }
})

// 5. TIEMPOS ESTIMADO VS REAL
const mecanicoSeleccionado = ref('separados')
const opcionesBarraHoras = { ...opcionesBase, plugins: { ...opcionesBase.plugins, tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y} hs (${pctEnIndice(ctx)}%)` } } } }
const datosTiempos = computed(() => {
  const mec = store.operativo?.tiempos_mecanicos || []
  if (mecanicoSeleccionado.value === 'todos') {
    return [{ etiqueta: 'Total Taller', estimado: mec.reduce((a, m) => a + m.hs_estimadas, 0), real: mec.reduce((a, m) => a + m.hs_empleadas, 0) }]
  }
  if (mecanicoSeleccionado.value === 'separados') return mec.map(m => ({ etiqueta: m.nombre, estimado: m.hs_estimadas, real: m.hs_empleadas }))
  const m = mec.find(m => m.legajo === mecanicoSeleccionado.value)
  return m ? [{ etiqueta: m.nombre, estimado: m.hs_estimadas, real: m.hs_empleadas }] : []
})
const chartTiempos = computed(() => ({
  labels: datosTiempos.value.map(d => d.etiqueta),
  datasets: [
    { label: 'Estimado (hs)', backgroundColor: '#d79a1e', data: datosTiempos.value.map(d => d.estimado) },
    { label: 'Real (hs)', backgroundColor: '#3b7ddd', data: datosTiempos.value.map(d => d.real) }
  ]
}))

// 6. RENTABILIDAD MECANICOS
const modoRentabilidad = ref('separados')
const datosRentabilidad = computed(() => {
  const mec = store.operativo?.tiempos_mecanicos || []
  if (modoRentabilidad.value === 'taller') return [{ etiqueta: 'Taller Completo', valor: mec.reduce((acc, m) => acc + (m.rentabilidad_eficiencia || 0), 0) }]
  return mec.map(m => ({ etiqueta: m.nombre, valor: m.rentabilidad_eficiencia || 0 }))
})
const chartRentabilidad = computed(() => {
  const data = datosRentabilidad.value
  return {
    labels: data.map(d => d.etiqueta),
    datasets: [{ label: 'Rentabilidad ($)', backgroundColor: data.map(d => d.valor >= 0 ? '#2e9e60' : '#d9534f'), data: data.map(d => d.valor) }]
  }
})
const opcionesBarraRentabilidad = computed(() => ({
  ...opcionesBase,
  plugins: { ...opcionesBase.plugins, legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `Rentabilidad: ${formatCurrency(ctx.parsed.y)} (${pctDeSerie(ctx)}% del total, en valor absoluto)` } } },
  scales: { x: opcionesBase.scales.x, y: { ...opcionesBase.scales.y, ticks: { ...opcionesBase.scales.y.ticks, callback: (v) => formatCurrency(v) } } }
}))

// 7. CUELLOS DE BOTELLA
const opcionesBarraHorasHorizontal = { ...opcionesBase, indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${ctx.parsed.x} hs (${pctDeSerie(ctx, ctx.parsed.x)}%)` } } } }
const chartCuellos = computed(() => {
  const datos = store.taller?.permanencia_estado || []
  return {
    labels: datos.map(e => e.estado),
    datasets: [{ label: store.filtroCuellos ? 'Horas totales' : 'Horas promedio', backgroundColor: '#d9534f', data: datos.map(e => store.filtroCuellos ? e.horas_totales : e.horas_promedio) }]
  }
})

// 8. DOUGHNUTS
const calidadData = computed(() => {
  const r = store.financiero?.resumen || {}
  return {
    labels: ['Normales', marcaNombre.value ? `Garantía ${marcaNombre.value}` : 'Garantía', marcaNombre.value ? `Otras marcas (no ${marcaNombre.value})` : 'Otras marcas'],
    datasets: [{ data: [r.total_normales || 0, r.total_garantia || 0, r.total_no_iveco || 0], backgroundColor: ['#3b7ddd', '#d79a1e', '#8b95a5'] }]
  }
})
const chartRepuestosManoObra = computed(() => ({
  labels: ['Repuestos', 'Mano de Obra', 'Cargos directos'],
  datasets: [{ data: [store.financiero?.resumen.total_repuestos || 0, store.financiero?.resumen.total_mano_obra || 0, store.financiero?.resumen.total_cargos_directos || 0], backgroundColor: ['#2e9e60', '#3b7ddd', '#8e5bd1'] }]
}))
const chartGarantia = computed(() => ({
  labels: ['Garantía (no facturado)', 'Facturable'],
  datasets: [{ data: [store.financiero?.resumen.monto_garantia || 0, store.financiero?.resumen.monto_facturable || 0], backgroundColor: ['#d79a1e', '#2e9e60'] }]
}))

onMounted(() => { store.cargarInformes() })
</script>

<style scoped>
.header-row { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }
.header-row h2 { margin: 0; }
.pdf-actions { display: flex; gap: 8px; }
.dashboard-controls { display: flex; flex-wrap: wrap; gap: 15px; align-items: center; background: var(--border-soft); padding: 15px; border-radius: var(--radius); border: 1px solid var(--border); margin: 15px 0 20px; }
.date-group { display: flex; align-items: center; gap: 8px; }
.date-input { width: auto; }
.divider { border: 0; border-top: 1px dashed var(--border); margin: 30px 0; }
.section-block {
  background: var(--surface);
  padding: 20px;
  border-radius: var(--radius);
  border: 1px solid var(--border-soft);
  box-shadow: var(--shadow-sm);
  break-inside: avoid;
  min-width: 0;             
  min-height: 0;
  overflow: hidden;         
  position: relative;
  z-index: 0;
}
.header-with-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 20px;
  border-bottom: 1px solid var(--border-soft);
  padding-bottom: 10px;
  position: relative;
  z-index: 2;
}
.header-with-actions h3 { margin: 0; color: var(--primary-text); font-size: 1.1rem; }
.select-sm { width: auto; padding: 4px 8px; font-size: 0.9rem; position: relative; z-index: 2; }
.chart-hint { font-size: 0.8rem; color: var(--muted); margin: 10px 0 12px; }

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 16px;
  align-items: stretch;
}
.stat-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  /* --border-soft es idéntico a --surface en el tema oscuro (mismo valor
     de variable), así que un borde con ese color queda invisible. Usamos
     --surface-raised (un tono más claro que el fondo) y --border (que sí
     contrasta) para que la tarjeta se distinga del fondo en ambos temas. */
  background: var(--surface-raised, var(--surface));
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px 14px;
  text-align: center;
  box-shadow: var(--shadow-sm);
  min-height: 96px;
  position: relative;
  z-index: 0;
  min-width: 0;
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
  line-height: 1.2;
}
.stat-sub {
  font-size: 0.75rem;
  color: var(--text-soft);
}
.highlight-card {
  background: var(--primary);
  border-color: var(--primary-dark);
}
.highlight-card .stat-label,
.highlight-card .stat-value {
  color: #fff;
}
.highlight-card .delta-badge { background: rgba(255,255,255,0.22); color: #fff; }

.stat-card--danger {
  border-color: var(--danger);
  background: var(--danger-light, var(--surface-raised));
}
.stat-card--danger .stat-label,
.stat-card--danger .stat-value {
  color: var(--danger);
}

.stat-card--warning {
  border-color: var(--warning);
  background: var(--warning-light, var(--surface-raised));
}
.stat-card--warning .stat-label,
.stat-card--warning .stat-value {
  color: var(--warning);
}

.stat-card--eficiencia {
  border-color: var(--primary);
  background: var(--surface-raised, var(--surface));
}
.stat-card--eficiencia .stat-label {
  color: var(--primary-text);
}

.chart-box {
  height: 280px;
  position: relative;
  z-index: 0;
  overflow: hidden;         
}
.chart-box-doughnut { height: 240px; }
.chart-box canvas { max-width: 100% !important; max-height: 100% !important; }

.table-wrapper { overflow-x: auto; }
.highlight { color: var(--primary-text); font-weight: bold; }

.charts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(380px, 1fr));
  gap: 20px;
  align-items: start;
}

@media print {
  .no-print { display: none !important; }
  .section-block { break-inside: avoid; page-break-inside: avoid; }
}
</style>
