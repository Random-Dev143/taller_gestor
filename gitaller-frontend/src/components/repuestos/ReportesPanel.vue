<template>
  <section class="card rpt">
    <div class="rpt__sub" role="tablist">
      <button v-for="s in SECCIONES" :key="s.id" role="tab" :class="{ on: seccion === s.id }" @click="seccion = s.id">{{ s.t }}</button>
    </div>

    <DevolucionesPanel v-if="seccion === 'devoluciones'" />

    <template v-else>
      <div class="rpt__barra">
        <label v-if="seccion === 'reposicion'">Consumo de los últimos
          <select v-model.number="dias" class="form-control rpt__sel" @change="cargar"><option :value="30">30 días</option><option :value="60">60 días</option><option :value="90">90 días</option><option :value="180">6 meses</option><option :value="365">1 año</option></select>
        </label>
        <label v-if="seccion === 'reposicion'">Cubrir
          <select v-model.number="cobertura" class="form-control rpt__sel" @change="cargar"><option :value="15">15 días</option><option :value="30">30 días</option><option :value="45">45 días</option><option :value="60">60 días</option><option :value="90">90 días</option></select>
        </label>
        <label v-if="seccion === 'rotacion'">Período
          <select v-model.number="dias" class="form-control rpt__sel" @change="cargar"><option :value="90">3 meses</option><option :value="180">6 meses</option><option :value="365">1 año</option><option :value="730">2 años</option></select>
        </label>
        <label v-if="seccion === 'sin-movimiento'">Sin salir hace más de
          <select v-model.number="dias" class="form-control rpt__sel" @change="cargar"><option :value="90">3 meses</option><option :value="180">6 meses</option><option :value="365">1 año</option><option :value="730">2 años</option></select>
        </label>
        <BotonExportar v-if="filas.length" :titulo="actual.t" :subtitulo="subtitulo" :columnas="columnas" :filas="filas" />
      </div>
      <p v-if="cargando" class="sub">Cargando…</p>
      <p v-else-if="error" class="rpt__error">{{ error }}</p>

      <!-- Reposición -->
      <template v-else-if="seccion === 'reposicion' && datos">
        <p class="rpt__res">{{ datos.piezas.length }} pieza(s) para reponer · estimado a costo actual <strong>{{ plata(datos.total_estimado) }}</strong> <span class="sub">(sin IVA). Sugerido = lo que falta para llegar al mayor entre el stock mínimo y {{ datos.cobertura }} días de consumo.</span></p>
        <p v-if="!datos.piezas.length" class="empty-state">No hay nada para reponer con estos criterios.</p>
        <div v-else class="table-wrapper"><table>
          <thead><tr><th>Proveedor</th><th>NP</th><th>Descripción</th><th class="num">Stock</th><th class="num">Mínimo</th><th class="num">Consumo</th><th class="num">Cubre</th><th class="num">Pedir</th><th class="num">Estimado</th><th>Motivo</th></tr></thead>
          <tbody><tr v-for="p in datos.piezas" :key="p.id">
            <td>{{ p.proveedor || '—' }}</td><td class="np"><strong>{{ p.np }}</strong></td><td>{{ p.descripcion }}</td>
            <td class="num" :class="{ rpt__mal: p.stock_actual <= 0 }">{{ p.stock_actual }}</td><td class="num">{{ p.stock_minimo || '—' }}</td>
            <td class="num">{{ p.consumo }}</td><td class="num">{{ p.dias_cobertura === null ? '—' : p.dias_cobertura + ' d' }}</td>
            <td class="num"><strong>{{ p.sugerido }}</strong></td><td class="num">{{ plata(p.costo_estimado) }}</td>
            <td><span class="status-tag" :class="p.motivo === 'Stock mínimo' ? 'status-danger' : 'status-wait'">{{ p.motivo }}</span></td>
          </tr></tbody></table></div>
      </template>

      <!-- Valorización -->
      <template v-else-if="seccion === 'valorizacion' && datos">
        <div class="rpt__chips">
          <span class="rpt__chip">Piezas con stock <strong>{{ datos.totales.piezas }}</strong></span>
          <span class="rpt__chip">Unidades <strong>{{ datos.totales.unidades }}</strong></span>
          <span class="rpt__chip">A costo <strong>{{ plata(datos.totales.valor_costo) }}</strong></span>
          <span class="rpt__chip">A precio de venta <strong>{{ plata(datos.totales.valor_venta) }}</strong></span>
        </div>
        <h3 class="rpt__h">Por categoría</h3>
        <div class="table-wrapper"><table>
          <thead><tr><th>Categoría</th><th class="num">Piezas</th><th class="num">Unidades</th><th class="num">Valor a costo</th><th class="num">Valor de venta</th><th class="num">% del total</th></tr></thead>
          <tbody><tr v-for="c in datos.categorias" :key="c.categoria"><td>{{ c.categoria }}</td><td class="num">{{ c.piezas }}</td><td class="num">{{ c.unidades }}</td><td class="num">{{ plata(c.valor_costo) }}</td><td class="num">{{ plata(c.valor_venta) }}</td><td class="num">{{ pct(c.valor_costo, datos.totales.valor_costo) }}</td></tr></tbody></table></div>
        <h3 class="rpt__h">Por pieza <span class="sub">(las de más valor primero; el detalle completo está en «Exportar»)</span></h3>
        <div class="table-wrapper"><table>
          <thead><tr><th>NP</th><th>Descripción</th><th>Categoría</th><th class="num">Unidades</th><th class="num">Costo prom.</th><th class="num">Valor a costo</th><th class="num">Valor de venta</th></tr></thead>
          <tbody><tr v-for="p in datos.piezas.slice(0, 100)" :key="p.id"><td class="np"><strong>{{ p.np }}</strong></td><td>{{ p.descripcion }}</td><td class="sub">{{ p.categoria }}</td><td class="num">{{ p.unidades }}</td><td class="num">{{ plata(p.costo_promedio) }}</td><td class="num">{{ plata(p.valor_costo) }}</td><td class="num">{{ plata(p.valor_venta) }}</td></tr></tbody></table></div>
      </template>

      <!-- Rotación -->
      <template v-else-if="seccion === 'rotacion' && datos">
        <p class="rpt__res">Consumo del período a costo: <strong>{{ plata(datos.total_consumido) }}</strong>. <span class="sub">A = las piezas que suman el 80 % del consumo, B hasta el 95 %, C el resto. «Rotaciones» = unidades consumidas ÷ stock actual.</span></p>
        <p v-if="!datos.piezas.length" class="empty-state">No hubo salidas a OT en el período.</p>
        <div v-else class="table-wrapper"><table>
          <thead><tr><th>Clase</th><th>NP</th><th>Descripción</th><th>Categoría</th><th class="num">Consumo</th><th class="num">Valor consumido</th><th class="num">Stock</th><th class="num">Rotaciones</th><th class="num">Dura</th></tr></thead>
          <tbody><tr v-for="p in datos.piezas" :key="p.id"><td><span class="rpt__abc" :class="'rpt__abc--' + p.clase">{{ p.clase }}</span></td><td class="np"><strong>{{ p.np }}</strong></td><td>{{ p.descripcion }}</td><td class="sub">{{ p.categoria }}</td>
            <td class="num">{{ p.consumo }}</td><td class="num">{{ plata(p.valor_consumido) }}</td><td class="num">{{ p.stock_actual }}</td><td class="num">{{ p.rotaciones === null ? '—' : p.rotaciones }}</td><td class="num">{{ p.dias_inventario === null ? '—' : p.dias_inventario + ' d' }}</td></tr></tbody></table></div>
      </template>

      <!-- Sin movimiento -->
      <template v-else-if="seccion === 'sin-movimiento' && datos">
        <p class="rpt__res">{{ datos.piezas.length }} pieza(s) paradas · capital inmovilizado a costo <strong>{{ plata(datos.valor_inmovilizado) }}</strong>. <span class="sub">No salieron a ninguna OT ni entraron en el período.</span></p>
        <p v-if="!datos.piezas.length" class="empty-state">No hay piezas paradas con este criterio. 🎉</p>
        <div v-else class="table-wrapper"><table>
          <thead><tr><th>NP</th><th>Descripción</th><th>Ubicación</th><th class="num">Stock</th><th class="num">Valor a costo</th><th>Última salida</th><th>Último ingreso</th></tr></thead>
          <tbody><tr v-for="p in datos.piezas" :key="p.id"><td class="np"><strong>{{ p.np }}</strong></td><td>{{ p.descripcion }}</td><td class="sub">{{ p.ubicacion_fisica || '—' }}</td><td class="num">{{ p.stock_actual }}</td><td class="num">{{ plata(p.valor_costo) }}</td>
            <td>{{ p.dias_sin_salida === null ? 'Nunca' : 'hace ' + p.dias_sin_salida + ' d' }}</td><td>{{ p.dias_desde_ingreso === null ? '—' : 'hace ' + p.dias_desde_ingreso + ' d' }}</td></tr></tbody></table></div>
      </template>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { errMsg } from '../../composables/useToast'
import BotonExportar from '../common/BotonExportar.vue'
import DevolucionesPanel from './DevolucionesPanel.vue'

const { fetchJSON } = useApi()
const SECCIONES = [
  { id: 'reposicion', t: 'Reposición', ruta: 'reposicion' },
  { id: 'valorizacion', t: 'Valorización', ruta: 'valorizacion' },
  { id: 'rotacion', t: 'Rotación', ruta: 'rotacion' },
  { id: 'sin-movimiento', t: 'Sin movimiento', ruta: 'sin-movimiento' },
  { id: 'devoluciones', t: 'Devoluciones a proveedor' }
]
const seccion = ref('reposicion'); const dias = ref(90); const cobertura = ref(30)
const datos = ref(null); const cargando = ref(false); const error = ref('')
const actual = computed(() => SECCIONES.find((s) => s.id === seccion.value))
const plata = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(n || 0)
const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1).replace('.', ',')} %` : '—')

const POR_DEFECTO = { reposicion: 90, valorizacion: 0, rotacion: 365, 'sin-movimiento': 180 }
let ultimo = 0
const cargar = async () => {
  if (seccion.value === 'devoluciones') return
  const mio = ++ultimo; cargando.value = true; error.value = ''
  try {
    const q = seccion.value === 'reposicion' ? `?dias=${dias.value}&cobertura=${cobertura.value}` : seccion.value === 'valorizacion' ? '' : `?dias=${dias.value}`
    const r = await fetchJSON(`/repuestos/reportes/${actual.value.ruta}${q}`)
    if (mio === ultimo) datos.value = r
  } catch (e) { if (mio === ultimo) { error.value = errMsg(e); datos.value = null } } finally { if (mio === ultimo) cargando.value = false }
}
watch(seccion, (s) => { dias.value = POR_DEFECTO[s] || 90; datos.value = null; cargar() })
onMounted(cargar)

const filas = computed(() => (datos.value?.piezas || []))
const subtitulo = computed(() => ({
  reposicion: `Consumo de ${dias.value} días, cubrir ${cobertura.value} días`, valorizacion: 'Stock actual valorizado por lotes (FIFO)',
  rotacion: `Período de ${dias.value} días`, 'sin-movimiento': `Sin salir hace más de ${dias.value} días`
}[seccion.value] || ''))
const COLS = {
  reposicion: [{ t: 'Proveedor', v: 'proveedor' }, { t: 'NP', v: 'np' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Stock', v: 'stock_actual', tipo: 'numero' }, { t: 'Mínimo', v: 'stock_minimo', tipo: 'numero' }, { t: 'Consumo', v: 'consumo', tipo: 'numero' }, { t: 'Pedir', v: 'sugerido', tipo: 'numero' }, { t: 'Costo unit.', v: 'costo_unitario', tipo: 'moneda' }, { t: 'Estimado', v: 'costo_estimado', tipo: 'moneda' }, { t: 'Motivo', v: 'motivo' }],
  valorizacion: [{ t: 'NP', v: 'np' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Categoría', v: 'categoria' }, { t: 'Unidades', v: 'unidades', tipo: 'numero' }, { t: 'Costo promedio', v: 'costo_promedio', tipo: 'moneda' }, { t: 'Valor a costo', v: 'valor_costo', tipo: 'moneda' }, { t: 'Valor de venta', v: 'valor_venta', tipo: 'moneda' }],
  rotacion: [{ t: 'Clase', v: 'clase' }, { t: 'NP', v: 'np' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Categoría', v: 'categoria' }, { t: 'Consumo', v: 'consumo', tipo: 'numero' }, { t: 'Valor consumido', v: 'valor_consumido', tipo: 'moneda' }, { t: 'Stock', v: 'stock_actual', tipo: 'numero' }, { t: 'Rotaciones', v: 'rotaciones', tipo: 'numero' }, { t: 'Días de inventario', v: 'dias_inventario', tipo: 'numero' }],
  'sin-movimiento': [{ t: 'NP', v: 'np' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Ubicación', v: 'ubicacion_fisica' }, { t: 'Stock', v: 'stock_actual', tipo: 'numero' }, { t: 'Valor a costo', v: 'valor_costo', tipo: 'moneda' }, { t: 'Días sin salida', v: 'dias_sin_salida', tipo: 'numero' }, { t: 'Días desde el ingreso', v: 'dias_desde_ingreso', tipo: 'numero' }]
}
const columnas = computed(() => COLS[seccion.value] || [])
</script>

<style scoped>
.rpt__sub { display: inline-flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--chip-bg); margin-bottom: 14px; flex-wrap: wrap; }
.rpt__sub button { border: 0; background: transparent; color: var(--text-soft); padding: 6px 12px; border-radius: 8px; font-weight: 600; cursor: pointer; }
.rpt__sub button.on { background: var(--surface); color: var(--text); box-shadow: 0 1px 3px rgba(0,0,0,.12); }
.rpt__barra { display: flex; gap: 14px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 12px; font-size: .88rem; }
.rpt__barra label { display: grid; gap: 3px; }
.rpt__sel { min-width: 130px; }
.rpt__res { margin: 0 0 10px; }
.rpt__h { margin: 16px 0 6px; font-size: 1rem; }
.rpt__chips { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.rpt__chip { padding: 6px 12px; border-radius: 8px; background: var(--chip-bg); }
.rpt__error { color: var(--danger-solid); }
.rpt__mal { color: var(--danger-solid); font-weight: 650; }
.rpt__abc { display: inline-block; min-width: 24px; text-align: center; border-radius: 6px; font-weight: 700; padding: 1px 6px; }
.rpt__abc--A { background: rgba(34,197,94,.2); color: #16a34a; }
.rpt__abc--B { background: rgba(245,158,11,.2); color: #b45309; }
.rpt__abc--C { background: var(--chip-bg); color: var(--muted); }
.sub { font-size: .82rem; color: var(--muted); }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
