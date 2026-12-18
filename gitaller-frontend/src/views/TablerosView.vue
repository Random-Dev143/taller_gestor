<template>
  <div class="tb">
    <header class="tb__cab">
      <div>
        <h1>Tableros</h1>
        <p class="sub">Los números del negocio en una pantalla: facturación, productividad, satisfacción y repuestos.</p>
      </div>
      <div class="tb__der">
        <BotonExportar v-if="d" :titulo="tab === 'gerencia' ? 'Tablero de gerencia' : 'Tablero de repuestos'" :subtitulo="`Mes ${mes}`" :hojas="hojasExport" />
        <label class="tb__mes">Mes
          <input type="month" v-model="mes" :max="mesActual" @change="cargar" />
        </label>
      </div>
    </header>

    <nav class="tb__tabs" role="tablist">
      <button v-for="t in tabsVisibles" :key="t.clave" role="tab" :aria-selected="tab === t.clave" :class="{ on: tab === t.clave }" @click="ir(t.clave)">{{ t.texto }}</button>
    </nav>

    <div v-if="cargando && !d" class="loading-state"><div class="spinner"></div>Armando el tablero...</div>
    <p v-else-if="error" class="empty-state">{{ error }}</p>

    <!-- ═══ Gerencia general ═══ -->
    <template v-else-if="d && tab === 'gerencia'">
      <section class="bloque">
        <h3 class="bloque__titulo">Facturación</h3>
        <div class="kpis">
          <KpiCard label="Facturado del mes" icon="trend" :value="moneda(d.facturacion.actual)" :delta="d.facturacion.var_mes_pct"
            :sub="`Mes anterior: ${moneda(d.facturacion.mes_anterior)}`" tone="primary" />
          <KpiCard label="Contra el mismo mes del año pasado" icon="calendar" :value="moneda(d.facturacion.mismo_mes_anio_anterior)" :delta="d.facturacion.var_anio_pct" sub="Variación del facturado actual" />
          <KpiCard label="Mano de obra" :value="moneda(d.mix.mano_obra)" :sub="`Repuestos ${moneda(d.mix.repuestos)}`" />
          <KpiCard label="Garantía" :value="moneda(d.garantia.monto)" :sub="d.garantia.sin_facturar ? `${d.garantia.sin_facturar} OT sin facturar a fábrica` : `${d.garantia.ots} OT`" :tone="d.garantia.sin_facturar ? 'warn' : 'neutral'" />
          <KpiCard label="Descuentos" :value="moneda(d.mix.descuentos)" sub="Autorizados en el mes" />
        </div>
      </section>

      <section class="bloque">
        <h3 class="bloque__titulo">Taller</h3>
        <div class="kpis">
          <KpiCard label="OT cerradas" icon="check" :value="d.ordenes.cerradas" :sub="`Mes anterior: ${d.ordenes.cerradas_mes_anterior}`" />
          <KpiCard label="Ticket promedio" :value="moneda(d.ordenes.ticket_promedio)" :sub="d.ordenes.sin_montos ? `${d.ordenes.sin_montos} OT sin importes cargados` : 'Por orden de trabajo'" :tone="d.ordenes.sin_montos ? 'warn' : 'neutral'" />
          <KpiCard label="Ocupación del taller" icon="wrench" :value="porcentaje(d.ocupacion.pct, 0)" :sub="`${d.ocupacion.horas_comprometidas} h de ${d.ocupacion.horas_disponibles} h disponibles`" :progreso="d.ocupacion.pct" />
          <KpiCard :label="d.servicios_en_plazo.nombre" icon="clock" :value="porcentaje(d.servicios_en_plazo.pct, 0)" :sub="`${d.servicios_en_plazo.a_tiempo} de ${d.servicios_en_plazo.total} en ${d.servicios_en_plazo.horas} h · meta ${d.servicios_en_plazo.meta_pct}%`"
            :tone="d.servicios_en_plazo.cumple == null ? 'neutral' : d.servicios_en_plazo.cumple ? 'ok' : 'warn'" />
          <KpiCard label="En taller ahora" :value="d.taller.en_taller" :sub="`${d.taller.estancadas} estancadas · ${d.taller.listas_para_controlar} listas para controlar`" :tone="d.taller.estancadas ? 'warn' : 'neutral'" to="/ordenes" />
        </div>
      </section>

      <section class="bloque">
        <h3 class="bloque__titulo">Clientes y calidad</h3>
        <div class="kpis">
          <KpiCard label="NPS (concesionario)" icon="target" :value="d.nps.nps == null ? '—' : d.nps.nps" :sub="`Objetivo ${d.nps.objetivo} · ${d.nps.respuestas} respuestas${d.nps.cobertura_pct != null ? ' · cobertura ' + d.nps.cobertura_pct + '%' : ''}`"
            :tone="d.nps.nps == null ? 'neutral' : d.nps.nps >= d.nps.objetivo ? 'ok' : 'warn'" :to="{ path: '/posventa', query: { tab: 'nps' } }" />
          <template v-if="d.nps.por_pregunta && d.nps.por_pregunta.respuestas">
            <KpiCard v-for="q in PREGUNTAS_NPS" :key="q.clave" :label="`Satisfacción · ${q.rotulo}`" icon="target" :value="d.nps.por_pregunta[q.clave].nps == null ? '—' : d.nps.por_pregunta[q.clave].nps" :sub="`NPS · nota media ${d.nps.por_pregunta[q.clave].promedio == null ? '—' : d.nps.por_pregunta[q.clave].promedio}`" :to="{ path: '/posventa', query: { tab: 'nps' } }" />
            <KpiCard label="Satisfacción · promedio" icon="target" :value="d.nps.por_pregunta.promedio_general == null ? '—' : d.nps.por_pregunta.promedio_general" :sub="`Promedio de las tres notas · ${d.nps.por_pregunta.respuestas} respuestas`" :to="{ path: '/posventa', query: { tab: 'nps' } }" />
          </template>
          <KpiCard label="Retrabajos" icon="alert" :value="d.retrabajos.total" :sub="d.retrabajos.pct == null ? 'Sin OT en el mes' : `${d.retrabajos.pct}% de las OT`" :tone="d.retrabajos.total ? 'warn' : 'ok'" :to="{ path: '/posventa', query: { tab: 'retrabajos' } }" />
          <KpiCard label="Clientes que dejaron de venir" icon="user" :value="d.clientes_perdidos.total" :sub="`Facturaron ${moneda(d.clientes_perdidos.facturado_historico)} · más de ${d.clientes_perdidos.meses} meses`" :tone="d.clientes_perdidos.total ? 'warn' : 'ok'" :to="{ path: '/posventa', query: { tab: 'inactivos' } }" />
          <KpiCard label="Reclamos abiertos" icon="phone" :value="d.posventa.reclamos_abiertos" :sub="d.posventa.acciones_vencidas ? `${d.posventa.acciones_vencidas} acción(es) vencida(s)` : 'Sin acciones vencidas'" :tone="d.posventa.reclamos_abiertos ? 'warn' : 'ok'" :to="{ path: '/posventa', query: { tab: 'reclamos' } }" />
          <KpiCard label="Llamadas de posventa" icon="phone" :value="d.posventa.llamadas_atrasadas + d.posventa.llamadas_hoy" :sub="`${d.posventa.llamadas_atrasadas} atrasadas · ${d.posventa.llamadas_hoy} para hoy`" :tone="d.posventa.llamadas_atrasadas ? 'danger' : 'neutral'" to="/posventa" />
        </div>
      </section>

      <section class="bloque">
        <h3 class="bloque__titulo">Turnos y presupuestos</h3>
        <div class="kpis">
          <KpiCard label="Turnos del mes" icon="calendar" :value="d.turnos.total" :sub="`No asistió: ${d.turnos.no_asistio}${d.turnos.no_asistio_pct != null ? ' (' + d.turnos.no_asistio_pct + '%)' : ''}`" :tone="d.turnos.no_asistio_pct > 15 ? 'warn' : 'neutral'" to="/turnos" />
          <KpiCard label="Turnos que llegaron a OT" :value="porcentaje(d.turnos.conversion_pct, 0)" sub="Conversión de turno a orden" />
          <KpiCard label="Presupuestos subidos" icon="file" :value="d.presupuestos.subidos" :sub="`${moneda(d.presupuestos.monto)} · aprobados ${d.presupuestos.aprobados} (${moneda(d.presupuestos.monto_aprobado)})`" />
          <KpiCard label="Conversión de presupuestos" :value="porcentaje(d.presupuestos.conversion_pct, 0)" :sub="`${d.presupuestos.pendientes} pendientes · ${moneda(d.presupuestos.monto_pendiente)} esperando`" :tone="d.presupuestos.pendientes ? 'warn' : 'neutral'" />
        </div>
      </section>
    </template>

    <!-- ═══ Repuestos ═══ -->
    <template v-else-if="d && tab === 'repuestos'">
      <section class="bloque">
        <h3 class="bloque__titulo">Repuestos</h3>
        <div class="kpis">
          <KpiCard label="Repuestos facturados" icon="box" :value="moneda(d.facturado.actual)" :delta="d.facturado.var_mes_pct" :sub="d.facturado.porcentaje_del_total != null ? `${d.facturado.porcentaje_del_total}% de la facturación` : `Mes anterior: ${moneda(d.facturado.mes_anterior)}`" tone="primary" />
          <KpiCard label="Pedidos sin confirmar" icon="clock" :value="d.pedidos.sin_confirmar" :sub="d.pedidos.horas_mas_vieja != null ? `El más viejo espera hace ${d.pedidos.horas_mas_vieja} h` : 'No hay pedidos esperando'" :tone="d.pedidos.sin_confirmar ? 'warn' : 'ok'" to="/repuestos" />
          <KpiCard label="Demora de entrega" :value="d.pedidos.horas_entrega_promedio == null ? '—' : d.pedidos.horas_entrega_promedio + ' h'" :sub="`Pedido a entrega, promedio del mes · ${d.pedidos.rechazados} rechazado(s)`" />
          <KpiCard label="Stock bajo" icon="alert" :value="d.stock_bajo" sub="Artículos por debajo del mínimo" :tone="d.stock_bajo ? 'warn' : 'ok'" to="/repuestos" />
          <KpiCard label="Clientes que dejaron de comprar" icon="user" :value="d.clientes_perdidos.total" :sub="`Facturaron ${moneda(d.clientes_perdidos.facturado_historico)}`" :tone="d.clientes_perdidos.total ? 'warn' : 'ok'" :to="{ path: '/posventa', query: { tab: 'inactivos' } }" />
        </div>
      </section>

      <div class="dos">
        <section class="card">
          <h3>Piezas más usadas del mes</h3>
          <p v-if="!d.piezas_mas_usadas.length" class="sub">No hay repuestos entregados en el mes.</p>
          <div v-else class="table-wrapper"><table>
            <thead><tr><th>Repuesto</th><th class="der">Cant.</th><th class="der">OT</th><th class="der">Venta</th></tr></thead>
            <tbody><tr v-for="p in d.piezas_mas_usadas" :key="p.np + p.descripcion">
              <td><strong>{{ p.descripcion }}</strong><br v-if="p.np" /><small class="sub">{{ p.np }}</small></td>
              <td class="der">{{ numero(p.cantidad, 0) }}</td><td class="der">{{ p.ots }}</td><td class="der">{{ moneda(p.venta) }}</td>
            </tr></tbody>
          </table></div>
        </section>

        <section class="card">
          <h3>Facturado en repuestos, últimos 6 meses</h3>
          <p v-if="!d.serie.length" class="sub">Todavía no hay OT finalizadas en el período.</p>
          <ul v-else class="barras">
            <li v-for="m in d.serie" :key="m.mes">
              <span class="barras__mes">{{ nombreMes(m.mes) }}</span>
              <span class="barras__fondo"><span class="barras__barra" :style="{ width: ancho(m.repuestos) + '%' }"></span></span>
              <strong>{{ moneda(m.repuestos) }}</strong>
            </li>
          </ul>
        </section>
      </div>

      <section class="card">
        <h3>OT esperando repuestos</h3>
        <p v-if="!d.ot_esperando_repuestos.length" class="sub">No hay órdenes esperando repuestos. 🎉</p>
        <div v-else class="table-wrapper"><table>
          <thead><tr><th>OT</th><th>Cliente / unidad</th><th>Esperando hace</th><th>Llega</th><th>Nota</th></tr></thead>
          <tbody><tr v-for="e in d.ot_esperando_repuestos" :key="e.ot">
            <td><router-link :to="{ path: '/ordenes', query: { q: e.ot } }"><strong>{{ e.ot }}</strong></router-link></td>
            <td>{{ e.cliente }} <span class="patente">{{ e.patente }}</span></td>
            <td>{{ e.dias_esperando }} días</td>
            <td><template v-if="e.fecha_estimada">{{ fechaCorta(e.fecha_estimada) }}<small v-if="e.dias_demora" class="tb__mal"> · {{ e.dias_demora }} días de demora</small></template><template v-else>Sin fecha</template></td>
            <td class="sub">{{ e.nota || '—' }}</td>
          </tr></tbody>
        </table></div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApi } from '../composables/useApi'
import { errMsg } from '../composables/useToast'
import { useAuthStore } from '../stores/useAuthStore'
import { moneda, numero, porcentaje } from '../utils/formato'
import { fechaCorta } from '../utils/esperas.js'
import KpiCard from '../components/common/KpiCard.vue'
import BotonExportar from '../components/common/BotonExportar.vue'
import { PREGUNTAS_NPS } from '../utils/crm.js'

const route = useRoute()
const router = useRouter()
const { fetchJSON } = useApi()
const authStore = useAuthStore()
const puede = (p) => (authStore.usuario?.permisos || []).includes(p)

const TABS = [
  { clave: 'gerencia', texto: 'Gerencia general', permisos: ['informe_financiero'] },
  { clave: 'repuestos', texto: 'Repuestos', permisos: ['informe_financiero', 'repuesto_ver', 'repuesto_gestionar'] }
]
const tabsVisibles = computed(() => TABS.filter(t => t.permisos.some(puede)))
const valida = (t) => (tabsVisibles.value.some(x => x.clave === t) ? t : (tabsVisibles.value[0] || {}).clave || 'gerencia')

const mesActual = new Date().toISOString().slice(0, 7)
const mes = ref(/^\d{4}-\d{2}$/.test(route.query.mes || '') ? route.query.mes : mesActual)
const tab = ref(valida(route.query.tab))
const d = ref(null), cargando = ref(false), error = ref('')

const ir = (t) => router.replace({ query: { ...route.query, tab: t } })
watch(() => route.query.tab, (t) => { tab.value = valida(t); cargar() })

const cargar = async () => {
  cargando.value = true; error.value = ''; d.value = null
  try { d.value = await fetchJSON(`/crm/tablero/${tab.value}?mes=${mes.value || mesActual}`) }
  catch (err) { error.value = errMsg(err) } finally { cargando.value = false }
}
const nombreMes = (m) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('es-AR', { month: 'short', year: '2-digit' })
const ancho = (v) => { const max = Math.max(...(d.value?.serie || []).map(s => s.repuestos || 0), 1); return Math.round(100 * (v || 0) / max) }

// Para exportar: cada indicador del tablero como fila (Indicador / Valor / Detalle) y las tablas del repuesto aparte.
const IND = [{ t: 'Indicador', v: 0 }, { t: 'Valor', v: 1 }, { t: 'Detalle', v: 2 }]
const hojasExport = computed(() => {
  const x = d.value; if (!x) return []
  if (tab.value === 'gerencia') {
    return [{ nombre: 'Gerencia', columnas: IND, filas: [
      ['Facturado del mes', moneda(x.facturacion.actual), `Mes anterior ${moneda(x.facturacion.mes_anterior)} · año anterior ${moneda(x.facturacion.mismo_mes_anio_anterior)}`],
      ['Variación contra mes anterior (%)', x.facturacion.var_mes_pct, ''], ['Variación contra año anterior (%)', x.facturacion.var_anio_pct, ''],
      ['Mano de obra', moneda(x.mix.mano_obra), ''], ['Repuestos', moneda(x.mix.repuestos), ''], ['Garantía', moneda(x.garantia.monto), `${x.garantia.ots} OT · ${x.garantia.sin_facturar} sin facturar`],
      ['Descuentos', moneda(x.mix.descuentos), ''], ['OT cerradas', x.ordenes.cerradas, `Mes anterior ${x.ordenes.cerradas_mes_anterior}`], ['Ticket promedio', moneda(x.ordenes.ticket_promedio), `${x.ordenes.sin_montos} OT sin importes`],
      ['Ocupación del taller (%)', x.ocupacion.pct, `${x.ocupacion.horas_comprometidas} h de ${x.ocupacion.horas_disponibles} h`],
      [x.servicios_en_plazo.nombre + ' (%)', x.servicios_en_plazo.pct, `${x.servicios_en_plazo.a_tiempo} de ${x.servicios_en_plazo.total} · meta ${x.servicios_en_plazo.meta_pct}%`],
      ['NPS (concesionario)', x.nps.nps, `Objetivo ${x.nps.objetivo} · ${x.nps.respuestas} respuestas`],
      ...(x.nps.por_pregunta && x.nps.por_pregunta.respuestas ? [...PREGUNTAS_NPS.map((q) => [`NPS ${q.rotulo.toLowerCase()}`, x.nps.por_pregunta[q.clave].nps, `Nota media ${x.nps.por_pregunta[q.clave].promedio ?? '—'}`]), ['Promedio de las tres notas', x.nps.por_pregunta.promedio_general, `${x.nps.por_pregunta.respuestas} respuestas`]] : []), ['Retrabajos', x.retrabajos.total, x.retrabajos.pct == null ? '' : `${x.retrabajos.pct}% de las OT`],
      ['Clientes que dejaron de venir', x.clientes_perdidos.total, `Facturaron ${moneda(x.clientes_perdidos.facturado_historico)}`], ['Reclamos abiertos', x.posventa.reclamos_abiertos, `${x.posventa.acciones_vencidas} acciones vencidas`],
      ['Llamadas atrasadas', x.posventa.llamadas_atrasadas, ''], ['Llamadas para hoy', x.posventa.llamadas_hoy, ''],
      ['Turnos del mes', x.turnos.total, `No asistió ${x.turnos.no_asistio}`], ['Conversión turno a OT (%)', x.turnos.conversion_pct, ''],
      ['Presupuestos subidos', x.presupuestos.subidos, moneda(x.presupuestos.monto)], ['Presupuestos aprobados', x.presupuestos.aprobados, moneda(x.presupuestos.monto_aprobado)],
      ['Conversión de presupuestos (%)', x.presupuestos.conversion_pct, `${x.presupuestos.pendientes} pendientes`]] }]
  }
  return [
    { nombre: 'Resumen', columnas: IND, filas: [
      ['Repuestos facturados', moneda(x.facturado.actual), `Mes anterior ${moneda(x.facturado.mes_anterior)}`], ['Pedidos sin confirmar', x.pedidos.sin_confirmar, ''],
      ['Demora de entrega (h)', x.pedidos.horas_entrega_promedio, ''], ['Stock bajo', x.stock_bajo, ''], ['Clientes que dejaron de comprar', x.clientes_perdidos.total, moneda(x.clientes_perdidos.facturado_historico)]] },
    { nombre: 'Piezas más usadas', columnas: [{ t: 'Repuesto', v: 'descripcion' }, { t: 'NP', v: 'np' }, { t: 'Cantidad', v: 'cantidad', tipo: 'numero' }, { t: 'OT', v: 'ots', tipo: 'entero' }, { t: 'Venta', v: 'venta', tipo: 'moneda' }], filas: x.piezas_mas_usadas },
    { nombre: 'Últimos 6 meses', columnas: [{ t: 'Mes', v: 'mes' }, { t: 'Repuestos', v: 'repuestos', tipo: 'moneda' }, { t: 'OT', v: 'ots', tipo: 'entero' }], filas: x.serie },
    { nombre: 'OT esperando repuestos', columnas: [{ t: 'OT', v: 'ot' }, { t: 'Cliente', v: 'cliente' }, { t: 'Patente', v: 'patente' }, { t: 'Días esperando', v: 'dias_esperando', tipo: 'entero' }, { t: 'Llega', v: 'fecha_estimada', tipo: 'fecha' }, { t: 'Días de demora', v: 'dias_demora', tipo: 'entero' }, { t: 'Nota', v: 'nota' }], filas: x.ot_esperando_repuestos }
  ]
})
onMounted(cargar)
</script>

<style scoped>
.tb { display: grid; gap: 14px; max-width: 1400px; margin: 0 auto; }
.tb__cab { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: flex-end; }
.tb__cab h1 { margin: 0; }
.tb__cab .sub { margin: 4px 0 0; color: var(--muted); font-size: .85rem; max-width: 640px; }
.tb__der { display: flex; gap: 12px; align-items: flex-end; }
.tb__mes { display: grid; gap: 4px; font-size: .8rem; color: var(--muted); }
.tb__mes input { width: auto; min-height: 36px; }
.tb__tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border-soft); overflow-x: auto; }
.tb__tabs button { border: 0; background: transparent; padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; white-space: nowrap; color: var(--muted); }
.tb__tabs button.on { color: var(--text); border-bottom-color: var(--primary, #2563eb); font-weight: 600; }
.bloque { display: grid; gap: 8px; }
.bloque__titulo { margin: 0; font-size: .8rem; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
.dos { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; align-items: start; }
.card h3 { margin: 0 0 8px; font-size: .95rem; }
.der { text-align: right; }
.barras { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.barras li { display: grid; grid-template-columns: 56px 1fr 110px; gap: 8px; align-items: center; font-size: .85rem; }
.barras li strong { text-align: right; }
.barras__fondo { background: var(--border-soft); height: 12px; }
.barras__barra { display: block; height: 100%; background: var(--primary, #2563eb); }
.tb__mal { color: var(--danger, #b91c1c); }
@media (max-width: 800px) { .dos { grid-template-columns: 1fr; } }
</style>
