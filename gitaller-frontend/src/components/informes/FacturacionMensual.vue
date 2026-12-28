<template>
  <div class="fm">
    <div class="header-row">
      <div class="fm__mes">
        <button class="btn btn-secondary btn-sm" aria-label="Mes anterior" @click="mover(-1)">‹</button>
        <input v-model="mes" type="month" class="form-control" aria-label="Mes" @change="cargar()" />
        <button class="btn btn-secondary btn-sm" aria-label="Mes siguiente" @click="mover(1)">›</button>
        <button class="btn btn-secondary btn-sm" :disabled="cargando" @click="cargar()">Actualizar</button>
      </div>
      <BotonExportar v-if="d" :titulo="`Facturado y trabajo del mes · ${nombreMes(d.mes)}`" subtitulo="Importes sin IVA" :hojas="hojasExport" />
    </div>
    <p class="text-muted fm__nota">Dos miradas, sin IVA. <strong>Facturado</strong>: lo que se emitió en el mes, según la fecha de la factura. <strong>Trabajo del mes</strong>: lo que se terminó en el mes, según la fecha de cierre de la OT, aunque se facture más adelante.</p>

    <div v-if="cargando && !d" class="loading-state"><div class="spinner"></div>Calculando...</div>
    <template v-else-if="d">
      <div class="dos">
        <section class="card">
          <h3>Facturado en {{ nombreMes(d.mes) }}</h3>
          <p class="nota text-muted">Por fecha de factura.</p>
          <p class="fm__grande">{{ moneda(d.facturado_en_el_mes.cliente.monto) }}</p>
          <p class="sub">{{ d.facturado_en_el_mes.cliente.facturas }} facturas al cliente</p>
          <ul class="fm__lista">
            <li><span>De trabajos terminados este mes</span><strong>{{ moneda(d.facturado_en_el_mes.cliente.de_trabajo_del_mes) }}</strong></li>
            <li><span>De trabajos de meses anteriores</span><strong>{{ moneda(d.facturado_en_el_mes.cliente.de_meses_anteriores) }}</strong></li>
            <li v-if="d.facturado_en_el_mes.marca.facturas"><span>Facturas a la marca ({{ d.facturado_en_el_mes.marca.facturas }})</span><strong>{{ moneda(d.facturado_en_el_mes.marca.monto) }}</strong></li>
          </ul>
        </section>
        <section class="card">
          <h3>Trabajo de {{ nombreMes(d.mes) }}</h3>
          <p class="nota text-muted">Por fecha de cierre de la OT.</p>
          <p class="fm__grande">{{ moneda(trabajo.monto) }}</p>
          <p class="sub">{{ d.trabajo_del_mes.cliente.ots }} OT terminadas con importe al cliente<span v-if="trabajo.pct !== null"> · {{ trabajo.pct }}% ya facturado</span></p>
          <ul class="fm__lista">
            <li><span>Facturado en el mismo mes</span><strong>{{ moneda(d.trabajo_del_mes.cliente.facturado_en_el_mes) }}</strong></li>
            <li><span>Facturado en un mes posterior</span><strong>{{ moneda(d.trabajo_del_mes.cliente.facturado_despues) }}</strong></li>
            <li class="fm__falta"><span>Todavía sin facturar</span><strong>{{ moneda(d.trabajo_del_mes.cliente.sin_facturar) }}</strong></li>
            <li v-if="d.trabajo_del_mes.cliente.arrastre"><span>De arrastre (facturado por fuera)</span><strong>{{ moneda(d.trabajo_del_mes.cliente.arrastre) }}</strong></li>
            <li v-if="d.trabajo_del_mes.marca.ots"><span>A reclamar a la marca ({{ d.trabajo_del_mes.marca.ots }} OT)</span><strong>{{ moneda(d.trabajo_del_mes.marca.monto) }}</strong></li>
          </ul>
        </section>
      </div>

      <section class="card">
        <h3>Últimos 6 meses</h3>
        <p class="nota text-muted">Cliente: trabajo terminado vs. facturado en cada mes.</p>
        <div class="table-wrap">
          <table class="tabla">
            <thead><tr><th>Mes</th><th class="num">Trabajo del mes</th><th class="num">Facturado</th><th class="num">Diferencia</th></tr></thead>
            <tbody>
              <tr v-for="s in d.serie" :key="s.mes" :class="{ 'fm__actual': s.mes === d.mes }">
                <td>{{ mesCorto(s.mes) }}</td>
                <td class="num">{{ moneda(s.trabajo_cliente) }}</td>
                <td class="num">{{ moneda(s.facturado_cliente) }}</td>
                <td class="num">{{ moneda(s.facturado_cliente - s.trabajo_cliente) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h3>Terminadas este mes y todavía sin facturar completas <small>({{ d.pendientes_total }})</small></h3>
        <p v-if="!d.pendientes.length" class="vacio">Todo lo que se terminó este mes ya está facturado.</p>
        <div v-else class="table-wrap">
          <table class="tabla">
            <thead><tr><th>OT</th><th>Cliente</th><th>Cierre</th><th>Destino</th><th class="num">Importe</th><th>Estado</th></tr></thead>
            <tbody>
              <tr v-for="p in d.pendientes" :key="p.ot + p.tipo">
                <td><strong>{{ p.ot }}</strong></td><td>{{ p.cliente }}</td><td>{{ diaCorto(p.cierre) }}</td>
                <td>{{ p.tipo === 'marca' ? 'Marca' : 'Cliente' }}</td><td class="num">{{ moneda(p.monto) }}</td>
                <td>{{ ETIQUETA_PENDIENTE[p.estado] }}<span v-if="p.facturada_el" class="sub"> · el {{ diaCorto(p.facturada_el) }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="d.facturas_de_meses_anteriores.length" class="card">
        <h3>Facturadas este mes de trabajos de otros meses</h3>
        <div class="table-wrap">
          <table class="tabla">
            <thead><tr><th>Factura</th><th>Fecha</th><th>OT</th><th>OT cerrada</th><th>Destino</th><th class="num">Monto</th></tr></thead>
            <tbody>
              <tr v-for="f in d.facturas_de_meses_anteriores" :key="f.ot + f.numero">
                <td>{{ f.numero }}</td><td>{{ diaCorto(f.fecha) }}</td><td>{{ f.ot }}</td><td>{{ diaCorto(f.cierre) || '—' }}</td>
                <td>{{ f.tipo === 'marca' ? 'Marca' : 'Cliente' }}</td><td class="num">{{ moneda(f.monto) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { moneda } from '../../utils/formato'
import { nombreMes, mesCorto, moverMes, diaCorto, ETIQUETA_PENDIENTE, resumenTrabajo } from '../../utils/facturacionMensual'
import BotonExportar from '../common/BotonExportar.vue'

const { fetchJSON } = useApi()
const toast = useToast()
const hoy = new Date()
const mes = ref(`${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`)
const d = ref(null)
const cargando = ref(false)
const trabajo = computed(() => resumenTrabajo(d.value?.trabajo_del_mes?.cliente))

const cargar = async () => {
  if (!/^\d{4}-\d{2}$/.test(mes.value)) return
  cargando.value = true
  try { d.value = await fetchJSON(`/analitica/facturacion-mensual?mes=${mes.value}`) } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false }
}
const mover = (n) => { mes.value = moverMes(mes.value, n); cargar() }
const hojasExport = computed(() => !d.value ? [] : [
  { nombre: 'Resumen', columnas: ['Concepto', 'Importe'], filas: [
    ['Facturado en el mes (al cliente)', d.value.facturado_en_el_mes.cliente.monto],
    ['  de trabajos del mes', d.value.facturado_en_el_mes.cliente.de_trabajo_del_mes],
    ['  de meses anteriores', d.value.facturado_en_el_mes.cliente.de_meses_anteriores],
    ['Facturado a la marca', d.value.facturado_en_el_mes.marca.monto],
    ['Trabajo del mes (al cliente)', d.value.trabajo_del_mes.cliente.monto],
    ['  facturado en el mismo mes', d.value.trabajo_del_mes.cliente.facturado_en_el_mes],
    ['  facturado después', d.value.trabajo_del_mes.cliente.facturado_despues],
    ['  sin facturar', d.value.trabajo_del_mes.cliente.sin_facturar]
  ] },
  { nombre: 'Sin facturar', columnas: ['OT', 'Cliente', 'Cierre', 'Destino', 'Importe', 'Estado'],
    filas: d.value.pendientes.map(p => [p.ot, p.cliente, p.cierre, p.tipo, p.monto, ETIQUETA_PENDIENTE[p.estado]]) },
  { nombre: 'Meses', columnas: ['Mes', 'Trabajo del mes', 'Facturado'], filas: d.value.serie.map(s => [mesCorto(s.mes), s.trabajo_cliente, s.facturado_cliente]) }
])
onMounted(cargar)
</script>

<style scoped>
.fm__mes { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.fm__mes input { width: auto; }
.fm__nota { font-size: 0.88rem; margin: 8px 0 14px; }
.dos { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 16px; align-items: start; }
@media (max-width: 1100px) { .dos { grid-template-columns: 1fr; } }
.card { margin-bottom: 16px; }
.dos .card { margin-bottom: 0; }
.nota { font-size: 0.84rem; margin: 0 0 10px; }
.fm__grande { font-size: 1.8rem; font-weight: 700; margin: 4px 0 0; }
.fm__lista { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 6px; }
.fm__lista li { display: flex; justify-content: space-between; gap: 12px; border-top: 1px solid var(--border, #e5e7eb); padding-top: 6px; font-size: 0.9rem; }
.fm__falta strong { color: var(--danger, #b91c1c); }
.tabla { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
.tabla th, .tabla td { padding: 6px 8px; text-align: left; border-bottom: 1px solid var(--border, #e5e7eb); }
.tabla .num { text-align: right; white-space: nowrap; }
.fm__actual { font-weight: 600; background: rgba(37, 99, 235, 0.06); }
.vacio { color: var(--muted); font-size: 0.86rem; }
</style>
