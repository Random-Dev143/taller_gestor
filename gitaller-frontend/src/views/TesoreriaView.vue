<template>
  <div class="tes">
    <div class="tes__cab"><h1>Tesorería</h1></div>
    <div class="tes__tabs" role="tablist"><button v-for="t in TABS" :key="t.id" role="tab" :class="{ on: tab === t.id }" @click="irTab(t.id)">{{ t.t }}</button></div>
    <p v-if="error" class="tes__error">{{ error }}</p>

    <!-- Cajas y bancos -->
    <template v-if="tab === 'cajas'">
      <div class="tes__kpis"><KpiCard v-for="t in tesorerias" :key="t.id" :label="`${t.tipo === 'caja' ? 'Caja' : 'Banco'} · ${t.nombre}`" :value="plata(t.saldo)" :sub="t.cuenta_codigo" /></div>
      <section class="card">
        <div class="tes__barra"><h3>Movimientos</h3>
          <button v-if="gestiona" class="btn btn-primary btn-sm" @click="mov = nuevoMov()">+ Movimiento</button>
          <button v-if="gestiona" class="btn btn-outline btn-sm" @click="nueva = { tipo: 'caja', nombre: '', banco: '', nro_cuenta: '', cbu: '' }">+ Caja o banco</button>
          <select v-model="filtroMov" class="form-control tes__sel" @change="cargarMovs"><option value="">Todas las cajas</option><option v-for="t in tesorerias" :key="t.id" :value="t.id">{{ t.nombre }}</option></select>
          <button v-if="filtroMov" class="btn btn-outline btn-sm" @click="verLibro(filtroMov)">Ver libro de la cuenta</button></div>
        <div v-if="nueva" class="tes__form">
          <select v-model="nueva.tipo" class="form-control"><option value="caja">Caja de efectivo</option><option value="banco">Cuenta bancaria</option></select>
          <input v-model="nueva.nombre" class="form-control" placeholder="Nombre *" /><input v-if="nueva.tipo === 'banco'" v-model="nueva.banco" class="form-control" placeholder="Banco" />
          <input v-if="nueva.tipo === 'banco'" v-model="nueva.cbu" class="form-control" placeholder="CBU (22 números)" />
          <button class="btn btn-success btn-sm" :disabled="!nueva.nombre.trim()" @click="crearTes">Crear</button><button class="btn btn-ghost btn-sm" @click="nueva = null">Cancelar</button></div>
        <div v-if="mov" class="tes__form">
          <select v-model="mov.tipo" class="form-control"><option value="ingreso">Ingreso</option><option value="egreso">Egreso</option><option value="transferencia">Transferencia entre cajas/bancos</option></select>
          <select v-model.number="mov.tesoreria_id" class="form-control"><option v-for="t in tesorerias" :key="t.id" :value="t.id">{{ mov.tipo === 'transferencia' ? 'De: ' : '' }}{{ t.nombre }}</option></select>
          <select v-if="mov.tipo === 'transferencia'" v-model.number="mov.tesoreria_destino_id" class="form-control"><option :value="null">A…</option><option v-for="t in tesorerias.filter((x) => x.id !== mov.tesoreria_id)" :key="t.id" :value="t.id">A: {{ t.nombre }}</option></select>
          <select v-else v-model.number="mov.cuenta_id" class="form-control"><option :value="null">{{ mov.tipo === 'ingreso' ? 'Origen del ingreso…' : 'En qué se gastó…' }}</option><option v-for="c in cuentasMov" :key="c.id" :value="c.id">{{ c.codigo }} {{ c.nombre }}</option></select>
          <input v-model="mov.importe" class="form-control" inputmode="decimal" placeholder="Importe *" /><input v-model="mov.concepto" class="form-control" placeholder="Concepto *" /><input v-model="mov.fecha" type="date" class="form-control" />
          <button class="btn btn-success btn-sm" @click="crearMov">Registrar</button><button class="btn btn-ghost btn-sm" @click="mov = null">Cancelar</button></div>
        <p v-if="!movs.length" class="empty-state">No hay movimientos cargados a mano. Las cobranzas y los pagos aparecen en el libro de cada caja.</p>
        <div v-else class="table-wrapper"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Caja o banco</th><th>Concepto</th><th class="num">Importe</th><th></th></tr></thead>
          <tbody><tr v-for="m in movs" :key="m.id" :class="{ tes__anulado: m.estado === 'anulado' }"><td>{{ fechaCorta(m.fecha) }}</td><td>{{ m.tipo }}</td><td>{{ m.tesoreria }}{{ m.destino ? ` → ${m.destino}` : '' }}</td><td>{{ m.concepto }}<span v-if="m.cuenta" class="sub"> · {{ m.cuenta }}</span></td>
            <td class="num">{{ plata(m.importe) }}</td><td><button v-if="m.estado === 'registrado' && gestiona" class="btn btn-ghost btn-sm" @click="anularMov(m)">Anular</button><span v-else-if="m.estado === 'anulado'" class="status-tag status-danger">Anulado</span></td></tr></tbody></table></div>
      </section>
      <section v-if="libro" class="card">
        <div class="tes__barra"><h3>Libro de «{{ libro.cuenta.nombre }}»</h3><BotonExportar :titulo="`Libro de ${libro.cuenta.nombre}`" :columnas="COLS_LIBRO" :filas="filasLibro" /><button class="btn btn-ghost btn-sm" @click="libro = null">Cerrar</button></div>
        <div class="table-wrapper"><table><thead><tr><th>Fecha</th><th>Asiento</th><th>Detalle</th><th class="num">Entra</th><th class="num">Sale</th><th class="num">Saldo</th></tr></thead>
          <tbody><tr><td colspan="5">Saldo inicial</td><td class="num">{{ plata(libro.saldo_inicial) }}</td></tr><tr v-for="l in libro.movimientos" :key="l.linea_id"><td>{{ fechaCorta(l.fecha) }}</td><td>{{ l.numero }}</td><td>{{ l.descripcion }}</td><td class="num">{{ l.debe ? plata(l.debe) : '' }}</td><td class="num">{{ l.haber ? plata(l.haber) : '' }}</td><td class="num">{{ plata(l.saldo) }}</td></tr></tbody></table></div>
      </section>
    </template>

    <!-- Arqueos -->
    <template v-else-if="tab === 'arqueos'">
      <section class="card">
        <h3>Arqueo de caja</h3>
        <div class="tes__fila"><label>Caja<select v-model.number="aq.tesoreria_id" class="form-control" @change="cargarSaldoArqueo"><option v-for="t in cajas" :key="t.id" :value="t.id">{{ t.nombre }}</option></select></label>
          <label>Fecha<input v-model="aq.fecha" type="date" class="form-control" @change="cargarSaldoArqueo" /></label>
          <KpiCard label="Según el sistema" :value="plata(aq.sistema)" /></div>
        <div class="tes__den"><label v-for="d in DENOMS" :key="d">{{ plata(d) }} × <input v-model.number="aq.cant[d]" type="number" min="0" class="form-control" /></label>
          <label>Monedas y otros ($)<input v-model="aq.otros" class="form-control" inputmode="decimal" /></label></div>
        <p class="tes__tot">Contado: <strong>{{ plata(contado) }}</strong> · Diferencia: <strong :class="{ tes__mal: dif !== 0 }">{{ plata(dif) }}</strong> <span v-if="dif < 0">(faltante)</span><span v-else-if="dif > 0">(sobrante)</span></p>
        <label class="tes__chk"><input v-model="aq.ajustar" type="checkbox" :disabled="dif === 0" /> Registrar la diferencia como ajuste en «Diferencias de caja»</label>
        <input v-model="aq.observaciones" class="form-control" placeholder="Observaciones" />
        <div class="tes__acc"><button class="btn btn-success" :disabled="!gestiona" @click="guardarArqueo">Guardar arqueo</button></div>
      </section>
      <section class="card"><div class="tes__barra"><h3>Arqueos anteriores</h3><BotonExportar v-if="arqueos.length" titulo="Arqueos de caja" :columnas="COLS_ARQ" :filas="arqueos" /></div>
        <p v-if="!arqueos.length" class="empty-state">Todavía no hay arqueos.</p>
        <div v-else class="table-wrapper"><table><thead><tr><th>Fecha</th><th>Caja</th><th class="num">Sistema</th><th class="num">Contado</th><th class="num">Diferencia</th><th>Observaciones</th></tr></thead>
          <tbody><tr v-for="a in arqueos" :key="a.id"><td>{{ fechaCorta(a.fecha) }}</td><td>{{ a.tesoreria }}</td><td class="num">{{ plata(a.saldo_sistema) }}</td><td class="num">{{ plata(a.contado) }}</td><td class="num" :class="{ tes__mal: a.diferencia !== 0 }">{{ plata(a.diferencia) }}</td><td>{{ a.observaciones }}</td></tr></tbody></table></div></section>
    </template>

    <!-- Conciliación -->
    <template v-else-if="tab === 'conciliacion'">
      <section class="card">
        <div class="tes__barra"><h3>Conciliación bancaria</h3>
          <select v-model.number="banco" class="form-control tes__sel" @change="cargarConciliacion"><option :value="null">Elegí un banco…</option><option v-for="t in bancos" :key="t.id" :value="t.id">{{ t.nombre }}</option></select></div>
        <template v-if="banco">
          <details class="tes__imp"><summary>Cargar el extracto del banco</summary>
            <p class="sub">Pegá acá las filas del extracto (CSV de la home banking: fecha, descripción e importe, o débito y crédito). Los renglones que ya cargaste no se repiten.</p>
            <textarea v-model="textoExtracto" class="form-control" rows="5" placeholder="Fecha;Descripción;Importe&#10;05/12/2026;Transferencia recibida;1.234,56"></textarea>
            <div class="tes__acc"><button class="btn btn-outline btn-sm" :disabled="!textoExtracto.trim()" @click="leerExtracto">Leer</button>
              <button v-if="previa.length" class="btn btn-success btn-sm" @click="importarExtracto">Importar {{ previa.length }} renglón(es)</button></div>
            <p v-for="e in erroresExtracto.slice(0, 5)" :key="e" class="tes__error">{{ e }}</p></details>
          <div class="tes__acc"><button class="btn btn-primary btn-sm" :disabled="!gestiona" @click="autoConciliar">Conciliar lo que coincide</button>
            <label class="tes__inline">Saldo según el banco al día<input v-model="saldoBanco" class="form-control tes__num" inputmode="decimal" @change="cargarResumen" /></label></div>
          <div v-if="resumen" class="tes__kpis"><KpiCard label="Saldo en libros" :value="plata(resumen.saldo_libros)" /><KpiCard label="Libros sin conciliar" :value="plata(resumen.total_pendiente_libro)" /><KpiCard label="Extracto sin conciliar" :value="plata(resumen.total_pendiente_extracto)" />
            <KpiCard v-if="resumen.diferencia !== undefined" label="Diferencia" :value="plata(resumen.diferencia)" :tone="resumen.diferencia ? 'danger' : 'ok'" /></div>
          <h4>Renglones del extracto sin conciliar</h4>
          <p v-if="!pendientes.length" class="empty-state">No hay renglones pendientes.</p>
          <div v-else class="table-wrapper"><table><thead><tr><th>Fecha</th><th>Descripción</th><th class="num">Importe</th><th></th></tr></thead>
            <tbody><template v-for="e in pendientes" :key="e.id"><tr><td>{{ fechaCorta(e.fecha) }}</td><td>{{ e.descripcion }}</td><td class="num">{{ plata(e.importe) }}</td>
              <td class="tes__fin"><button class="btn btn-outline btn-sm" @click="verCandidatos(e)">Buscar en libros</button><button v-if="gestiona" class="btn btn-ghost btn-sm" @click="registrando = registrando === e.id ? null : e.id">Registrar</button></td></tr>
              <tr v-if="candidatosDe === e.id"><td colspan="4"><p v-if="!candidatos.length" class="sub">No hay asientos con ese importe.</p><button v-for="c in candidatos" :key="c.linea_id" class="btn btn-outline btn-sm tes__cand" @click="conciliar(e, c)">{{ fechaCorta(c.fecha) }} · {{ c.descripcion }} · {{ plata(c.importe) }}</button></td></tr>
              <tr v-if="registrando === e.id"><td colspan="4" class="tes__form"><select v-model.number="cuentaExtracto" class="form-control"><option :value="null">Cuenta contable…</option><option v-for="c in cuentasMov" :key="c.id" :value="c.id">{{ c.codigo }} {{ c.nombre }}</option></select>
                <button class="btn btn-success btn-sm" :disabled="!cuentaExtracto" @click="registrarDesdeExtracto(e)">Registrar y conciliar</button></td></tr></template></tbody></table></div>
          <h4>Asientos de los libros sin conciliar</h4>
          <p v-if="!resumen?.pendientes_libro.length" class="empty-state">No hay.</p>
          <div v-else class="table-wrapper"><table><thead><tr><th>Fecha</th><th>Asiento</th><th>Descripción</th><th class="num">Importe</th></tr></thead><tbody><tr v-for="l in resumen.pendientes_libro" :key="l.linea_id"><td>{{ fechaCorta(l.fecha) }}</td><td>{{ l.numero }}</td><td>{{ l.descripcion }}</td><td class="num">{{ plata(l.importe) }}</td></tr></tbody></table></div>
          <h4>Conciliados</h4>
          <div v-if="conciliados.length" class="table-wrapper"><table><thead><tr><th>Fecha</th><th>Extracto</th><th>Asiento</th><th class="num">Importe</th><th></th></tr></thead>
            <tbody><tr v-for="e in conciliados" :key="e.id"><td>{{ fechaCorta(e.fecha) }}</td><td>{{ e.descripcion }}</td><td>N.º {{ e.asiento_numero }} · {{ e.asiento_descripcion }}</td><td class="num">{{ plata(e.importe) }}</td><td><button v-if="gestiona" class="btn btn-ghost btn-sm" @click="desconciliar(e)">Deshacer</button></td></tr></tbody></table></div>
          <p v-else class="sub">Todavía no hay renglones conciliados.</p>
        </template>
      </section>
    </template>

    <!-- Cheques -->
    <template v-else-if="tab === 'cheques'">
      <div v-if="chRes" class="tes__kpis"><KpiCard label="En cartera" :value="plata(chRes.cartera.importe)" :sub="`${chRes.cartera.cantidad} cheque(s)`" /><KpiCard label="Ya cobrables" :value="plata(chRes.cobrables.importe)" :sub="`${chRes.cobrables.cantidad} cheque(s)`" tone="ok" />
        <KpiCard label="Emitidos pendientes" :value="plata(chRes.emitidos_pendientes.importe)" :sub="`${chRes.emitidos_pendientes.cantidad} cheque(s)`" /><KpiCard label="Vencen en 7 días" :value="plata(chRes.emitidos_vencen_7d.importe)" tone="warn" /></div>
      <section class="card">
        <div class="tes__barra"><select v-model="fch.tipo" class="form-control tes__sel" @change="cargarCheques"><option value="">Recibidos y emitidos</option><option value="recibido">Recibidos</option><option value="emitido">Emitidos</option></select>
          <select v-model="fch.estado" class="form-control tes__sel" @change="cargarCheques"><option value="">Todos los estados</option><option v-for="e in ESTADOS_CH" :key="e" :value="e">{{ e }}</option></select>
          <input v-model="fch.q" class="form-control tes__q" placeholder="Número, banco o librador…" @input="demorar(cargarCheques)" /><BotonExportar v-if="cheques.length" titulo="Cheques" :columnas="COLS_CH" :filas="cheques" /></div>
        <p v-if="!cheques.length" class="empty-state">No hay cheques.</p>
        <div v-else class="table-wrapper"><table><thead><tr><th>Tipo</th><th>Número</th><th>Banco</th><th>Librador</th><th>Cobro / pago</th><th class="num">Importe</th><th>Estado</th><th></th></tr></thead>
          <tbody><tr v-for="c in cheques" :key="c.id"><td>{{ c.tipo }}</td><td>{{ c.numero }}</td><td>{{ c.banco }}</td><td>{{ c.librador }}</td><td>{{ fechaCorta(c.fecha_pago) }}</td><td class="num">{{ plata(c.importe) }}</td><td><span class="status-tag" :class="CLASE_CH[c.estado]">{{ c.estado }}</span></td>
            <td class="tes__fin" v-if="gestiona"><template v-if="c.tipo === 'recibido' && c.estado === 'cartera'"><select v-model.number="depositoEn[c.id]" class="form-control tes__sel"><option :value="undefined">Depositar en…</option><option v-for="b in bancos" :key="b.id" :value="b.id">{{ b.nombre }}</option></select>
              <button class="btn btn-outline btn-sm" :disabled="!depositoEn[c.id]" @click="depositar(c)">Depositar</button></template>
              <button v-if="c.tipo === 'recibido' && ['cartera', 'depositado'].includes(c.estado)" class="btn btn-ghost btn-sm" @click="rechazar(c)">Rechazado</button>
              <button v-if="c.tipo === 'emitido' && c.estado === 'pendiente'" class="btn btn-outline btn-sm" @click="debitar(c)">Debitado</button></td></tr></tbody></table></div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApi } from '../composables/useApi'
import { useToast, errMsg } from '../composables/useToast'
import { useAuthStore } from '../stores/useAuthStore'
import { parseNumero } from '../utils/numeros'
import { parsearExtracto } from '../utils/extractoBancario'
import { plata, fechaCorta, hoyIso } from '../utils/finanzasFmt'
import KpiCard from '../components/common/KpiCard.vue'
import BotonExportar from '../components/common/BotonExportar.vue'

const { fetchJSON } = useApi(); const toast = useToast(); const auth = useAuthStore(); const route = useRoute(); const router = useRouter()
const gestiona = computed(() => (auth.usuario?.permisos || []).includes('tesoreria_gestionar'))
const TABS = [{ id: 'cajas', t: 'Cajas y bancos' }, { id: 'arqueos', t: 'Arqueos' }, { id: 'conciliacion', t: 'Conciliación bancaria' }, { id: 'cheques', t: 'Cheques' }]
const DENOMS = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10]
const ESTADOS_CH = ['cartera', 'depositado', 'endosado', 'rechazado', 'pendiente', 'debitado', 'anulado']
const CLASE_CH = { cartera: 'status-progress', depositado: 'status-done', endosado: 'status-done', rechazado: 'status-danger', pendiente: 'status-wait', debitado: 'status-done', anulado: 'status-danger' }
const COLS_LIBRO = [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Asiento', v: 'numero', tipo: 'entero' }, { t: 'Detalle', v: 'descripcion' }, { t: 'Entra', v: 'debe', tipo: 'moneda' }, { t: 'Sale', v: 'haber', tipo: 'moneda' }, { t: 'Saldo', v: 'saldo', tipo: 'moneda' }]
const COLS_ARQ = [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Caja', v: 'tesoreria' }, { t: 'Sistema', v: 'saldo_sistema', tipo: 'moneda' }, { t: 'Contado', v: 'contado', tipo: 'moneda' }, { t: 'Diferencia', v: 'diferencia', tipo: 'moneda' }, { t: 'Observaciones', v: 'observaciones' }]
const COLS_CH = [{ t: 'Tipo', v: 'tipo' }, { t: 'Número', v: 'numero' }, { t: 'Banco', v: 'banco' }, { t: 'Librador', v: 'librador' }, { t: 'Cobro/pago', v: 'fecha_pago', tipo: 'fecha' }, { t: 'Importe', v: 'importe', tipo: 'moneda' }, { t: 'Estado', v: 'estado' }]

const tab = ref(TABS.some((t) => t.id === route.query.tab) ? route.query.tab : 'cajas')
const error = ref(''); const tesorerias = ref([]); const movs = ref([]); const filtroMov = ref(''); const cuentas = ref([]); const nueva = ref(null); const mov = ref(null); const libro = ref(null)
const cajas = computed(() => tesorerias.value.filter((t) => t.tipo === 'caja')); const bancos = computed(() => tesorerias.value.filter((t) => t.tipo === 'banco'))
const cuentasMov = computed(() => cuentas.value.filter((c) => c.imputable && c.activa && !c.rol?.match(/^(deudores|proveedores|caja|banco)$/) && !tesorerias.value.some((t) => t.cuenta_id === c.id)))
const filasLibro = computed(() => (libro.value?.movimientos || []))
const aq = reactive({ tesoreria_id: null, fecha: hoyIso(), sistema: 0, cant: {}, otros: '', ajustar: false, observaciones: '' }); const arqueos = ref([])
const contado = computed(() => Math.round((DENOMS.reduce((s, d) => s + d * (Number(aq.cant[d]) || 0), 0) + (Number.isFinite(parseNumero(aq.otros)) ? parseNumero(aq.otros) : 0)) * 100) / 100)
const dif = computed(() => Math.round((contado.value - aq.sistema) * 100) / 100)
const banco = ref(null); const textoExtracto = ref(''); const previa = ref([]); const erroresExtracto = ref([]); const pendientes = ref([]); const conciliados = ref([]); const resumen = ref(null); const saldoBanco = ref('')
const candidatos = ref([]); const candidatosDe = ref(null); const registrando = ref(null); const cuentaExtracto = ref(null)
const cheques = ref([]); const chRes = ref(null); const fch = reactive({ tipo: '', estado: '', q: '' }); const depositoEn = reactive({})
let timer = null
const demorar = (fn) => { clearTimeout(timer); timer = setTimeout(fn, 300) }
const falla = (e) => { error.value = errMsg(e) }
const nuevoMov = () => ({ tipo: 'ingreso', tesoreria_id: tesorerias.value[0]?.id, tesoreria_destino_id: null, cuenta_id: null, importe: '', concepto: '', fecha: hoyIso() })

const cargarTes = async () => { tesorerias.value = await fetchJSON('/tesoreria') }
const cargarMovs = async () => { try { movs.value = await fetchJSON(`/tesoreria/movimientos${filtroMov.value ? `?tesoreria_id=${filtroMov.value}` : ''}`) } catch (e) { falla(e) } }
const crearTes = async () => { try { await fetchJSON('/tesoreria', { method: 'POST', body: JSON.stringify(nueva.value) }); nueva.value = null; toast.success('Creada.'); await cargarTes() } catch (e) { falla(e) } }
const crearMov = async () => {
  try {
    const m = mov.value
    await fetchJSON('/tesoreria/movimientos', { method: 'POST', body: JSON.stringify({ ...m, importe: parseNumero(m.importe), cuenta_id: m.tipo === 'transferencia' ? undefined : m.cuenta_id, tesoreria_destino_id: m.tipo === 'transferencia' ? m.tesoreria_destino_id : undefined }) })
    mov.value = null; error.value = ''; toast.success('Movimiento registrado.'); await cargarTes(); cargarMovs()
  } catch (e) { falla(e) }
}
const anularMov = async (m) => { const motivo = window.prompt('Motivo para anular el movimiento:'); if (!motivo) return; try { await fetchJSON(`/tesoreria/movimientos/${m.id}/anular`, { method: 'POST', body: JSON.stringify({ motivo }) }); await cargarTes(); cargarMovs() } catch (e) { falla(e) } }
const verLibro = async (id) => { try { libro.value = await fetchJSON(`/tesoreria/libro/${id}`) } catch (e) { falla(e) } }

const cargarSaldoArqueo = async () => { if (!aq.tesoreria_id) return; try { const t = await fetchJSON(`/tesoreria/libro/${aq.tesoreria_id}?hasta=${aq.fecha}`); aq.sistema = t.saldo_final } catch (e) { falla(e) } }
const cargarArqueos = async () => { try { arqueos.value = await fetchJSON('/tesoreria/arqueos') } catch (e) { falla(e) } }
const guardarArqueo = async () => {
  try {
    const a = await fetchJSON('/tesoreria/arqueos', { method: 'POST', body: JSON.stringify({ tesoreria_id: aq.tesoreria_id, fecha: aq.fecha, contado: contado.value, ajustar: aq.ajustar, observaciones: aq.observaciones, detalle: { ...aq.cant, otros: parseNumero(aq.otros) || 0 } }) })
    toast.success(a.diferencia === 0 ? 'Arqueo guardado: la caja cierra justo.' : `Arqueo guardado con una diferencia de ${plata(a.diferencia)}.`)
    aq.cant = {}; aq.otros = ''; aq.ajustar = false; aq.observaciones = ''; error.value = ''; await cargarTes(); await cargarSaldoArqueo(); cargarArqueos()
  } catch (e) { falla(e) }
}

const cargarConciliacion = async () => {
  if (!banco.value) return
  try {
    const todos = await fetchJSON(`/tesoreria/extracto/${banco.value}`)
    pendientes.value = todos.filter((e) => !e.linea_id); conciliados.value = todos.filter((e) => e.linea_id).reverse().slice(0, 100)
    await cargarResumen()
  } catch (e) { falla(e) }
}
const cargarResumen = async () => { try { resumen.value = await fetchJSON(`/tesoreria/extracto/${banco.value}/resumen${saldoBanco.value ? `?saldo_banco=${parseNumero(saldoBanco.value)}` : ''}`) } catch (e) { falla(e) } }
const leerExtracto = () => { const r = parsearExtracto(textoExtracto.value); previa.value = r.filas; erroresExtracto.value = r.errores }
const importarExtracto = async () => {
  try { const r = await fetchJSON(`/tesoreria/extracto/${banco.value}/importar`, { method: 'POST', body: JSON.stringify({ filas: previa.value }) }); toast.success(`${r.nuevos} nuevo(s), ${r.repetidos} ya estaban.`); textoExtracto.value = ''; previa.value = []; cargarConciliacion() } catch (e) { falla(e) }
}
const autoConciliar = async () => { try { const r = await fetchJSON(`/tesoreria/extracto/${banco.value}/auto`, { method: 'POST', body: JSON.stringify({}) }); toast.success(`${r.conciliados} renglón(es) conciliados, ${r.pendientes} quedan pendientes.`); cargarConciliacion() } catch (e) { falla(e) } }
const verCandidatos = async (e) => { candidatosDe.value = candidatosDe.value === e.id ? null : e.id; candidatos.value = []; if (candidatosDe.value) try { candidatos.value = await fetchJSON(`/tesoreria/extractos/${e.id}/candidatos`) } catch (x) { falla(x) } }
const conciliar = async (e, c) => { try { await fetchJSON(`/tesoreria/extractos/${e.id}/conciliar`, { method: 'POST', body: JSON.stringify({ linea_id: c.linea_id }) }); candidatosDe.value = null; cargarConciliacion() } catch (x) { falla(x) } }
const desconciliar = async (e) => { try { await fetchJSON(`/tesoreria/extractos/${e.id}/desconciliar`, { method: 'POST', body: JSON.stringify({}) }); cargarConciliacion() } catch (x) { falla(x) } }
const registrarDesdeExtracto = async (e) => { try { await fetchJSON(`/tesoreria/extractos/${e.id}/movimiento`, { method: 'POST', body: JSON.stringify({ cuenta_id: cuentaExtracto.value }) }); registrando.value = null; cuentaExtracto.value = null; toast.success('Registrado y conciliado.'); cargarConciliacion(); cargarTes() } catch (x) { falla(x) } }

const cargarCheques = async () => {
  const p = new URLSearchParams(); for (const [k, v] of Object.entries(fch)) if (v) p.set(k, v)
  try { cheques.value = await fetchJSON(`/tesoreria/cheques?${p}`); chRes.value = await fetchJSON('/tesoreria/cheques/resumen') } catch (e) { falla(e) }
}
const depositar = async (c) => { try { await fetchJSON(`/tesoreria/cheques/${c.id}/depositar`, { method: 'POST', body: JSON.stringify({ tesoreria_id: depositoEn[c.id] }) }); toast.success('Cheque depositado.'); cargarCheques() } catch (e) { falla(e) } }
const debitar = async (c) => { try { await fetchJSON(`/tesoreria/cheques/${c.id}/debitar`, { method: 'POST', body: JSON.stringify({}) }); toast.success('Cheque debitado.'); cargarCheques() } catch (e) { falla(e) } }
const rechazar = async (c) => {
  const motivo = window.prompt(`Motivo del rechazo del cheque ${c.numero} (la deuda del cliente vuelve a su cuenta):`); if (!motivo) return
  try { await fetchJSON(`/tesoreria/cheques/${c.id}/rechazar`, { method: 'POST', body: JSON.stringify({ motivo }) }); toast.success('Cheque rechazado: la deuda del cliente volvió.'); cargarCheques() } catch (e) { falla(e) }
}

const cargarTab = async () => {
  error.value = ''
  try {
    await cargarTes()
    if (!cuentas.value.length) { try { cuentas.value = await fetchJSON('/contabilidad/plan') } catch { cuentas.value = [] } }
    if (tab.value === 'cajas') cargarMovs()
    else if (tab.value === 'arqueos') { if (!aq.tesoreria_id) aq.tesoreria_id = cajas.value[0]?.id || null; await cargarSaldoArqueo(); cargarArqueos() }
    else if (tab.value === 'conciliacion') { if (!banco.value) banco.value = bancos.value[0]?.id || null; cargarConciliacion() }
    else cargarCheques()
  } catch (e) { falla(e) }
}
const irTab = (id) => { tab.value = id; router.replace({ query: { tab: id } }); cargarTab() }
onMounted(cargarTab)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.tes__tabs { display: flex; gap: 4px; margin: 12px 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.tes__tabs button { border: 0; background: transparent; padding: 8px 14px; cursor: pointer; color: var(--muted); border-bottom: 2px solid transparent; font-weight: 600; } .tes__tabs button.on { color: var(--text); border-bottom-color: var(--primary-solid, currentColor); }
.tes__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-bottom: 14px; }
.tes__barra { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; } .tes__sel { width: auto; display: inline-block; } .tes__q { max-width: 260px; }
.tes__form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; padding: 10px; background: var(--chip-bg); border-radius: 8px; } .tes__form .form-control { width: auto; min-width: 140px; }
.tes__fila { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: end; margin-bottom: 10px; } .tes__fila label { display: grid; gap: 3px; font-size: .88rem; }
.tes__den { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; margin: 10px 0; } .tes__den label { display: flex; align-items: center; gap: 6px; font-size: .88rem; } .tes__den .form-control { max-width: 90px; }
.tes__tot { font-size: 1.05rem; margin: 8px 0; } .tes__mal { color: var(--danger-solid); font-weight: 700; } .tes__chk { display: flex; gap: 8px; align-items: center; margin: 6px 0; }
.tes__acc { display: flex; gap: 10px; align-items: center; margin: 10px 0; flex-wrap: wrap; } .tes__inline { display: flex; gap: 8px; align-items: center; font-size: .88rem; } .tes__num { max-width: 150px; }
.tes__imp { margin: 8px 0; } .tes__imp textarea { margin: 6px 0; font-family: monospace; } .tes__cand { margin: 2px 6px 2px 0; } .tes__fin { white-space: nowrap; text-align: right; }
.tes__anulado { opacity: .55; } .tes__error { color: var(--danger-solid); font-size: .88rem; } .sub { font-size: .82rem; color: var(--muted); }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } h4 { margin: 16px 0 6px; }
</style>
