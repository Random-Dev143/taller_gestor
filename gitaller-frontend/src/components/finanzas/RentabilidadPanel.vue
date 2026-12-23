<template>
  <section class="card rp">
    <div class="rp__barra">
      <h3>Rentabilidad</h3>
      <label>Agrupar por
        <select v-model="agrupar" class="form-control" @change="cargar">
          <option value="ot">Orden de trabajo</option><option value="cliente">Cliente</option><option value="tipo">Tipo de servicio</option><option value="mes">Mes</option>
        </select></label>
      <label>Desde<input v-model="desde" type="date" class="form-control" @change="cargar" /></label>
      <label>Hasta<input v-model="hasta" type="date" class="form-control" @change="cargar" /></label>
    </div>
    <p v-if="error" class="rp__error">{{ error }}</p>
    <template v-if="r">
      <p v-if="r.aviso_costo_hora" class="rp__aviso">{{ r.aviso_costo_hora }}</p>
      <div class="rp__kpis">
        <KpiCard label="Ingresos de OT" :value="plata(r.totales.ingreso)" />
        <KpiCard label="Costo de repuestos" :value="plata(r.totales.costo_repuestos)" />
        <KpiCard label="Costo de mano de obra" :value="plata(r.totales.costo_mano_obra)" />
        <KpiCard label="Margen" :value="`${plata(r.totales.margen)}${r.totales.margen_pct !== null ? ' · ' + r.totales.margen_pct + ' %' : ''}`" />
        <KpiCard label="Mostrador (margen)" :value="`${plata(r.mostrador.margen)} · ${r.mostrador.ventas} venta(s)`" />
      </div>
      <p v-if="!r.grupos.length" class="empty-state">No hay órdenes en el período.</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>{{ ETIQ[agrupar] }}</th><th class="num">OT</th><th class="num">Horas</th><th class="num">Ingreso</th><th class="num">Costo rep.</th><th class="num">Costo M.O.</th><th class="num">Margen</th><th class="num">%</th></tr></thead>
        <tbody><tr v-for="g in r.grupos" :key="g.clave">
          <td>{{ g.etiqueta }}</td><td class="num">{{ g.ots }}</td><td class="num">{{ g.horas }}</td><td class="num">{{ plata(g.ingreso) }}</td>
          <td class="num">{{ plata(g.costo_repuestos) }}</td><td class="num">{{ plata(g.costo_mano_obra) }}</td>
          <td class="num" :class="{ rp__neg: g.margen < 0 }">{{ plata(g.margen) }}</td><td class="num">{{ g.margen_pct === null ? '—' : g.margen_pct + ' %' }}</td></tr></tbody></table></div>
      <p class="sub">Ingreso = repuestos + mano de obra − descuentos (incluye lo reclamado por garantía). Costo de repuestos = costo real del stock entregado y las compras directas. Costo de mano de obra = horas trabajadas × costo de la hora (Configuración).</p>
    </template>
  </section>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { errMsg } from '../../composables/useToast'
import { plata } from '../../utils/finanzasFmt'
import KpiCard from '../common/KpiCard.vue'

const { fetchJSON } = useApi()
const ETIQ = { ot: 'Orden de trabajo', cliente: 'Cliente', tipo: 'Tipo de servicio', mes: 'Mes' }
const agrupar = ref('ot'); const desde = ref(''); const hasta = ref(''); const r = ref(null); const error = ref('')
const cargar = async () => {
  const p = new URLSearchParams({ agrupar: agrupar.value }); if (desde.value) p.set('desde', desde.value); if (hasta.value) p.set('hasta', hasta.value)
  try { r.value = await fetchJSON(`/finanzas/rentabilidad?${p}`); error.value = '' } catch (e) { error.value = errMsg(e) }
}
onMounted(cargar)
</script>

<style scoped>
.rp__barra { display: flex; gap: 12px; align-items: end; flex-wrap: wrap; margin-bottom: 10px; } .rp__barra h3 { margin: 0 auto 0 0; }
.rp__barra label { display: grid; gap: 3px; font-size: .85rem; }
.rp__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-bottom: 14px; }
.rp__aviso { color: var(--status-warn-text); font-size: .88rem; } .rp__error, .rp__neg { color: var(--danger-solid); }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .sub { color: var(--muted); font-size: .85rem; }
</style>
