<template>
  <div class="pres">
    <header class="pres__cab">
      <div>
        <h2>Presupuestos</h2>
        <p class="sub">Para clientes que piden presupuesto sin tener turno. Todos los importes son sin IVA.</p>
      </div>
      <button v-can="'turno_gestionar'" class="btn btn-primary" @click="nuevo">+ Nuevo presupuesto</button>
    </header>

    <div class="pres__chips">
      <button v-for="e in FILTROS" :key="e.v" class="chip" :class="{ 'chip--on': filtro === e.v }" @click="filtro = e.v">
        {{ e.t }}<span v-if="e.v && resumen[e.v]" class="chip__n">{{ resumen[e.v].n }}</span>
      </button>
      <input v-model="q" class="form-control pres__q" placeholder="Buscar cliente, patente, N.º o descripción…" @input="cargarDebounce" />
    </div>

    <p v-if="cargando" class="sub">Cargando…</p>
    <p v-else-if="!lista.length" class="empty-state">No hay presupuestos {{ filtro || q ? 'con ese filtro' : 'cargados todavía' }}.</p>
    <div v-else class="table-responsive">
      <table class="tabla">
        <thead><tr><th>N.º</th><th>Fecha</th><th>Cliente</th><th>Unidad</th><th>Descripción</th><th class="r">Total sin IVA</th><th>Estado</th></tr></thead>
        <tbody>
          <tr v-for="p in lista" :key="p.id" class="pres__fila" @click="abrir(p.id)">
            <td class="num"><strong>{{ p.codigo }}</strong></td>
            <td>{{ fechaAr(p.fecha) }}</td>
            <td>{{ p.cliente }}</td>
            <td>{{ p.patente }} <span class="sub">{{ p.unidad }}</span></td>
            <td class="pres__desc">{{ p.descripcion }}</td>
            <td class="r num">{{ peso(p.monto_total) }}</td>
            <td><span class="est" :class="`est--${p.estado}`">{{ ETIQUETA[p.estado] }}</span><span v-if="p.vencido" class="est est--venc" title="Pasó la fecha de validez">Vencido</span><span v-if="p.turno_codigo" class="sub"> · {{ p.turno_codigo }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Alta / edición -->
    <div v-if="form" class="modal-overlay" @click.self="form = null">
      <div class="modal-content pres__modal">
        <button class="close-btn" @click="form = null">&times;</button>
        <h2>{{ form.id ? `Editar presupuesto ${form.codigo}` : 'Nuevo presupuesto' }}</h2>
        <form @submit.prevent="guardar">
          <div class="grid">
            <div class="campo g2 busca">
              <label for="p-cliente">Cliente * <small class="sub">(escribí el nombre, CUIT o patente para buscar; si no existe se crea)</small></label>
              <input id="p-cliente" v-model="form.cliente" class="form-control" required autocomplete="off" @input="buscarCliente(form.cliente)" @blur="cerrarSugeridos" />
              <ul v-if="sugeridos.length" class="busca__lista">
                <li v-for="c in sugeridos" :key="c.id" class="busca__item">
                  <button type="button" class="busca__cli" @mousedown.prevent="elegirCliente(c)"><strong>{{ c.nombre }}</strong><span v-if="c.cuit" class="sub"> · CUIT {{ c.cuit }}</span></button>
                  <button v-for="u in c.unidades" :key="u.patente" type="button" class="busca__uni" @mousedown.prevent="elegirCliente(c, u)">{{ u.patente }} · {{ u.unidad }}</button>
                </li>
              </ul>
            </div>
            <label class="campo">CUIT<input v-model="form.cuit" class="form-control" /></label>
            <label class="campo g2">Domicilio<input v-model="form.domicilio" class="form-control" /></label>
            <label class="campo">Contacto<input v-model="form.contacto_nombre" class="form-control" /></label>
            <label class="campo">Teléfono<input v-model="form.telefono" class="form-control" /></label>
            <label class="campo">Correo<input v-model="form.correo" class="form-control" type="email" /></label>
            <label class="campo">Unidad<input v-model="form.unidad" class="form-control" placeholder="IVECO TECTOR" /></label>
            <label class="campo">Dominio (patente)<input v-model="form.patente" class="form-control" autocomplete="off" @input="buscarCliente(form.patente)" @blur="cerrarSugeridos" /></label>
            <label class="campo">Chasis<input v-model="form.chasis" class="form-control" /></label>
            <label class="campo">OT asociada <small class="sub">(opcional: el PDF se guarda solo en el legajo de la unidad)</small><input v-model="form.ot" class="form-control" autocomplete="off" inputmode="numeric" placeholder="N.º de la OT ya abierta" /></label>
            <label class="campo g3">Descripción del trabajo<input v-model="form.descripcion" class="form-control" placeholder="SUSTITUCIÓN DE COMPRESOR" /></label>
            <label class="campo">Fecha<input v-model="form.fecha" class="form-control" type="date" required /></label>
            <label class="campo">Válido hasta<input v-model="form.valido_hasta" class="form-control" type="date" /></label>
            <label class="campo">Cond. de venta
              <select v-model="form.cond_venta" class="form-control"><option value="contado">Contado</option><option value="cta_cte">Cuenta corriente</option></select>
            </label>
            <label class="campo">Ing. Brutos<input v-model="form.ing_brutos" class="form-control" /></label>
            <label class="campo">Cómo lo pidió<input v-model="form.medio" class="form-control" placeholder="teléfono, mail, mostrador…" /></label>
          </div>

          <h4 class="pres__sub">Renglones</h4>
          <div class="items">
            <div class="items__cab"><span>Tipo</span><span>Cant.</span><span>Detalle</span><span>P. unitario $</span><span class="r">Importe</span><span></span></div>
            <div v-for="(it, i) in form.items" :key="i" class="items__fila">
              <select v-model="it.tipo" class="form-control" :aria-label="`Tipo del renglón ${i + 1}`">
                <option value="repuesto">Repuesto</option><option value="mano_obra">Mano de obra</option><option value="cargo_directo">Cargo directo</option>
              </select>
              <input v-model="it.cantidad" class="form-control" inputmode="decimal" :aria-label="`Cantidad del renglón ${i + 1}`" />
              <input v-model="it.detalle" class="form-control" :class="{ 'items__cat': it.catalogo_id }" :title="it.catalogo_id ? 'Pieza del catálogo' : ''" :aria-label="`Detalle del renglón ${i + 1}`" />
              <input v-model="it.precio_unitario" class="form-control" inputmode="decimal" :aria-label="`Precio unitario del renglón ${i + 1}`" />
              <span class="r num">{{ peso(importe(it)) }}</span>
              <button type="button" class="btn btn-ghost btn-sm" :aria-label="`Quitar renglón ${i + 1}`" @click="form.items.splice(i, 1)" :disabled="form.items.length === 1">✕</button>
            </div>
          </div>
          <div class="items__pie">
            <PiezaBuscador url="/presupuestos/piezas" placeholder="Agregar repuesto del catálogo (código o nombre)…" class="items__buscador" @elegir="agregarPieza" />
            <button type="button" class="btn btn-ghost btn-sm" @click="agregarItem">+ Agregar renglón</button>
          </div>

          <label class="campo">Nota (sale en el PDF)<textarea v-model="form.nota" class="form-control" rows="2" :placeholder="NOTA_POR_DEFECTO"></textarea></label>

          <div class="totales">
            <span>Mano de obra <strong>{{ peso(tot.mano_obra) }}</strong></span>
            <span>Repuestos <strong>{{ peso(tot.repuesto) }}</strong></span>
            <span>Cargos directos <strong>{{ peso(tot.cargo_directo) }}</strong></span>
            <span class="totales__t">Total sin IVA <strong>{{ peso(tot.total) }}</strong></span>
          </div>
          <p v-if="error" class="error">{{ error }}</p>
          <button class="btn btn-primary w-100" :disabled="enviando">{{ form.id ? 'Guardar cambios' : 'Cargar presupuesto' }}</button>
        </form>
      </div>
    </div>

    <!-- Detalle -->
    <div v-if="det" class="modal-overlay" @click.self="det = null">
      <div class="modal-content pres__modal">
        <button class="close-btn" @click="det = null">&times;</button>
        <h2>Presupuesto {{ det.codigo }} <span class="est" :class="`est--${det.estado}`">{{ ETIQUETA[det.estado] }}</span><span v-if="det.vencido" class="est est--venc">Vencido</span></h2>
        <p class="sub">{{ det.cliente }}<template v-if="det.cuit"> · CUIT {{ det.cuit }}</template><template v-if="det.patente || det.unidad"> · {{ det.patente }} {{ det.unidad }}</template> · {{ fechaAr(det.fecha) }} (válido hasta {{ fechaAr(det.valido_hasta) }})</p>
        <p v-if="det.descripcion"><strong>{{ det.descripcion }}</strong></p>
        <table class="tabla">
          <thead><tr><th>Cant.</th><th>Detalle</th><th>Tipo</th><th class="r">P. unit.</th><th class="r">Importe</th></tr></thead>
          <tbody>
            <tr v-for="i in det.items" :key="i.id"><td class="num">{{ i.cantidad }}</td><td>{{ i.detalle }}<small v-if="i.cargo_id" class="sub"> · pasado a la OT</small></td><td class="sub">{{ TIPO[i.tipo] }}</td><td class="r num">{{ peso(i.precio_unitario) }}</td><td class="r num">{{ peso(i.importe) }}</td></tr>
          </tbody>
        </table>
        <div class="totales">
          <span>Mano de obra <strong>{{ peso(det.monto_mano_obra) }}</strong></span>
          <span>Repuestos <strong>{{ peso(det.monto_repuestos) }}</strong></span>
          <span>Cargos directos <strong>{{ peso(det.monto_cargos_directos) }}</strong></span>
          <span class="totales__t">Total sin IVA <strong>{{ peso(det.monto_total) }}</strong></span>
        </div>
        <p v-if="det.monto_aprobado != null && det.estado === 'aprobado_parcial'" class="sub">Aprobado por el cliente: <strong>{{ peso(det.monto_aprobado) }}</strong> sin IVA.</p>
        <p v-if="det.motivo_cierre" class="sub">Motivo: {{ det.motivo_cierre }}</p>
        <p v-if="det.ot" class="sub">OT: <strong>{{ det.ot }}</strong> · <template v-if="det.documento_id">PDF guardado en el legajo de la unidad ✓</template><template v-else>el PDF todavía no está en el legajo</template></p>
        <p v-if="det.turno_codigo" class="sub">Turno: <router-link :to="`/turnos?turno=${det.turno_id}`">{{ det.turno_codigo }}</router-link></p>
        <p v-if="det.versiones.length > 1" class="sub">Versiones:
          <a v-for="v in det.versiones" :key="v.id" href="#" class="ver" :class="{ 'ver--on': v.id === det.id }" @click.prevent="abrir(v.id)">v{{ v.version }}</a>
        </p>

        <div class="acciones">
          <button class="btn btn-ghost" @click="pdf">Ver / descargar PDF</button>
          <template v-if="puede">
            <button v-if="!CERRADOS.includes(det.estado)" class="btn btn-ghost" @click="editar">Editar</button>
            <button v-if="det.estado === 'solicitado'" class="btn btn-primary" @click="cambiar({ estado: 'enviado' })">Marcar como enviado</button>
            <template v-if="['solicitado', 'enviado'].includes(det.estado)">
              <button class="btn btn-success" @click="aprobar">Aprobó</button>
              <button class="btn btn-ghost" @click="parcial">Aprobó una parte…</button>
              <button class="btn btn-danger" @click="cerrar('rechazado')">Rechazó…</button>
            </template>
            <button v-if="det.estado !== 'anulado'" class="btn btn-ghost" @click="botonLegajo">{{ det.documento_id ? 'Actualizar PDF en el legajo' : det.ot ? 'Guardar PDF en el legajo' : 'Asociar a una OT…' }}</button>
            <button v-if="det.versiones[det.versiones.length - 1].id === det.id && det.estado !== 'anulado'" class="btn btn-ghost" @click="version">Nueva versión</button>
            <button v-if="['aprobado', 'aprobado_parcial'].includes(det.estado) && det.items.some(i => i.tipo === 'repuesto' && !i.cargo_id)" class="btn btn-secondary" @click="pasarAOt">Pasar repuestos a la OT</button>
            <button v-if="['aprobado', 'aprobado_parcial'].includes(det.estado) && !det.turno_id" class="btn btn-success" @click="turno = { fecha_hora: '', horas_estimadas: '' }">Generar turno…</button>
            <button v-if="!['anulado', 'aprobado', 'aprobado_parcial'].includes(det.estado)" class="btn btn-ghost" @click="cerrar('anulado')">Anular…</button>
          </template>
        </div>

        <form v-if="accion" class="accion" @submit.prevent="confirmarAccion">
          <label v-if="accion.tipo === 'parcial'" class="campo">Monto aprobado (sin IVA)<input v-model="accion.monto" class="form-control" inputmode="decimal" required /></label>
          <label v-else-if="!['aprobar', 'ot'].includes(accion.tipo)" class="campo">Motivo<input v-model="accion.motivo" class="form-control" required /></label>
          <label v-if="['aprobar', 'parcial', 'ot'].includes(accion.tipo)" class="campo">OT <small class="sub">{{ accion.tipo === 'ot' ? '(se guarda el PDF en el legajo de la unidad)' : '(opcional: si la indicás, el PDF queda guardado en su legajo)' }}</small><input v-model="accion.ot" class="form-control" autocomplete="off" inputmode="numeric" placeholder="N.º de la OT ya abierta" :required="accion.tipo === 'ot'" /></label>
          <button class="btn btn-primary">Confirmar</button>
        </form>
        <form v-if="turno" class="accion" @submit.prevent="generarTurno">
          <label class="campo">Fecha y hora del turno<input v-model="turno.fecha_hora" type="datetime-local" class="form-control" required /></label>
          <label class="campo">Horas estimadas<input v-model="turno.horas_estimadas" class="form-control" inputmode="decimal" /></label>
          <button class="btn btn-success">Crear turno</button>
        </form>
        <p v-if="error" class="error">{{ error }}</p>

        <details class="hist"><summary>Historial</summary>
          <ul><li v-for="e in det.eventos" :key="e.id"><span class="sub">{{ e.ts }} · {{ e.usuario }}</span> {{ e.detalle }}</li></ul>
        </details>
      </div>
    </div>
  </div>
</template>

<script setup>
import { parseNumero } from '../utils/numeros.js'
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../composables/useApi'
import { useAuthStore } from '../stores/useAuthStore'
import { useConfigStore } from '../stores/useConfigStore'
import { useToast, errMsg } from '../composables/useToast'
import { usePdfOutput } from '../composables/usePdfOutput'
import PiezaBuscador from '../components/finanzas/PiezaBuscador.vue'
import { generarPresupuestoPdf, peso, fechaAr, NOTA_POR_DEFECTO } from '../utils/presupuestoPdf'

const { fetchJSON, API_BASE, getToken } = useApi()
const auth = useAuthStore()
const config = useConfigStore()
const toast = useToast()
const { previsualizarPDF } = usePdfOutput()

const ETIQUETA = { solicitado: 'Solicitado', enviado: 'Enviado', aprobado: 'Aprobado', aprobado_parcial: 'Aprobado parcial', rechazado: 'Rechazado', anulado: 'Anulado' }
const TIPO = { repuesto: 'Repuesto', mano_obra: 'Mano de obra', cargo_directo: 'Cargo directo' }
const CERRADOS = ['aprobado', 'aprobado_parcial', 'rechazado', 'anulado']
const FILTROS = [{ v: '', t: 'Todos' }, { v: 'solicitado', t: 'Solicitados' }, { v: 'enviado', t: 'Enviados' }, { v: 'aprobado', t: 'Aprobados' }, { v: 'aprobado_parcial', t: 'Parciales' }, { v: 'rechazado', t: 'Rechazados' }]

const lista = ref([]), resumen = ref({}), cargando = ref(true), filtro = ref(''), q = ref('')
const form = ref(null), det = ref(null), accion = ref(null), turno = ref(null), error = ref(''), enviando = ref(false)
const puede = computed(() => (auth.usuario?.permisos || []).includes('turno_gestionar'))

const num = (v) => parseNumero(v) || 0
const importe = (it) => Math.round(num(it.cantidad) * num(it.precio_unitario) * 100) / 100
const tot = computed(() => {
  const t = { repuesto: 0, mano_obra: 0, cargo_directo: 0 }
  for (const it of form.value?.items || []) t[it.tipo] += importe(it)
  return { ...t, total: t.repuesto + t.mano_obra + t.cargo_directo }
})

const cargar = async () => {
  cargando.value = true
  try {
    const qs = new URLSearchParams(); if (filtro.value) qs.set('estado', filtro.value); if (q.value.trim()) qs.set('q', q.value.trim())
    const [l, r] = await Promise.all([fetchJSON(`/presupuestos?${qs}`), fetchJSON('/presupuestos/resumen')])
    lista.value = l; resumen.value = r
  } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false }
}
let t = null
const cargarDebounce = () => { clearTimeout(t); t = setTimeout(cargar, 250) }

const sugeridos = ref([])
let tb = null
const buscarCliente = (texto) => {
  clearTimeout(tb)
  if (String(texto || '').trim().length < 2) { sugeridos.value = []; return }
  tb = setTimeout(async () => { try { sugeridos.value = await fetchJSON(`/presupuestos/clientes/buscar?q=${encodeURIComponent(texto)}`) } catch { sugeridos.value = [] } }, 250)
}
const cerrarSugeridos = () => { clearTimeout(tb); setTimeout(() => { sugeridos.value = [] }, 150) }
const elegirCliente = (c, u = null) => {
  const f = form.value
  Object.assign(f, { cliente: c.nombre, cuit: c.cuit || f.cuit, telefono: c.telefono || f.telefono, correo: c.correo || f.correo, domicilio: c.domicilio || f.domicilio, contacto_nombre: c.contacto_nombre || f.contacto_nombre, ing_brutos: c.ing_brutos || f.ing_brutos, cond_venta: c.cond_venta || f.cond_venta })
  // Con unidad elegida, mandan el contacto, teléfono y correo de esa unidad (ya completados por el servidor).
  if (u) Object.assign(f, { patente: u.patente, unidad: u.unidad || f.unidad, chasis: u.chasis || f.chasis, contacto_nombre: u.contacto_nombre || f.contacto_nombre, telefono: u.telefono || f.telefono, correo: u.correo || f.correo })
  sugeridos.value = []
}

const hoy = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
const itemVacio = () => ({ tipo: 'repuesto', cantidad: '1', detalle: '', precio_unitario: '' })
const agregarItem = () => form.value.items.push(itemVacio())
const agregarPieza = (p) => {
  const hueco = form.value.items.findIndex(it => it.tipo === 'repuesto' && !it.catalogo_id && !it.detalle.trim() && !it.precio_unitario)
  const fila = { tipo: 'repuesto', cantidad: '1', detalle: `${p.np} ${p.descripcion}`, precio_unitario: String(p.precio_venta_actual), catalogo_id: p.id }
  if (hueco >= 0) form.value.items.splice(hueco, 1, fila); else form.value.items.push(fila)
}
const nuevo = () => { error.value = ''; form.value = { cliente: '', cuit: '', domicilio: '', contacto_nombre: '', telefono: '', correo: '', unidad: '', patente: '', chasis: '', descripcion: '', fecha: hoy(), valido_hasta: '', cond_venta: 'contado', ing_brutos: '', medio: '', nota: '', ot: '', items: [itemVacio()] } }
const editar = () => { error.value = ''; form.value = { ...det.value, items: det.value.items.map(i => ({ tipo: i.tipo, cantidad: String(i.cantidad), detalle: i.detalle, precio_unitario: String(i.precio_unitario), catalogo_id: i.catalogo_id || null })) }; det.value = null }

const guardar = async () => {
  error.value = ''; enviando.value = true
  try {
    const body = { ...form.value, items: form.value.items.filter(i => i.detalle.trim() || i.precio_unitario).map(i => ({ ...i, cantidad: num(i.cantidad), precio_unitario: num(i.precio_unitario) })) }
    const r = form.value.id
      ? await fetchJSON(`/presupuestos/${form.value.id}`, { method: 'PUT', body: JSON.stringify(body) })
      : await fetchJSON('/presupuestos', { method: 'POST', body: JSON.stringify(body) })
    toast.success(form.value.id ? 'Presupuesto actualizado.' : `Presupuesto ${r.codigo} cargado.${r.cliente_creado ? ' Se creó el cliente nuevo.' : ''}`)
    const conOt = String(body.ot || '').trim()
    form.value = null; await cargar(); await abrir(r.id)
    if (conOt && puedeLegajo.value) await asociarALegajo(conOt, { enSilencio: true })
  } catch (e) { error.value = errMsg(e) } finally { enviando.value = false }
}

const abrir = async (id) => { error.value = ''; accion.value = null; turno.value = null; try { det.value = await fetchJSON(`/presupuestos/${id}`) } catch (e) { toast.error(errMsg(e)) } }
const cambiar = async (body) => {
  error.value = ''
  try { await fetchJSON(`/presupuestos/${det.value.id}/estado`, { method: 'POST', body: JSON.stringify(body) }); accion.value = null; await abrir(det.value.id); await cargar(); return true }
  catch (e) { error.value = errMsg(e); return false }
}
const parcial = () => { accion.value = { tipo: 'parcial', monto: '' } }
const cerrar = (estado) => { accion.value = { tipo: estado, motivo: '' } }
const aprobar = () => { accion.value = { tipo: 'aprobar', ot: det.value.ot || det.value.turno_ot || '' } }
const confirmarAccion = async () => {
  const a = accion.value
  if (a.tipo === 'ot') return asociarALegajo(a.ot)
  const ot = (a.ot || '').trim()
  const ok = a.tipo === 'parcial' ? await cambiar({ estado: 'aprobado_parcial', monto_aprobado: num(a.monto) })
    : a.tipo === 'aprobar' ? await cambiar({ estado: 'aprobado' })
    : await cambiar({ estado: a.tipo, motivo: a.motivo })
  // Si ya estaba asociado con su PDF en el legajo, el servidor solo actualizó su estado: no se vuelve a subir otra copia.
  if (ok && ot && !(ot === det.value.ot && det.value.documento_id)) await asociarALegajo(ot, { enSilencio: true })
}
const botonLegajo = () => { det.value.ot ? asociarALegajo(det.value.ot) : (accion.value = { tipo: 'ot', ot: det.value.turno_ot || '' }) }

// Asocia el presupuesto a la OT y guarda el PDF (armado acá, con el estado actual) en el legajo, sin descargar ni subir nada a mano.
const puedeLegajo = computed(() => (auth.usuario?.permisos || []).includes('ot_documento_subir'))
const asociarALegajo = async (ot, { enSilencio = false } = {}) => {
  const n = String(ot || '').trim()
  if (!n) return false
  error.value = ''
  try {
    const fd = new FormData()
    fd.append('ot', n)
    if (puedeLegajo.value) fd.append('archivo', await generarPresupuestoPdf(det.value, { taller: config.config.nombre_taller, localidad: config.config.direccion }), `Presupuesto ${det.value.codigo}.pdf`)
    const res = await fetch(`${API_BASE}/presupuestos/${det.value.id}/legajo`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'No se pudo guardar en el legajo')
    toast.success(puedeLegajo.value ? `Presupuesto asociado a la OT ${data.ot} y PDF guardado en el legajo.` : `Presupuesto asociado a la OT ${data.ot} (sin permiso para guardar el PDF en el legajo).`)
    accion.value = null; await abrir(det.value.id); return true
  } catch (e) {
    const m = `${enSilencio ? 'El presupuesto quedó guardado, pero no se pudo guardar el PDF en el legajo: ' : ''}${errMsg(e)}`
    error.value = m; toast.error(m); return false
  }
}
const version = async () => {
  try { const r = await fetchJSON(`/presupuestos/${det.value.id}/version`, { method: 'POST' }); toast.success(`Versión ${r.codigo} creada.`); await cargar(); await abrir(r.id) }
  catch (e) { error.value = errMsg(e) }
}
const pasarAOt = async () => {
  let ot = det.value.turno_ot || ''
  if (!ot) { ot = (window.prompt('¿En qué OT? Escribí el número de la OT ya abierta:') || '').trim(); if (!ot) return }
  try {
    const r = await fetchJSON(`/presupuestos/${det.value.id}/pasar-a-ot`, { method: 'POST', body: JSON.stringify({ ot }) })
    toast.success(`${r.pasados.length} repuesto(s) pasado(s) a la OT ${r.ot}.`); await abrir(det.value.id)
  } catch (e) { error.value = errMsg(e) }
}
const generarTurno = async () => {
  try {
    const r = await fetchJSON(`/presupuestos/${det.value.id}/turno`, { method: 'POST', body: JSON.stringify({ fecha_hora: turno.value.fecha_hora, horas_estimadas: num(turno.value.horas_estimadas) }) })
    toast.success('Turno generado.'); turno.value = null; await abrir(det.value.id); await cargar(); return r
  } catch (e) { error.value = errMsg(e) }
}
const pdf = async () => {
  try { const blob = await generarPresupuestoPdf(det.value, { taller: config.config.nombre_taller, localidad: config.config.direccion }); await previsualizarPDF(blob, `Presupuesto ${det.value.codigo}.pdf`) }
  catch (e) { toast.error(errMsg(e)) }
}

onMounted(cargar)
</script>

<style scoped>
.pres__cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.pres__cab h2 { margin: 0; }
.pres__chips { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
.chip { border: 1px solid var(--border-soft); background: var(--chip-bg); color: inherit; border-radius: 999px; padding: 4px 12px; cursor: pointer; font-size: .85rem; }
.chip--on { background: var(--primary); color: #fff; border-color: var(--primary); }
.chip__n { margin-left: 6px; font-weight: 700; }
.pres__q { max-width: 320px; margin-left: auto; }
.pres__fila { cursor: pointer; }
.pres__desc { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.r { text-align: right; }
.est { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: .78rem; font-weight: 600; background: var(--chip-bg); margin-left: 6px; }
.est--solicitado { background: var(--status-warn-bg); color: var(--status-warn-text); }
.est--aprobado, .est--aprobado_parcial { background: var(--status-done-bg); color: var(--status-done-text); }
.est--venc { background: var(--status-warn-bg); color: var(--status-warn-text); }
.pres__modal { max-width: 860px; width: 96%; max-height: 92vh; overflow-y: auto; }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 12px; }
.g2 { grid-column: span 2; } .g3 { grid-column: span 3; }
.campo { display: flex; flex-direction: column; gap: 3px; font-size: .85rem; margin-bottom: 6px; }
.busca { position: relative; }
.busca__lista { position: absolute; top: 100%; left: 0; right: 0; z-index: 20; margin: 2px 0 0; padding: 4px; list-style: none; background: var(--surface, #fff); border: 1px solid var(--border-soft); border-radius: 8px; box-shadow: 0 6px 18px rgba(0,0,0,.18); max-height: 260px; overflow-y: auto; }
.busca__item { padding: 4px; border-bottom: 1px solid var(--border-soft); }
.busca__item:last-child { border-bottom: 0; }
.busca__cli, .busca__uni { display: block; width: 100%; text-align: left; background: none; border: 0; color: inherit; cursor: pointer; padding: 4px 6px; border-radius: 6px; font: inherit; }
.busca__uni { padding-left: 22px; font-size: .85rem; color: var(--muted); }
.busca__cli:hover, .busca__uni:hover { background: var(--chip-bg); }
.pres__sub { margin: 14px 0 6px; }
.items__cab, .items__fila { display: grid; grid-template-columns: 130px 70px 1fr 120px 110px 34px; gap: 6px; align-items: center; margin-bottom: 4px; }
.items__cab { font-size: .75rem; color: var(--muted); }
.items__pie { display: flex; gap: 8px; align-items: center; margin-top: 4px; } .items__buscador { flex: 1; }
.items__cat { border-left: 3px solid var(--primary-solid, #2563eb); }
.totales { display: flex; gap: 16px; flex-wrap: wrap; justify-content: flex-end; margin: 12px 0; font-size: .9rem; }
.totales__t { font-size: 1.05rem; }
.acciones { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0; }
.accion { display: flex; gap: 8px; align-items: flex-end; margin: 8px 0; flex-wrap: wrap; }
.ver { margin-right: 8px; } .ver--on { font-weight: 700; }
.hist ul { padding-left: 18px; font-size: .85rem; }
.error { color: var(--danger, #c0392b); }
@media (max-width: 720px) { .grid { grid-template-columns: 1fr; } .g2, .g3 { grid-column: auto; } .items__cab { display: none; } .items__fila { grid-template-columns: 1fr 1fr; } }
</style>
