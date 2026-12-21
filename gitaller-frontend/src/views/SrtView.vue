<template>
  <div class="sv">
    <header class="sv__cab">
      <div>
        <h1>Tiempos SRT</h1>
        <p class="sub">Operaciones con su código y tiempo en UT (1 UT = {{ minutosPorUt }} minutos). El catálogo se va completando a medida que se usan las operaciones.</p>
      </div>
      <div class="sv__acc">
        <BotonExportar titulo="Tiempos SRT" :subtitulo="q.trim() ? `Búsqueda: ${q.trim()}` : 'Catálogo completo'" :columnas="colsSrt" :obtener="obtenerTodo" />
        <button v-if="puedeGestionar" class="btn btn-outline btn-sm" @click="abrirImportar"><AppIcon name="download" /> Importar</button>
        <button v-if="puedeCargar" class="btn btn-primary btn-sm" @click="abrir(null)"><AppIcon name="plus" /> Nueva operación</button>
      </div>
    </header>

    <section class="card">
      <div class="search sv__buscar">
        <AppIcon name="search" />
        <input v-model="q" class="form-control" placeholder="Buscar por código de operación o palabra clave…" @input="alBuscar" />
      </div>
      <p v-if="!q.trim() && !filas.length" class="sub sv__hint">Escribí un código (con o sin espacios: «2954 05 104» o «295405104») o una palabra. Se muestran primero las más usadas.</p>
      <p v-else-if="!cargando && !filas.length" class="empty-state">No hay operaciones que coincidan.<template v-if="puedeCargar"> <button class="btn btn-outline btn-sm" @click="abrirDesdeBusqueda">Cargarla</button></template></p>
      <div v-else class="table-wrapper">
        <table>
          <thead><tr><th>Código</th><th>Descripción</th><th>Clase</th><th class="num">UT</th><th class="num">Tiempo</th><th class="num">Usos</th><th></th></tr></thead>
          <tbody>
            <tr v-for="o in filas" :key="o.id" :class="{ sv__baja: o.estado === 'Inactivo' }">
              <td class="cod"><strong>{{ o.codigo }}</strong></td>
              <td>{{ o.descripcion }}<div v-if="o.grupo" class="sub">{{ o.grupo }}</div></td>
              <td>{{ textoClase(o.clase_servicio) || '—' }}</td>
              <td class="num">{{ o.ut }}</td>
              <td class="num">{{ o.minutos }} min<div class="sub">{{ o.horas }} h</div></td>
              <td class="num">{{ o.usos }}</td>
              <td class="sv__acc"><button v-if="puedeGestionar" class="btn btn-ghost btn-sm" @click="abrir(o)">Editar</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Alta / edición -->
    <div v-if="edicion" class="modal-overlay" @click.self="edicion = null">
      <div class="modal-content" style="max-width: 480px;">
        <button class="close-btn" @click="edicion = null">&times;</button>
        <h2>{{ edicion.id ? 'Editar operación' : 'Nueva operación' }}</h2>
        <div class="form-group"><label>Código de operación</label><input v-model="edicion.codigo" class="form-control" placeholder="2954 05 104" /></div>
        <div class="form-group"><label>Descripción</label><input v-model="edicion.descripcion" class="form-control" /></div>
        <div class="sv__fila">
          <div class="form-group"><label>Tiempo (UT)</label><input v-model="edicion.ut" class="form-control" inputmode="decimal" /></div>
          <div class="form-group"><label>Grupo (opcional)</label><input v-model="edicion.grupo" class="form-control" /></div>
        </div>
        <div class="form-group"><label>Clase de servicio</label>
          <select v-model="edicion.clase_servicio" class="form-control">
            <option value="">Sin definir (se completa al usarla)</option>
            <option v-for="c in CLASES_SERVICIO" :key="c.valor" :value="c.valor">{{ c.texto }}</option>
          </select></div>
        <p v-if="utOk" class="sub">{{ utAMinutos(utNum, minutosPorUt) }} minutos ({{ utAHoras(utNum, minutosPorUt) }} h)</p>
        <div v-if="edicion.id" class="form-group"><label><input type="checkbox" :checked="edicion.estado === 'Inactivo'" @change="edicion.estado = $event.target.checked ? 'Inactivo' : 'Activo'" /> Operación inactiva (no aparece en el buscador)</label></div>
        <p v-if="edicion.error" class="sv__error">{{ edicion.error }}</p>
        <button class="btn btn-success w-100" :disabled="edicion.enviando" @click="guardar">Guardar</button>
      </div>
    </div>

    <!-- Importar -->
    <div v-if="imp" class="modal-overlay" @click.self="imp = null">
      <div class="modal-content modal-large">
        <button class="close-btn" @click="imp = null">&times;</button>
        <h2>Importar operaciones SRT</h2>
        <p class="sub">Pegá las filas desde Excel (o un CSV con punto y coma): <strong>código · descripción · UT</strong> y, si querés, un grupo. Las que ya existen no se modifican.</p>
        <div class="sv__pdf">
          <label class="btn btn-outline btn-sm">
            <input type="file" accept="application/pdf,.pdf" multiple hidden :disabled="imp.leyendo" @change="leerPdfs" />
            {{ imp.leyendo ? 'Leyendo…' : 'Cargar desde PDF…' }}
          </label>
          <span class="sub">Podés elegir uno o varios PDF «Tiempo de reparación estándar»: se completa la lista de abajo para que la revises antes de importar.</span>
        </div>
        <p v-if="imp.avisosPdf?.length" class="sv__error">
          <template v-for="a in imp.avisosPdf.slice(0, 6)" :key="a"> · {{ a }}</template>
        </p>
        <textarea v-model="imp.texto" rows="9" class="form-control" placeholder="2954 01 102&#9;Preparación Estación EASY&#9;2,5"></textarea>
        <p v-if="leidas.filas.length || leidas.errores.length" class="sub">
          Se van a importar <strong>{{ leidas.filas.length }}</strong> operación(es).
          <template v-if="leidas.errores.length"><span class="sv__error"> {{ leidas.errores.length }} línea(s) con problemas:</span>
            <span v-for="e in leidas.errores.slice(0, 5)" :key="e.linea" class="sv__error"> · línea {{ e.linea }}: {{ e.error }}</span></template>
        </p>
        <p v-if="imp.resultado" class="sv__ok">Listo: {{ imp.resultado.creadas }} creadas, {{ imp.resultado.existentes }} ya existían<template v-if="imp.resultado.errores.length">, {{ imp.resultado.errores.length }} con error</template>.</p>
        <p v-if="imp.error" class="sv__error">{{ imp.error }}</p>
        <button class="btn btn-success w-100" :disabled="imp.enviando || !leidas.filas.length" @click="importar">Importar {{ leidas.filas.length }} operación(es)</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { CLASES_SERVICIO, textoClase } from '../utils/clasesServicio.js'
import { ref, computed, onBeforeUnmount } from 'vue'
import { useApi } from '../composables/useApi'
import { useAuthStore } from '../stores/useAuthStore'
import { useToast, errMsg } from '../composables/useToast'
import { utAHoras, utAMinutos, parsearOperacionesSrt } from '../utils/repuestos'
import { leerLineasPdf, parsearPdfSrt } from '../utils/srtPdf'
import { useModulos } from '../composables/useModulos'
import BotonExportar from '../components/common/BotonExportar.vue'

const { fetchJSON } = useApi()
const colsSrt = [
  { t: 'Código', v: 'codigo' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Grupo', v: 'grupo' }, { t: 'Clase', v: (o) => textoClase(o.clase_servicio) },
  { t: 'UT', v: 'ut', tipo: 'numero' }, { t: 'Minutos', v: 'minutos', tipo: 'numero' }, { t: 'Horas', v: 'horas', tipo: 'numero' }, { t: 'Usos', v: 'usos', tipo: 'entero' },
  { t: 'Es servicio', v: (o) => (o.es_servicio ? 'Sí' : 'No') }, { t: 'Estado', v: 'estado' }
]
const obtenerTodo = () => fetchJSON(`/srt/buscar?todo=1&q=${encodeURIComponent(q.value.trim())}${puedeGestionar.value ? '&incluir_inactivas=true' : ''}`)
const authStore = useAuthStore()
const toast = useToast()
const { minutosPorUt } = useModulos()
const permisos = computed(() => authStore.usuario?.permisos || [])
const puedeGestionar = computed(() => permisos.value.includes('srt_gestionar'))
const puedeCargar = computed(() => permisos.value.includes('srt_cargar') || puedeGestionar.value)

const q = ref(''); const filas = ref([]); const cargando = ref(false)
let timer = null; let ultimo = 0
const buscar = async () => {
  const texto = q.value.trim()
  if (!texto) { filas.value = []; return }
  const mio = ++ultimo; cargando.value = true
  try {
    const r = await fetchJSON(`/srt/buscar?q=${encodeURIComponent(texto)}&limite=50${puedeGestionar.value ? '&incluir_inactivas=true' : ''}`)
    if (mio === ultimo) filas.value = r
  } catch (e) { toast.error(errMsg(e)) } finally { if (mio === ultimo) cargando.value = false }
}
const alBuscar = () => { clearTimeout(timer); timer = setTimeout(buscar, 250) }
onBeforeUnmount(() => clearTimeout(timer))

// ── Alta / edición ──
const edicion = ref(null)
const utNum = computed(() => Number(String(edicion.value?.ut ?? '').replace(',', '.')))
const utOk = computed(() => edicion.value && edicion.value.ut !== '' && Number.isFinite(utNum.value) && utNum.value >= 0)
const abrir = (o) => { edicion.value = o ? { ...o, clase_servicio: o.clase_servicio || '', error: '', enviando: false } : { id: null, codigo: '', descripcion: '', ut: '', grupo: '', clase_servicio: '', estado: 'Activo', error: '', enviando: false } }
const abrirDesdeBusqueda = () => {
  const t = q.value.trim(); const esCodigo = /^\d[\d\s.\-]*$/.test(t)
  abrir(null); edicion.value.codigo = esCodigo ? t : ''; edicion.value.descripcion = esCodigo ? '' : t
}
const guardar = async () => {
  const f = edicion.value; f.error = ''
  if (!f.codigo.trim() || !f.descripcion.trim()) { f.error = 'Completá el código y la descripción.'; return }
  if (!utOk.value) { f.error = 'Indicá el tiempo en UT (un número).'; return }
  f.enviando = true
  try {
    const body = { codigo: f.codigo, descripcion: f.descripcion, ut: utNum.value, grupo: f.grupo, clase_servicio: f.clase_servicio || '', ...(f.id ? { estado: f.estado } : {}) }
    const g = await fetchJSON(f.id ? `/srt/${f.id}` : '/srt', { method: f.id ? 'PUT' : 'POST', body: JSON.stringify(body) })
    toast.success(f.id ? 'Operación actualizada.' : 'Operación creada.')
    edicion.value = null
    if (f.id) { const i = filas.value.findIndex(x => x.id === g.id); if (i >= 0) filas.value[i] = g } else { q.value = g.codigo; await buscar() }
  } catch (e) { f.error = errMsg(e) } finally { f.enviando = false }
}

// ── Importar ──
const imp = ref(null)
const abrirImportar = () => { imp.value = { texto: '', resultado: null, error: '', enviando: false, leyendo: false, avisosPdf: [] } }
const leidas = computed(() => imp.value ? parsearOperacionesSrt(imp.value.texto) : { filas: [], errores: [] })
const leerPdfs = async (ev) => {
  const archivos = Array.from(ev.target.files || []); ev.target.value = ''
  if (!archivos.length) return
  imp.value.leyendo = true; imp.value.error = ''; imp.value.avisosPdf = []; imp.value.resultado = null
  const filas = []
  for (const a of archivos) {
    try {
      const r = parsearPdfSrt(await leerLineasPdf(a))
      filas.push(...r.filas)
      if (!r.filas.length) imp.value.avisosPdf.push(`${a.name}: no se encontraron operaciones (¿es el PDF de tiempos de reparación?).`)
      r.errores.forEach(e => imp.value.avisosPdf.push(`${a.name}: ${e.error}`))
    } catch (e) { imp.value.avisosPdf.push(`${a.name}: no se pudo leer el archivo.`) }
  }
  const texto = filas.map(f => [f.codigo, f.descripcion, String(f.ut), f.grupo || ''].join('\t')).join('\n')
  imp.value.texto = [imp.value.texto.trim(), texto].filter(Boolean).join('\n')
  imp.value.leyendo = false
}
const importar = async () => {
  imp.value.error = ''; imp.value.enviando = true
  try { imp.value.resultado = await fetchJSON('/srt/importar', { method: 'POST', body: JSON.stringify({ filas: leidas.value.filas }) }); imp.value.texto = ''; if (q.value.trim()) buscar() }
  catch (e) { imp.value.error = errMsg(e) } finally { imp.value.enviando = false }
}
</script>

<style scoped>
.sv { display: grid; gap: 16px; }
.sv__cab { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
.sv__cab h1 { margin: 0; font-size: 1.4rem; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 0; }
.sv__acc { display: flex; gap: 8px; justify-content: flex-end; }
.sv__buscar { margin-bottom: 12px; }
.sv__hint { padding: 12px 4px; }
.sv__fila { display: flex; gap: 10px; }
.sv__fila > .form-group { flex: 1; }
.sv__pdf { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.sv__baja td { opacity: .55; }
.sv__error { color: var(--danger-solid); font-size: .88rem; }
.sv__ok { color: var(--success-solid); font-size: .9rem; font-weight: 600; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cod { font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
