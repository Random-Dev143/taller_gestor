<template>
  <div class="au">
    <header class="au__cab">
      <div>
        <h1>Auditoría y cumplimiento</h1>
        <p class="sub">Quién cambió qué y cuándo, con la causa. La bitácora no se puede modificar ni borrar, y se puede comprobar en cualquier momento.</p>
      </div>
      <BotonExportar v-if="tab === 'bitacora' && filas.length" titulo="Bitácora de cambios" :subtitulo="subtituloFiltro" :columnas="columnasBitacora" :obtener="obtenerTodo" />
    </header>

    <nav class="au__tabs" role="tablist">
      <button v-for="t in tabsVisibles" :key="t.id" role="tab" :aria-selected="tab === t.id" :class="{ on: tab === t.id }" @click="tab = t.id">{{ t.texto }}</button>
    </nav>

    <!-- ═══ Bitácora ═══ -->
    <section v-if="tab === 'bitacora'">
      <form class="au__filtros" @submit.prevent="buscar(1)">
        <label>OT<input v-model.trim="f.ot" placeholder="Número de OT" /></label>
        <label>Persona<input v-model.trim="f.usuario" placeholder="Nombre o legajo" /></label>
        <label>Desde<input type="date" v-model="f.desde" /></label>
        <label>Hasta<input type="date" v-model="f.hasta" /></label>
        <label>Texto<input v-model.trim="f.q" placeholder="Causa o ruta" /></label>
        <button class="btn btn-primary btn-sm" type="submit">Buscar</button>
        <button class="btn btn-secondary btn-sm" type="button" @click="limpiar">Limpiar</button>
      </form>
      <div v-if="cargando" class="loading-state"><div class="spinner"></div>Cargando…</div>
      <p v-else-if="!filas.length" class="empty-state">No hay registros con ese filtro.</p>
      <div v-else class="au__tabla">
        <table class="tabla">
          <thead><tr><th>Fecha</th><th>Persona</th><th>Qué</th><th>Sobre</th><th>Causa</th><th></th></tr></thead>
          <tbody>
            <template v-for="r in filas" :key="r.id">
              <tr>
                <td class="nw">{{ fecha(r.creado_en) }}</td>
                <td>{{ r.usuario || '—' }}<small v-if="r.legajo"> · {{ r.legajo }}</small></td>
                <td>{{ accionLegible(r.accion) }}</td>
                <td>{{ r.entidad }} <b>{{ r.entidad_id }}</b></td>
                <td>{{ r.causa || '—' }}</td>
                <td><button class="btn btn-secondary btn-sm" @click="abierta = abierta === r.id ? null : r.id">{{ abierta === r.id ? 'Ocultar' : 'Detalle' }}</button></td>
              </tr>
              <tr v-if="abierta === r.id" class="au__det">
                <td colspan="6">
                  <p class="meta">Registro n.º {{ r.id }} · {{ r.ruta }} · {{ r.canal }} · IP {{ r.ip || '—' }}</p>
                  <ul v-if="cambios(r).length" class="au__cambios">
                    <li v-for="c in cambios(r)" :key="c.campo"><b>{{ c.campo }}</b>: <span class="antes">{{ c.antes }}</span> → <span class="despues">{{ c.despues }}</span></li>
                  </ul>
                  <p v-else class="meta">Sin diferencias de campos para mostrar.</p>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
        <PaginationBar v-if="total > porPagina" :page="pagina" :total-pages="Math.ceil(total / porPagina)" :total="total" @cambiar-pagina="buscar" />
      </div>
    </section>

    <!-- ═══ Integridad ═══ -->
    <section v-if="tab === 'integridad'" class="au__panel">
      <p>La verificación recorre toda la bitácora y comprueba que ninguna fila fue cambiada, borrada ni intercalada.</p>
      <button class="btn btn-primary" :disabled="verificando" @click="verificar">{{ verificando ? 'Verificando…' : 'Verificar la bitácora ahora' }}</button>
      <div v-if="resultado" :class="['au__res', resultado.ok ? 'ok' : 'mal']" role="status">
        <template v-if="resultado.ok">Bitácora íntegra: {{ resultado.total }} registros verificados, {{ resultado.anclas }} anclas coinciden.</template>
        <template v-else>Se detectó una alteración en el registro n.º {{ resultado.primera_rota.id }}: {{ resultado.primera_rota.motivo }}</template>
      </div>
      <h3>Anclas</h3>
      <p class="meta">Cada día cerrado se guarda el sello de su último registro. Descargá el archivo y guardalo fuera de esta PC (correo, otra PC, papel): así se detecta aunque alguien recorte el final de la bitácora.</p>
      <a class="btn btn-secondary" :href="urlAnclas" @click.prevent="descargarAnclas">Descargar anclas (.txt)</a>
      <p v-if="cabeza" class="meta">Estado actual: registro {{ cabeza.ultimo_id }} · sello {{ cabeza.hash.slice(0, 16) }}…</p>
    </section>

    <!-- ═══ Sellos y habilitaciones ═══ -->
    <section v-if="tab === 'sellos'" class="au__panel">
      <div class="au__bloque">
        <h3>Buscar una OT</h3>
        <form class="au__linea" @submit.prevent="cargarSello">
          <input v-model.trim="otSello" placeholder="Número de OT" />
          <button class="btn btn-primary btn-sm" type="submit">Ver estado</button>
        </form>
        <div v-if="sello">
          <p v-if="sello.sello" class="ok-txt">Sellada el {{ fecha(sello.sello.sellada_en) }} por {{ sello.sello.sellada_por }}.</p>
          <p v-else>La OT no está sellada.
            <button v-if="puede('os_sellar')" class="btn btn-primary btn-sm" @click="sellar">Sellar la OT</button>
          </p>
          <div v-if="sello.sello && !sello.habilitacion">
            <label class="au__bloque-l">Causa para modificar la OT sellada
              <textarea v-model="causaHab" rows="2" maxlength="300" placeholder="Qué hay que corregir y por qué"></textarea>
            </label>
            <button class="btn btn-secondary btn-sm" @click="pedirHab">Pedir habilitación</button>
          </div>
          <p v-if="sello.habilitacion" class="ok-txt">Habilitada hasta las {{ hora(sello.habilitacion.vence_en) }}: {{ sello.habilitacion.causa }}</p>
        </div>
      </div>
      <div class="au__bloque">
        <h3>Habilitaciones</h3>
        <p v-if="!habs.length" class="empty-state">No hay habilitaciones.</p>
        <table v-else class="tabla">
          <thead><tr><th>OT</th><th>Causa</th><th>Pidió</th><th>Aprobaciones</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            <tr v-for="h in habs" :key="h.id">
              <td>{{ h.ot }}</td><td>{{ h.causa }}</td><td>{{ h.solicitante }}</td>
              <td>{{ h.aprobador_1 || '—' }} / {{ h.aprobador_2 || '—' }}</td>
              <td>{{ h.estado }}<small v-if="h.estado === 'habilitada'"> hasta {{ hora(h.vence_en) }}</small></td>
              <td class="nw">
                <template v-if="h.estado === 'pendiente'">
                  <button v-if="puede('os_habilitar_a') || puede('os_habilitar_b')" class="btn btn-primary btn-sm" @click="aprobando = h">Aprobar</button>
                  <button class="btn btn-secondary btn-sm" @click="rechazar(h)">Rechazar</button>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="aprobando" class="modal-overlay" @click.self="aprobando = null">
        <div class="modal-content" style="max-width: 400px;">
          <h2>Aprobar habilitación</h2>
          <p class="meta">OT {{ aprobando.ot }}: {{ aprobando.causa }}</p>
          <label class="au__bloque-l">Tu contraseña<input type="password" v-model="claveAprobar" autocomplete="current-password" @keyup.enter="aprobar" /></label>
          <div class="au__linea" style="justify-content:flex-end">
            <button class="btn btn-secondary" @click="aprobando = null">Cancelar</button>
            <button class="btn btn-primary" @click="aprobar">Aprobar</button>
          </div>
        </div>
      </div>
    </section>

    <!-- ═══ Ajustes ═══ -->
    <section v-if="tab === 'ajustes'" class="au__panel">
      <div class="au__bloque">
        <label class="au__check"><input type="checkbox" v-model="cfg.causa" /> Pedir causa para modificar una OT ya controlada</label>
        <label class="au__check"><input type="checkbox" v-model="cfg.estricta" /> Identidad estricta: todos los usuarios deben estar vinculados a un legajo para registrar tareas</label>
        <label class="au__bloque-l">Bloquear la pantalla tras (minutos sin actividad, 0 = nunca)<input type="number" min="0" max="240" v-model.number="cfg.bloqueo" /></label>
        <label class="au__bloque-l">Vigencia de una habilitación (minutos)<input type="number" min="1" max="1440" v-model.number="cfg.minutos" /></label>
        <label class="au__bloque-l">Modificaciones que permite cada habilitación<input type="number" min="1" max="50" v-model.number="cfg.usos" /></label>
        <button class="btn btn-primary" @click="guardarCfg">Guardar ajustes</button>
      </div>
      <div class="au__bloque">
        <h3>Técnicos sin usuario propio</h3>
        <p class="meta">Mientras un técnico entre con un usuario compartido, la bitácora no puede saber quién fue. Creá su usuario y vinculá su legajo en Usuarios y accesos.</p>
        <p v-if="!sinUsuario.length" class="ok-txt">Todos los técnicos tienen usuario.</p>
        <ul v-else class="au__cambios"><li v-for="t in sinUsuario" :key="t.legajo">{{ t.legajo }} · {{ t.nombre }}</li></ul>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useApi } from '../composables/useApi'
import { useToast, errMsg } from '../composables/useToast'
import { useAuthStore } from '../stores/useAuthStore'
import BotonExportar from '../components/common/BotonExportar.vue'
import PaginationBar from '../components/common/PaginationBar.vue'

const { fetchJSON, API_BASE, getToken } = useApi()
const toast = useToast()
const auth = useAuthStore()
const route = useRoute()
const permisos = computed(() => auth.usuario?.permisos || [])
const puede = (p) => permisos.value.includes(p)

const TABS = [
  { id: 'bitacora', texto: 'Bitácora', ok: () => puede('auditoria_ver') },
  { id: 'integridad', texto: 'Integridad', ok: () => puede('auditoria_verificar') },
  { id: 'sellos', texto: 'Sellos y habilitaciones', ok: () => puede('os_sellar') || puede('os_habilitar_a') || puede('os_habilitar_b') || puede('auditoria_ver') },
  { id: 'ajustes', texto: 'Ajustes', ok: () => puede('rol_gestionar') || puede('auditoria_verificar') }
]
const tabsVisibles = computed(() => TABS.filter((t) => t.ok()))
const tab = ref('bitacora')

// ── Bitácora ──
const f = reactive({ ot: '', usuario: '', desde: '', hasta: '', q: '' })
const filas = ref([]); const total = ref(0); const pagina = ref(1); const porPagina = 50
const cargando = ref(false); const abierta = ref(null)

const params = (pg, pp) => {
  const p = new URLSearchParams({ pagina: pg, por_pagina: pp })
  if (f.ot) { p.set('entidad', 'orden'); p.set('entidad_id', f.ot) }
  for (const k of ['usuario', 'desde', 'hasta', 'q']) if (f[k]) p.set(k, f[k])
  return p
}
const buscar = async (pg = 1) => {
  cargando.value = true; pagina.value = pg
  try {
    const r = await fetchJSON(`/cumplimiento/auditoria/bitacora?${params(pg, porPagina)}`)
    filas.value = r.filas; total.value = r.total
  } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false }
}
const limpiar = () => { Object.keys(f).forEach((k) => { f[k] = '' }); buscar(1) }
const obtenerTodo = async () => {
  const out = []
  for (let pg = 1; pg <= 50; pg++) {
    const r = await fetchJSON(`/cumplimiento/auditoria/bitacora?${params(pg, 1000)}`)
    out.push(...r.filas)
    if (out.length >= r.total) break
  }
  return out
}
const subtituloFiltro = computed(() => Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · '))
const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'medium' }) : '—')
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', timeStyle: 'short' }) : '—')
const columnasBitacora = [
  { t: 'N.º', v: 'id', tipo: 'entero' }, { t: 'Fecha', v: 'creado_en', tipo: 'fecha' }, { t: 'Persona', v: 'usuario' }, { t: 'Legajo', v: 'legajo' },
  { t: 'Acción', v: (r) => accionLegible(r.accion) }, { t: 'Entidad', v: 'entidad' }, { t: 'Identificador', v: 'entidad_id' }, { t: 'Causa', v: 'causa' }, { t: 'IP', v: 'ip' }
]
const ACCIONES = { PUT: 'Modificó', POST: 'Creó / ejecutó', DELETE: 'Eliminó', PATCH: 'Modificó', SELLAR: 'Selló', VERIFICAR: 'Verificó la bitácora', CONFIG: 'Cambió un ajuste',
  HABILITACION_PEDIDA: 'Pidió habilitación', HABILITACION_APROBACION: 'Aprobó habilitación (1 de 2)', HABILITACION_OTORGADA: 'Habilitación otorgada', HABILITACION_RECHAZADA: 'Rechazó habilitación', HABILITACION_CLAVE_INCORRECTA: 'Clave incorrecta al aprobar' }
const accionLegible = (a) => { const [m, ...ruta] = String(a).split(' '); return ACCIONES[a] || (ACCIONES[m] ? `${ACCIONES[m]} ${ruta.join(' ')}` : a) }

const plano = (o, pre = '', out = {}) => {
  if (o == null) return out
  for (const [k, v] of Object.entries(o)) {
    const c = pre ? `${pre}.${k}` : k
    if (Array.isArray(v)) { out[c] = JSON.stringify(v) } else if (v && typeof v === 'object') plano(v, c, out); else out[c] = v
  }
  return out
}
const cambios = (r) => {
  const a = plano(r.antes), d = plano(r.despues), res = []
  for (const k of new Set([...Object.keys(a), ...Object.keys(d)])) {
    if (JSON.stringify(a[k]) !== JSON.stringify(d[k])) res.push({ campo: k, antes: a[k] === undefined ? '—' : String(a[k]).slice(0, 200), despues: d[k] === undefined ? '—' : String(d[k]).slice(0, 200) })
  }
  return res.slice(0, 60)
}

// ── Integridad ──
const resultado = ref(null); const verificando = ref(false); const cabeza = ref(null)
const urlAnclas = `${API_BASE}/cumplimiento/auditoria/anclas.txt`
const verificar = async () => {
  verificando.value = true
  try { resultado.value = await fetchJSON('/cumplimiento/auditoria/verificar') } catch (e) { toast.error(errMsg(e)) } finally { verificando.value = false }
}
const descargarAnclas = async () => {
  try {
    const res = await fetch(urlAnclas, { headers: { Authorization: `Bearer ${getToken()}` } })
    if (!res.ok) throw new Error('No se pudo descargar')
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a'); a.href = url; a.download = 'anclas-bitacora.txt'; a.click(); URL.revokeObjectURL(url)
  } catch (e) { toast.error(errMsg(e)) }
}
const cargarCabeza = async () => { try { cabeza.value = (await fetchJSON('/cumplimiento/auditoria/anclas')).cabeza } catch (_) { /* sin permiso */ } }

// ── Sellos ──
const otSello = ref(''); const sello = ref(null); const habs = ref([]); const causaHab = ref(''); const aprobando = ref(null); const claveAprobar = ref('')
const cargarHabs = async () => { try { habs.value = await fetchJSON('/cumplimiento/habilitaciones') } catch (_) { habs.value = [] } }
const cargarSello = async () => {
  if (!otSello.value) return
  try { sello.value = await fetchJSON(`/cumplimiento/os/${encodeURIComponent(otSello.value)}/sello`) } catch (e) { toast.error(errMsg(e)) }
}
const post = (ruta, body) => fetchJSON(ruta, { method: 'POST', body: JSON.stringify(body || {}) })
const sellar = async () => { try { await post(`/cumplimiento/os/${encodeURIComponent(otSello.value)}/sellar`); toast.success('OT sellada.'); await cargarSello() } catch (e) { toast.error(errMsg(e)) } }
const pedirHab = async () => {
  try { await post(`/cumplimiento/os/${encodeURIComponent(otSello.value)}/habilitaciones`, { causa: causaHab.value }); causaHab.value = ''; toast.success('Habilitación pedida: faltan dos aprobaciones.'); await Promise.all([cargarSello(), cargarHabs()]) } catch (e) { toast.error(errMsg(e)) }
}
const aprobar = async () => {
  try {
    const r = await post(`/cumplimiento/habilitaciones/${aprobando.value.id}/aprobar`, { password: claveAprobar.value })
    toast.success(r.estado === 'habilitada' ? 'Habilitación otorgada.' : 'Aprobación registrada: falta la segunda persona.')
    aprobando.value = null; claveAprobar.value = ''
    await Promise.all([cargarHabs(), otSello.value ? cargarSello() : null])
  } catch (e) { toast.error(errMsg(e)) }
}
const rechazar = async (h) => { try { await post(`/cumplimiento/habilitaciones/${h.id}/rechazar`); await cargarHabs() } catch (e) { toast.error(errMsg(e)) } }

// ── Ajustes ──
const cfg = reactive({ causa: true, estricta: false, bloqueo: 0, minutos: 30, usos: 1 }); const sinUsuario = ref([])
const cargarCfg = async () => {
  try {
    const c = await fetchJSON('/cumplimiento/config')
    Object.assign(cfg, { causa: c.causa_obligatoria_cerradas === '1', estricta: c.identidad_estricta === '1', bloqueo: +c.bloqueo_inactividad_min || 0, minutos: +c.habilitacion_minutos || 30, usos: +c.habilitacion_usos || 1 })
    sinUsuario.value = await fetchJSON('/cumplimiento/identidad/sin-usuario')
  } catch (_) { /* sin permiso */ }
}
const guardarCfg = async () => {
  try {
    await fetchJSON('/cumplimiento/config', { method: 'PUT', body: JSON.stringify({ causa_obligatoria_cerradas: cfg.causa ? 1 : 0, identidad_estricta: cfg.estricta ? 1 : 0, bloqueo_inactividad_min: cfg.bloqueo || 0, habilitacion_minutos: cfg.minutos || 30, habilitacion_usos: cfg.usos || 1 }) })
    toast.success('Ajustes guardados.')
  } catch (e) { toast.error(errMsg(e)) }
}

watch(tab, (t) => {
  if (t === 'integridad') cargarCabeza()
  if (t === 'sellos') cargarHabs()
  if (t === 'ajustes') cargarCfg()
})
onMounted(() => {
  if (!tabsVisibles.value.find((t) => t.id === 'bitacora')) tab.value = tabsVisibles.value[0]?.id || 'sellos'
  if (route.query.ot) { f.ot = String(route.query.ot); otSello.value = f.ot }
  if (route.query.ot && tab.value === 'sellos') cargarSello()
  if (tab.value === 'bitacora') buscar(1)
  if (tab.value !== 'bitacora') tab.value = tab.value // dispara carga por watch si cambió
})
</script>

<style scoped>
.au__cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 14px; }
.au__cab h1 { margin: 0; }
.sub, .meta { color: var(--muted); font-size: 0.9rem; margin: 4px 0; }
.au__tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border); margin-bottom: 16px; flex-wrap: wrap; }
.au__tabs button { background: none; border: 0; padding: 10px 14px; cursor: pointer; color: var(--muted); border-bottom: 2px solid transparent; font: inherit; }
.au__tabs button.on { color: var(--primary-text); border-bottom-color: var(--primary); font-weight: 600; }
.au__filtros { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; margin-bottom: 14px; }
.au__filtros label, .au__bloque-l { display: flex; flex-direction: column; gap: 4px; font-size: 0.82rem; color: var(--muted); }
.au__filtros input, .au__bloque-l input, .au__bloque-l textarea, .au__linea input { padding: 7px 9px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface, transparent); color: inherit; font: inherit; }
.au__tabla { overflow-x: auto; }
.tabla { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
.tabla th, .tabla td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
.nw { white-space: nowrap; }
.au__det td { background: var(--surface-2, rgba(127,127,127,.08)); }
.au__cambios { margin: 6px 0 0; padding-left: 18px; font-size: 0.85rem; }
.antes { color: var(--danger, #b3261e); text-decoration: line-through; }
.despues { color: var(--success, #1b7f3b); }
.au__panel { display: flex; flex-direction: column; gap: 16px; align-items: flex-start; max-width: 880px; }
.au__bloque { width: 100%; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.au__linea { display: flex; gap: 8px; align-items: center; }
.au__check { display: flex; gap: 8px; align-items: center; }
.au__res { padding: 10px 14px; border-radius: 8px; font-weight: 600; }
.au__res.ok { background: rgba(27,127,59,.12); color: var(--success, #1b7f3b); }
.au__res.mal { background: rgba(179,38,30,.12); color: var(--danger, #b3261e); }
.ok-txt { color: var(--success, #1b7f3b); }
</style>
