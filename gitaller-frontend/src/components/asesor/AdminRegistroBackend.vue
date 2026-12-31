<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Registro del backend</h3>
      <p>Lo que el servidor va anotando en el disco: arranques, caídas, errores, pedidos lentos y los cortes de conexión que ven los equipos. Sirve para entender qué pasó cuando aparece «no se pudo conectar con el servidor». Se conservan 30 días.</p>
    </header>

    <div class="diag-acciones">
      <button type="button" class="btn btn-sm btn-secondary" :disabled="cargando" @click="cargarTodo">{{ r ? 'Actualizar' : 'Ver registro' }}</button>
      <label v-if="r" class="rb__auto"><input type="checkbox" v-model="auto" /> Actualizar solo cada 5 s</label>
    </div>

    <div v-if="r">
      <div v-if="r.arranque_previo" class="rb__aviso">
        El arranque anterior no registró un cierre normal. Último latido: <strong>{{ hora(r.arranque_previo.ultimo_latido) }}</strong>.
        Pudo ser una caída, un corte de luz o que la app se cerró a la fuerza.<span v-if="r.arranque_previo.fatal"> Error fatal: {{ r.arranque_previo.fatal }}</span>
      </div>

      <ul class="diag-lista">
        <li>Backend versión <strong>{{ r.version || '—' }}</strong>, encendido desde <strong>{{ hora(r.inicio) }}</strong> (hace {{ duracion(r.uptime_seg) }})</li>
        <li>Memoria del backend: <strong>{{ r.memoria_mb }} MB</strong> · memoria libre de la PC: {{ r.ram_libre_mb }} de {{ r.ram_total_mb }} MB · base de datos {{ r.base_mb }} MB (WAL {{ r.wal_mb }} MB)</li>
        <li>Hoy: <strong :class="r.errores_hoy ? 'mal' : 'ok'">{{ r.errores_hoy }} errores</strong> · {{ r.advertencias_hoy }} advertencias</li>
        <li>Arranques del backend en los últimos días: <span v-for="(n, d) in r.arranques" :key="d" class="rb__chip" :class="{ 'rb__chip--mal': n > 2 }">{{ corta(d) }}: {{ n }}</span></li>
        <li class="diag-nota">Archivos en: {{ r.carpeta_logs }}</li>
      </ul>

      <h4 class="subtitulo">Registros</h4>
      <div class="rb__filtros">
        <label>Día <select v-model="f.dia" @change="cargarRegistros"><option v-for="d in r.dias_disponibles" :key="d" :value="d">{{ corta(d) }}</option></select></label>
        <label>Nivel <select v-model="f.nivel" @change="cargarRegistros"><option value="">Todos</option><option value="warn">Advertencias y errores</option><option value="error">Solo errores</option></select></label>
        <label>Origen <select v-model="f.origen" @change="cargarRegistros"><option value="">Todos</option><option value="backend">Backend</option><option value="http">Pedidos</option><option value="sistema">Sistema</option><option value="cliente">Cortes de equipos</option></select></label>
        <label class="rb__buscar">Buscar <input v-model="f.q" placeholder="texto del mensaje" @keyup.enter="cargarRegistros" /></label>
        <button type="button" class="btn btn-sm btn-secondary" @click="cargarRegistros">Filtrar</button>
        <button type="button" class="btn btn-sm btn-outline" @click="descargar">Descargar el día</button>
      </div>
      <p class="diag-nota">{{ lista.total }} registros{{ lista.total > lista.registros.length ? ` (se muestran los últimos ${lista.registros.length})` : '' }}, el más nuevo arriba.</p>
      <div class="rb__lista">
        <div v-for="(x, i) in lista.registros" :key="i" class="rb__fila" :class="'rb__fila--' + x.n">
          <span class="rb__t">{{ x.t.slice(11, 19) }}</span><span class="rb__n">{{ nivelTxt(x.n) }}</span><span class="rb__o">{{ x.o }}</span><span class="rb__m">{{ x.m }}</span>
        </div>
        <p v-if="!lista.registros.length" class="diag-nota">No hay registros con ese filtro.</p>
      </div>

      <h4 class="subtitulo">Cortes de conexión vistos desde este equipo</h4>
      <p v-if="!cortes.length" class="diag-nota">Este equipo no registró cortes.</p>
      <div v-else class="table-wrapper">
        <table>
          <thead><tr><th>Cuándo</th><th>Duración</th><th>Motivo</th><th>Pantalla</th></tr></thead>
          <tbody><tr v-for="(c, i) in cortes" :key="i"><td>{{ hora(c.desde) }}</td><td>{{ textoDuracion(c.segundos) }}</td><td>{{ c.motivo }}</td><td>{{ c.pantalla }}</td></tr></tbody>
        </table>
      </div>
      <p class="diag-nota">Si el corte es muy corto y el backend no dejó ningún error en esas horas, suele ser la red, el Wi-Fi o la PC suspendiéndose. Si coincide con un arranque, el backend se reinició.</p>
    </div>
  </section>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { leerCortes, textoDuracion } from '../../utils/cortesConexion'

const { fetchJSON, API_BASE, getToken } = useApi()
const toast = useToast()
const r = ref(null)
const lista = ref({ total: 0, registros: [] })
const cortes = ref([])
const cargando = ref(false)
const auto = ref(false)
const f = ref({ dia: '', nivel: '', origen: '', q: '' })
let reloj = null

const hora = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'medium' }) : '—')
const corta = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const duracion = (s) => textoDuracion(s)
const nivelTxt = (n) => ({ info: 'Info', warn: 'Aviso', error: 'Error' }[n] || n)

const cargarRegistros = async () => {
  const q = new URLSearchParams(Object.entries(f.value).filter(([, v]) => v)).toString()
  try { lista.value = await fetchJSON(`/registro-backend/registros?limite=400${q ? '&' + q : ''}`) } catch (e) { toast.error(errMsg(e)) }
}
const cargarTodo = async () => {
  cargando.value = true
  try {
    r.value = await fetchJSON('/registro-backend/resumen')
    if (!f.value.dia) f.value.dia = r.value.dias_disponibles[0] || ''
    cortes.value = leerCortes()
    await cargarRegistros()
  } catch (e) { toast.error(errMsg(e)) } finally { cargando.value = false }
}
const descargar = async () => {
  try {
    const res = await fetch(`${API_BASE}/registro-backend/descargar?dia=${f.value.dia}`, { headers: { Authorization: `Bearer ${getToken()}` } })
    if (!res.ok) throw new Error('No se pudo descargar')
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a'); a.href = url; a.download = `registro-backend-${f.value.dia}.txt`; a.click(); URL.revokeObjectURL(url)
  } catch (e) { toast.error(errMsg(e)) }
}
watch(auto, (v) => { clearInterval(reloj); reloj = v ? setInterval(() => { cargarTodo() }, 5000) : null })
onBeforeUnmount(() => clearInterval(reloj))
onMounted(() => { cortes.value = leerCortes() })
</script>

<style scoped>
.diag-acciones { display: flex; gap: 12px; flex-wrap: wrap; margin: 8px 0; align-items: center; }
.diag-lista { margin: 4px 0 0; padding-left: 18px; font-size: .9rem; }
.diag-nota { font-size: .82rem; color: var(--text-soft); margin: 6px 0 0; }
.rb__auto { font-size: .85rem; display: flex; gap: 6px; align-items: center; }
.rb__aviso { background: rgba(250, 204, 21, .14); border-radius: 6px; padding: 8px 12px; font-size: .88rem; margin: 6px 0 10px; }
.rb__chip { display: inline-block; background: rgba(148, 163, 184, .15); border-radius: 10px; padding: 1px 8px; margin-right: 6px; font-size: .8rem; }
.rb__chip--mal { background: rgba(248, 113, 113, .2); }
.rb__filtros { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; font-size: .82rem; }
.rb__filtros label { display: flex; flex-direction: column; gap: 2px; }
.rb__buscar { flex: 1; min-width: 160px; }
.rb__lista { max-height: 420px; overflow: auto; border: 1px solid rgba(148, 163, 184, .25); border-radius: 6px; margin-top: 6px; font-family: ui-monospace, Consolas, monospace; font-size: .76rem; }
.rb__fila { display: grid; grid-template-columns: 62px 46px 58px 1fr; gap: 8px; padding: 3px 8px; border-bottom: 1px solid rgba(148, 163, 184, .12); }
.rb__fila--error { background: rgba(248, 113, 113, .12); }
.rb__fila--warn { background: rgba(250, 204, 21, .08); }
.rb__m { white-space: pre-wrap; word-break: break-word; }
.ok { color: #4ade80; } .mal { color: #f87171; }
</style>
