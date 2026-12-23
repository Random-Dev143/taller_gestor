<template>
  <div class="con">
    <div class="con__cab"><h1>Contabilidad</h1>
      <div v-if="estado.errores?.length" class="con__aviso">{{ estado.errores.length }} operación(es) sin contabilizar: {{ estado.errores[0] }}</div></div>
    <div class="con__tabs" role="tablist"><button v-for="t in TABS" :key="t.id" role="tab" :class="{ on: tab === t.id }" @click="irTab(t.id)">{{ t.t }}</button></div>
    <p v-if="error" class="con__error">{{ error }}</p>

    <div v-if="['diario', 'mayor', 'balance', 'resultados'].includes(tab)" class="con__barra">
      <label>Desde<input v-model="desde" type="date" class="form-control" @change="cargarTab" /></label><label>Hasta<input v-model="hasta" type="date" class="form-control" @change="cargarTab" /></label>
      <label v-if="tab === 'mayor'">Cuenta<select v-model.number="cuentaId" class="form-control con__cta" @change="cargarTab"><option :value="null">Elegí una cuenta…</option><option v-for="c in cuentas" :key="c.id" :value="c.id">{{ c.codigo }} {{ c.nombre }}</option></select></label>
      <label v-if="tab === 'diario'">Buscar<input v-model="q" class="form-control" placeholder="Descripción o N.º" @input="demorar(cargarTab)" /></label>
      <BotonExportar v-if="hojaActual" :titulo="hojaActual.nombre" :subtitulo="`${desde || 'inicio'} a ${hasta || 'hoy'}`" :columnas="hojaActual.columnas" :filas="hojaActual.filas" />
    </div>

    <!-- Libro diario -->
    <section v-if="tab === 'diario'" class="card">
      <div class="con__acc"><button v-if="gestiona" class="btn btn-primary btn-sm" @click="asiento = nuevoAsiento()">+ Asiento manual</button></div>
      <div v-if="asiento" class="con__asiento">
        <div class="con__fila"><input v-model="asiento.fecha" type="date" class="form-control" /><input v-model="asiento.descripcion" class="form-control con__desc" placeholder="Descripción *" /></div>
        <div v-for="(l, i) in asiento.lineas" :key="i" class="con__fila"><select v-model.number="l.cuenta_id" class="form-control con__cta"><option :value="null">Cuenta…</option><option v-for="c in cuentas" :key="c.id" :value="c.id">{{ c.codigo }} {{ c.nombre }}</option></select>
          <input v-model="l.debe" class="form-control con__imp" inputmode="decimal" placeholder="Debe" /><input v-model="l.haber" class="form-control con__imp" inputmode="decimal" placeholder="Haber" /><button class="btn btn-ghost btn-sm" @click="asiento.lineas.splice(i, 1)">✕</button></div>
        <p class="sub">Debe {{ plata(sumaAsiento.debe) }} · Haber {{ plata(sumaAsiento.haber) }} <strong :class="{ con__mal: sumaAsiento.debe !== sumaAsiento.haber }">{{ sumaAsiento.debe === sumaAsiento.haber ? '· balancea' : '· no balancea' }}</strong></p>
        <div class="con__acc"><button class="btn btn-outline btn-sm" @click="asiento.lineas.push({ cuenta_id: null, debe: '', haber: '' })">+ Línea</button><button class="btn btn-success btn-sm" @click="guardarAsiento">Registrar asiento</button><button class="btn btn-ghost btn-sm" @click="asiento = null">Cancelar</button></div></div>
      <p v-if="!diario.length" class="empty-state">No hay asientos en ese rango.</p>
      <div v-for="a in diario" :key="a.id" class="con__as" :class="{ con__anulado: a.estado === 'anulado' }">
        <div class="con__ash"><strong>N.º {{ a.numero }}</strong><span>{{ fechaCorta(a.fecha) }}</span><span class="con__d">{{ a.descripcion }}</span><span class="status-tag status-wait">{{ ORIGEN[a.origen] || a.origen }}</span>
          <span v-if="a.contra_de" class="status-tag status-danger">Contraasiento</span><span v-else-if="a.estado === 'anulado'" class="status-tag status-danger">Contraasentado</span>
          <button v-if="gestiona && a.origen === 'manual' && !a.contra_de && a.estado === 'registrado'" class="btn btn-ghost btn-sm" @click="contraasentar(a)">Contraasentar</button></div>
        <table><tbody><tr v-for="l in a.lineas" :key="l.id"><td class="con__c">{{ l.codigo }}</td><td>{{ l.cuenta }}</td><td class="num">{{ l.debe ? plata(l.debe) : '' }}</td><td class="num">{{ l.haber ? plata(l.haber) : '' }}</td></tr></tbody></table>
      </div>
    </section>

    <!-- Mayor -->
    <section v-else-if="tab === 'mayor'" class="card">
      <p v-if="!mayor" class="empty-state">Elegí una cuenta para ver su mayor.</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>Fecha</th><th>Asiento</th><th>Descripción</th><th class="num">Debe</th><th class="num">Haber</th><th class="num">Saldo</th></tr></thead>
        <tbody><tr><td colspan="5">Saldo inicial</td><td class="num">{{ plata(mayor.saldo_inicial) }}</td></tr>
          <tr v-for="m in mayor.movimientos" :key="m.linea_id"><td>{{ fechaCorta(m.fecha) }}</td><td>{{ m.numero }}</td><td>{{ m.descripcion }}</td><td class="num">{{ m.debe ? plata(m.debe) : '' }}</td><td class="num">{{ m.haber ? plata(m.haber) : '' }}</td><td class="num">{{ plata(m.saldo) }}</td></tr>
          <tr class="con__tot"><td colspan="3">Totales</td><td class="num">{{ plata(mayor.debe) }}</td><td class="num">{{ plata(mayor.haber) }}</td><td class="num">{{ plata(mayor.saldo_final) }}</td></tr></tbody></table></div>
    </section>

    <!-- Balance -->
    <section v-else-if="tab === 'balance'" class="card">
      <p v-if="!balance" class="empty-state">Cargando…</p>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>Cuenta</th><th class="num">Saldo inicial</th><th class="num">Debe</th><th class="num">Haber</th><th class="num">Saldo deudor</th><th class="num">Saldo acreedor</th></tr></thead>
        <tbody><tr v-for="f in balance.filas" :key="f.id" :class="{ con__rubro: !f.imputable }"><td :style="{ paddingLeft: 8 + (f.nivel - 1) * 14 + 'px' }">{{ f.codigo }} {{ f.nombre }}</td><td class="num">{{ plata(f.inicial) }}</td><td class="num">{{ plata(f.debe) }}</td><td class="num">{{ plata(f.haber) }}</td><td class="num">{{ f.saldo_deudor ? plata(f.saldo_deudor) : '' }}</td><td class="num">{{ f.saldo_acreedor ? plata(f.saldo_acreedor) : '' }}</td></tr>
          <tr class="con__tot"><td>TOTALES</td><td></td><td class="num">{{ plata(balance.total_debe) }}</td><td class="num">{{ plata(balance.total_haber) }}</td><td class="num">{{ plata(balance.total_deudor) }}</td><td class="num">{{ plata(balance.total_acreedor) }}</td></tr></tbody></table></div>
    </section>

    <!-- Resultados -->
    <section v-else-if="tab === 'resultados'" class="card">
      <p v-if="!resultados" class="empty-state">Cargando…</p>
      <div v-else class="con__res"><table><thead><tr><th>Ingresos</th><th class="num">Importe</th></tr></thead><tbody><tr v-for="x in resultados.ingresos" :key="x.id"><td>{{ x.codigo }} {{ x.nombre }}</td><td class="num">{{ plata(x.importe) }}</td></tr><tr class="con__tot"><td>Total ingresos</td><td class="num">{{ plata(resultados.total_ingresos) }}</td></tr></tbody></table>
        <table><thead><tr><th>Egresos</th><th class="num">Importe</th></tr></thead><tbody><tr v-for="x in resultados.egresos" :key="x.id"><td>{{ x.codigo }} {{ x.nombre }}</td><td class="num">{{ plata(x.importe) }}</td></tr><tr class="con__tot"><td>Total egresos</td><td class="num">{{ plata(resultados.total_egresos) }}</td></tr></tbody></table>
        <p class="con__resultado">Resultado del período: <strong :class="{ con__mal: resultados.resultado < 0 }">{{ plata(resultados.resultado) }}</strong></p>
        <p class="sub">El costo de la mercadería vendida y los ajustes por inventario los define el contador al cerrar el ejercicio.</p></div>
    </section>

    <!-- Libro IVA -->
    <section v-else-if="tab === 'iva'" class="card">
      <div class="con__barra"><label>Mes<input v-model="periodo" type="month" class="form-control" @change="cargarTab" /></label>
        <select v-model="ivaVista" class="form-control con__sel" @change="cargarTab"><option value="ventas">Libro IVA ventas</option><option value="compras">Libro IVA compras</option><option value="posicion">Posición de IVA</option></select>
        <BotonExportar v-if="hojaActual && hojaActual.filas.length" :titulo="hojaActual.nombre" :subtitulo="periodo" :columnas="hojaActual.columnas" :filas="hojaActual.filas" /></div>
      <p v-if="!iva" class="empty-state">Cargando…</p>
      <template v-else-if="ivaVista === 'posicion'"><div class="con__kpis"><KpiCard label="IVA débito (ventas)" :value="plata(iva.debito_fiscal)" /><KpiCard label="IVA crédito (compras)" :value="plata(iva.credito_fiscal)" /><KpiCard label="Saldo técnico" :value="plata(iva.saldo_tecnico)" />
        <KpiCard label="Percepciones de IVA" :value="plata(iva.percepciones_iva)" /><KpiCard label="IVA a pagar" :value="plata(iva.a_pagar)" tone="danger" /><KpiCard label="Saldo a favor" :value="plata(iva.a_favor)" tone="ok" /></div>
        <p class="sub">Orientativo: la declaración jurada la presenta el contador. Las percepciones sufridas se computan contra el saldo.</p></template>
      <div v-else class="table-wrapper"><table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Número</th><th>{{ ivaVista === 'ventas' ? 'Cliente' : 'Proveedor' }}</th><th>CUIT</th><template v-for="a in iva.alicuotas" :key="a"><th class="num">Neto {{ a }}%</th><th class="num">IVA {{ a }}%</th></template><th class="num">No grav.</th><th v-if="ivaVista === 'compras'" class="num">Perc.</th><th class="num">Total</th></tr></thead>
        <tbody><tr v-for="f in iva.filas" :key="f.id"><td>{{ fechaCorta(f.fecha) }}</td><td>{{ f.tipo }}</td><td>{{ f.numero }}</td><td>{{ f.cliente || f.proveedor }}</td><td>{{ f.cuit }}</td><template v-for="a in iva.alicuotas" :key="a"><td class="num">{{ f.neto_por[a] ? plata(f.neto_por[a]) : '' }}</td><td class="num">{{ f.iva_por[a] ? plata(f.iva_por[a]) : '' }}</td></template>
          <td class="num">{{ f.no_gravado ? plata(f.no_gravado) : '' }}</td><td v-if="ivaVista === 'compras'" class="num">{{ f.perc_iva + f.perc_iibb ? plata(f.perc_iva + f.perc_iibb) : '' }}</td><td class="num">{{ plata(f.total) }}</td></tr>
          <tr class="con__tot"><td colspan="5">TOTALES</td><template v-for="a in iva.alicuotas" :key="a"><td class="num">{{ plata(iva.totales.neto_por[a]) }}</td><td class="num">{{ plata(iva.totales.iva_por[a]) }}</td></template><td class="num">{{ plata(iva.totales.no_gravado) }}</td><td v-if="ivaVista === 'compras'" class="num">{{ plata(iva.totales.perc_iva + iva.totales.perc_iibb) }}</td><td class="num">{{ plata(iva.totales.total) }}</td></tr></tbody></table>
        <p v-if="!iva.filas.length" class="empty-state">No hay comprobantes en ese mes. Los comprobantes X no entran al Libro IVA.</p></div>
    </section>

    <!-- Plan de cuentas -->
    <section v-else-if="tab === 'plan'" class="card">
      <div class="con__acc"><button v-if="gestiona" class="btn btn-primary btn-sm" @click="cuentaNueva = { codigo: '', nombre: '', tipo: 'egreso', imputable: 1, rol: '' }">+ Cuenta</button></div>
      <div v-if="cuentaNueva" class="con__fila"><input v-model="cuentaNueva.codigo" class="form-control con__imp" placeholder="Código *" /><input v-model="cuentaNueva.nombre" class="form-control con__desc" placeholder="Nombre *" />
        <select v-model="cuentaNueva.tipo" class="form-control con__imp"><option v-for="t in config.tipos" :key="t" :value="t">{{ t }}</option></select>
        <label class="con__chk"><input v-model="cuentaNueva.imputable" type="checkbox" :true-value="1" :false-value="0" /> Imputable</label><button class="btn btn-success btn-sm" @click="crearCuenta">Crear</button><button class="btn btn-ghost btn-sm" @click="cuentaNueva = null">Cancelar</button></div>
      <div class="table-wrapper"><table><thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Rol en los asientos automáticos</th><th class="num">Mov.</th><th></th></tr></thead>
        <tbody><tr v-for="c in plan" :key="c.id" :class="{ con__rubro: !c.imputable, con__anulado: !c.activa }">
          <td :style="{ paddingLeft: 8 + (c.nivel - 1) * 14 + 'px' }">{{ c.codigo }}</td>
          <td><input v-if="editando === c.id" v-model="edit.nombre" class="form-control" /><template v-else>{{ c.nombre }}</template></td><td>{{ c.tipo }}</td>
          <td><select v-if="editando === c.id && c.imputable" v-model="edit.rol" class="form-control"><option value="">—</option><option v-for="(t, k) in config.roles" :key="k" :value="k">{{ t }}</option></select><template v-else>{{ c.rol_nombre }}</template></td>
          <td class="num">{{ c.movimientos || '' }}</td>
          <td class="con__fin" v-if="gestiona"><template v-if="editando === c.id"><button class="btn btn-success btn-sm" @click="guardarCuenta(c)">Guardar</button><button class="btn btn-ghost btn-sm" @click="editando = null">Cancelar</button></template>
            <template v-else><button class="btn btn-ghost btn-sm" @click="editando = c.id; edit.nombre = c.nombre; edit.rol = c.rol || ''">Editar</button><button v-if="!c.movimientos" class="btn btn-ghost btn-sm" @click="alternarCuenta(c)">{{ c.activa ? 'Desactivar' : 'Activar' }}</button></template></td></tr></tbody></table></div>
    </section>

    <!-- Períodos y cierre -->
    <section v-else-if="tab === 'periodos'" class="card">
      <p class="sub">Cerrar un mes lo bloquea: no se pueden cargar ni anular comprobantes, cobranzas, pagos ni asientos con fecha en ese mes. Solo se puede cerrar un mes que ya terminó, y se puede reabrir con un motivo.</p>
      <div class="table-wrapper"><table><thead><tr><th>Mes</th><th>Estado</th><th>Cerrado por</th><th></th></tr></thead>
        <tbody><tr v-for="p in periodos" :key="p.periodo"><td>{{ p.periodo }}</td><td><span class="status-tag" :class="p.estado === 'cerrado' ? 'status-done' : 'status-wait'">{{ p.estado === 'cerrado' ? 'Cerrado' : 'Abierto' }}</span></td><td>{{ p.cerrado_por }} {{ p.motivo ? `· reabierto: ${p.motivo}` : '' }}</td>
          <td class="con__fin"><button class="btn btn-outline btn-sm" :disabled="exportando === p.periodo" @click="exportarCierre(p.periodo)">{{ exportando === p.periodo ? 'Armando…' : 'Paquete para el contador (Excel)' }}</button>
            <template v-if="gestiona"><button v-if="p.estado === 'abierto'" class="btn btn-ghost btn-sm" @click="cerrar(p)">Cerrar mes</button><button v-else class="btn btn-ghost btn-sm" @click="reabrir(p)">Reabrir</button></template></td></tr></tbody></table></div>
      <p class="sub">El paquete incluye: posición de IVA, Libro IVA ventas y compras, libro diario, sumas y saldos, resultados, cajas y bancos, arqueos, cheques, y saldos de clientes y proveedores.</p>
    </section>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApi } from '../composables/useApi'
import { useToast, errMsg } from '../composables/useToast'
import { useAuthStore } from '../stores/useAuthStore'
import { useExportar } from '../composables/useExportar'
import { parseNumero } from '../utils/numeros'
import { plata, fechaCorta, hoyIso } from '../utils/finanzasFmt'
import { hojaDiario, hojaMayor, hojaBalance, hojaResultados, hojaIvaVentas, hojaIvaCompras, hojaPosicionIva, hojasCierre } from '../utils/contabilidadHojas'
import KpiCard from '../components/common/KpiCard.vue'
import BotonExportar from '../components/common/BotonExportar.vue'

const { fetchJSON } = useApi(); const toast = useToast(); const auth = useAuthStore(); const route = useRoute(); const router = useRouter(); const { exportar } = useExportar()
const gestiona = computed(() => (auth.usuario?.permisos || []).includes('contabilidad_gestionar'))
const TABS = [{ id: 'diario', t: 'Libro diario' }, { id: 'mayor', t: 'Mayor' }, { id: 'balance', t: 'Sumas y saldos' }, { id: 'resultados', t: 'Resultados' }, { id: 'iva', t: 'Libro IVA' }, { id: 'plan', t: 'Plan de cuentas' }, { id: 'periodos', t: 'Cierres' }]
const ORIGEN = { manual: 'Manual', venta: 'Venta', xfact: 'X facturado', cobranza: 'Cobranza', compra: 'Compra', pago: 'Pago', mov: 'Caja/Banco', chdep: 'Cheque', chdeb: 'Cheque' }
const hoy = hoyIso()
const tab = ref(TABS.some((t) => t.id === route.query.tab) ? route.query.tab : 'diario')
const error = ref(''); const estado = ref({}); const config = ref({ roles: {}, tipos: [] }); const cuentas = ref([]); const plan = ref([])
const desde = ref(`${hoy.slice(0, 7)}-01`); const hasta = ref(hoy); const q = ref(''); const cuentaId = ref(null)
const diario = ref([]); const mayor = ref(null); const balance = ref(null); const resultados = ref(null); const iva = ref(null); const periodo = ref(hoy.slice(0, 7)); const ivaVista = ref('ventas'); const periodos = ref([])
const asiento = ref(null); const cuentaNueva = ref(null); const editando = ref(null); const edit = reactive({ nombre: '', rol: '' }); const exportando = ref(null)
const nuevoAsiento = () => ({ fecha: hoy, descripcion: '', lineas: [{ cuenta_id: null, debe: '', haber: '' }, { cuenta_id: null, debe: '', haber: '' }] })
const num = (v) => { const x = parseNumero(v); return Number.isFinite(x) ? x : 0 }
const sumaAsiento = computed(() => ({ debe: Math.round((asiento.value?.lineas || []).reduce((s, l) => s + num(l.debe), 0) * 100) / 100, haber: Math.round((asiento.value?.lineas || []).reduce((s, l) => s + num(l.haber), 0) * 100) / 100 }))
const hojaActual = computed(() => {
  if (tab.value === 'diario' && diario.value.length) return hojaDiario(diario.value)
  if (tab.value === 'mayor' && mayor.value) return hojaMayor(mayor.value)
  if (tab.value === 'balance' && balance.value) return hojaBalance(balance.value)
  if (tab.value === 'resultados' && resultados.value) return hojaResultados(resultados.value)
  if (tab.value === 'iva' && iva.value) return ivaVista.value === 'ventas' ? hojaIvaVentas(iva.value) : ivaVista.value === 'compras' ? hojaIvaCompras(iva.value) : hojaPosicionIva(iva.value)
  return null
})
let timer = null
const demorar = (fn) => { clearTimeout(timer); timer = setTimeout(fn, 300) }
const falla = (e) => { error.value = errMsg(e) }
const rango = () => `desde=${desde.value}&hasta=${hasta.value}`

const cargarTab = async () => {
  error.value = ''
  try {
    if (tab.value === 'diario') diario.value = await fetchJSON(`/contabilidad/diario?${rango()}&q=${encodeURIComponent(q.value)}`)
    else if (tab.value === 'mayor') mayor.value = cuentaId.value ? await fetchJSON(`/contabilidad/mayor/${cuentaId.value}?${rango()}`) : null
    else if (tab.value === 'balance') balance.value = await fetchJSON(`/contabilidad/balance?${rango()}`)
    else if (tab.value === 'resultados') resultados.value = await fetchJSON(`/contabilidad/resultados?${rango()}`)
    else if (tab.value === 'iva') { iva.value = null; iva.value = await fetchJSON(`/contabilidad/iva/${ivaVista.value}?periodo=${periodo.value}`) }
    else if (tab.value === 'plan') plan.value = await fetchJSON('/contabilidad/plan')
    else periodos.value = await fetchJSON('/contabilidad/periodos')
    estado.value = (await fetchJSON('/contabilidad/config')).estado
  } catch (e) { falla(e) }
}
const irTab = (id) => { tab.value = id; router.replace({ query: { tab: id } }); cargarTab() }

const guardarAsiento = async () => {
  try {
    const a = asiento.value
    await fetchJSON('/contabilidad/asientos', { method: 'POST', body: JSON.stringify({ fecha: a.fecha, descripcion: a.descripcion, lineas: a.lineas.map((l) => ({ cuenta_id: l.cuenta_id, debe: num(l.debe), haber: num(l.haber) })) }) })
    asiento.value = null; toast.success('Asiento registrado.'); cargarTab()
  } catch (e) { falla(e) }
}
const contraasentar = async (a) => { const motivo = window.prompt(`Motivo del contraasiento del N.º ${a.numero}:`); if (!motivo) return; try { await fetchJSON(`/contabilidad/asientos/${a.id}/contraasentar`, { method: 'POST', body: JSON.stringify({ motivo }) }); cargarTab() } catch (e) { falla(e) } }
const crearCuenta = async () => { try { await fetchJSON('/contabilidad/plan', { method: 'POST', body: JSON.stringify(cuentaNueva.value) }); cuentaNueva.value = null; cargarTab(); cuentas.value = (await fetchJSON('/contabilidad/plan')).filter((c) => c.imputable && c.activa) } catch (e) { falla(e) } }
const guardarCuenta = async (c) => { try { await fetchJSON(`/contabilidad/plan/${c.id}`, { method: 'PUT', body: JSON.stringify({ nombre: edit.nombre, ...(c.imputable ? { rol: edit.rol } : {}) }) }); editando.value = null; cargarTab() } catch (e) { falla(e) } }
const alternarCuenta = async (c) => { try { await fetchJSON(`/contabilidad/plan/${c.id}`, { method: 'PUT', body: JSON.stringify({ activa: c.activa ? 0 : 1 }) }); cargarTab() } catch (e) { falla(e) } }
const cerrar = async (p) => { if (!window.confirm(`¿Cerrar ${p.periodo}? Después no se podrán cargar ni anular operaciones de ese mes.`)) return; try { await fetchJSON(`/contabilidad/periodos/${p.periodo}/cerrar`, { method: 'POST', body: JSON.stringify({}) }); toast.success('Período cerrado.'); cargarTab() } catch (e) { falla(e) } }
const reabrir = async (p) => { const motivo = window.prompt(`Motivo para reabrir ${p.periodo}:`); if (!motivo) return; try { await fetchJSON(`/contabilidad/periodos/${p.periodo}/reabrir`, { method: 'POST', body: JSON.stringify({ motivo }) }); cargarTab() } catch (e) { falla(e) } }
const exportarCierre = async (p) => {
  exportando.value = p
  try { const paq = await fetchJSON(`/contabilidad/cierre/${p}`); await exportar('xlsx', { titulo: `Cierre ${p}`, subtitulo: '', nombre: `cierre-contable-${p}`, archivo: `cierre-contable-${p}`, hojas: hojasCierre(paq) }) } catch (e) { falla(e) } finally { exportando.value = null }
}

onMounted(async () => {
  try { config.value = await fetchJSON('/contabilidad/config'); cuentas.value = (await fetchJSON('/contabilidad/plan')).filter((c) => c.imputable && c.activa) } catch (e) { falla(e) }
  cargarTab()
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.con__cab { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; } .con__aviso { background: var(--status-warn-bg, #fef3c7); color: var(--status-warn-text, #92400e); padding: 6px 12px; border-radius: 8px; font-size: .85rem; }
.con__tabs { display: flex; gap: 4px; margin: 12px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.con__tabs button { border: 0; background: transparent; padding: 8px 14px; cursor: pointer; color: var(--muted); border-bottom: 2px solid transparent; font-weight: 600; } .con__tabs button.on { color: var(--text); border-bottom-color: var(--primary-solid, currentColor); }
.con__barra { display: flex; gap: 12px; align-items: end; flex-wrap: wrap; margin-bottom: 12px; } .con__barra label { display: grid; gap: 3px; font-size: .85rem; } .con__cta { min-width: 260px; } .con__sel { width: auto; }
.con__acc { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; } .con__fila { display: flex; gap: 8px; margin-bottom: 6px; align-items: center; flex-wrap: wrap; } .con__desc { flex: 1; min-width: 220px; } .con__imp { max-width: 140px; }
.con__asiento { padding: 10px; background: var(--chip-bg); border-radius: 8px; margin-bottom: 12px; } .con__as { border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px; padding: 8px 10px; } .con__anulado { opacity: .6; }
.con__ash { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 4px; } .con__d { flex: 1; } .con__c { width: 110px; color: var(--muted); } .con__as table { width: 100%; border-collapse: collapse; font-size: .88rem; } .con__as td { padding: 2px 6px; }
.con__tot td { font-weight: 700; border-top: 2px solid var(--border); } .con__rubro td { font-weight: 700; background: var(--chip-bg); } .con__res { display: grid; gap: 14px; max-width: 700px; } .con__resultado { font-size: 1.15rem; }
.con__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-bottom: 10px; } .con__mal { color: var(--danger-solid); } .con__error { color: var(--danger-solid); } .con__chk { display: flex; gap: 6px; align-items: center; font-size: .85rem; } .con__fin { white-space: nowrap; text-align: right; }
.sub { font-size: .85rem; color: var(--muted); } .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
