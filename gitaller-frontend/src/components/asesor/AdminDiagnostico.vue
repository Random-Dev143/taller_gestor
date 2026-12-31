<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Diagnóstico y mantenimiento</h3>
      <p>Estado de la base de datos, mantenimiento automático (corre solo con el taller cerrado) y qué pantallas consumen más tiempo del servidor.</p>
    </header>

    <div class="diag-acciones">
      <button type="button" class="btn btn-sm btn-secondary" :disabled="cargando" @click="cargar">{{ d ? 'Actualizar' : 'Ver diagnóstico' }}</button>
      <button v-if="d" type="button" class="btn btn-sm btn-outline" :disabled="corriendo" @click="mantener" title="Es el mismo mantenimiento que corre solo fuera del horario laboral. Puede tardar unos segundos.">
        {{ corriendo ? 'Ejecutando…' : 'Ejecutar mantenimiento ahora' }}
      </button>
      <button v-if="d" type="button" class="btn btn-sm btn-outline" @click="reiniciar">Reiniciar medición de tiempos</button>
    </div>

    <div v-if="d">
      <h4 class="subtitulo">Base de datos</h4>
      <ul class="diag-lista">
        <li>Tamaño: <strong>{{ mb(d.base.bytes) }}</strong> · registro de cambios (WAL): <strong>{{ mb(d.base.wal_bytes) }}</strong> · SQLite {{ d.base.sqlite }}</li>
        <li>Espacio libre sin usar: <strong>{{ mb(d.base.bytes_libres) }}</strong> ({{ Math.round(d.base.ratio_libre * 100) }} %). Se compacta sola cuando supera el 25 % y 20 MB.</li>
        <li>Programa: {{ d.proceso.rss_mb }} MB de memoria · encendido hace {{ horas(d.proceso.uptime_s) }}</li>
      </ul>

      <h4 class="subtitulo">Mantenimiento</h4>
      <p v-if="!d.mantenimiento.ultimas.length" class="diag-nota">Todavía no corrió: se ejecuta solo una vez por día, fuera del horario laboral de Configuración.</p>
      <div v-else class="table-wrapper">
        <table>
          <thead><tr><th>Cuándo</th><th>Tarea</th><th>Resultado</th><th>Duración</th></tr></thead>
          <tbody>
            <tr v-for="m in d.mantenimiento.ultimas" :key="m.id">
              <td>{{ m.creado_en }}</td><td>{{ nombreTarea(m.tarea) }}</td>
              <td :class="m.ok ? 'ok' : 'mal'">{{ m.ok ? (resumen(m) || 'Correcto') : 'Con error: ' + m.detalle }}</td>
              <td>{{ m.duracion_ms }} ms</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4 class="subtitulo">Tablas más grandes</h4>
      <div class="table-wrapper">
        <table>
          <thead><tr><th>Tabla</th><th>Filas</th><th>Tamaño</th></tr></thead>
          <tbody><tr v-for="t in d.tablas" :key="t.tabla"><td>{{ t.tabla }}</td><td>{{ t.filas ?? '—' }}</td><td>{{ t.bytes == null ? '—' : mb(t.bytes) }}</td></tr></tbody>
        </table>
      </div>

      <h4 class="subtitulo">Tiempo de las peticiones <small>(desde {{ new Date(d.peticiones.desde).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) }}, se reinicia al apagar el programa)</small></h4>
      <div class="table-wrapper">
        <table>
          <thead><tr><th>Petición</th><th>Veces</th><th>Promedio</th><th>p95</th><th>Máximo</th><th>Tamaño prom.</th><th>Errores</th></tr></thead>
          <tbody>
            <tr v-for="r in d.peticiones.rutas" :key="r.ruta">
              <td>{{ r.ruta }}</td><td>{{ r.cantidad }}</td><td>{{ r.promedio_ms }} ms</td><td>{{ r.p95_ms }} ms</td><td>{{ r.max_ms }} ms</td><td>{{ r.kb_promedio }} KB</td><td>{{ r.errores || '' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="diag-nota">Ordenadas por el tiempo total que le consumen al servidor. Las medidas se guardan solo en memoria y sin datos de clientes.</p>

      <template v-if="d.peticiones.lentas.length">
        <h4 class="subtitulo">Las más lentas (más de 150 ms)</h4>
        <ul class="diag-lista"><li v-for="(l, i) in d.peticiones.lentas" :key="i">{{ l.ruta }} — <strong>{{ l.ms }} ms</strong> · {{ Math.round(l.bytes / 1024) }} KB · {{ new Date(l.cuando).toLocaleTimeString('es-AR') }}</li></ul>
      </template>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const { fetchJSON } = useApi()
const toast = useToast()
const d = ref(null), cargando = ref(false), corriendo = ref(false)

const mb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round((b || 0) / 1024) + ' KB')
const horas = (s) => (s >= 86400 ? Math.floor(s / 86400) + ' d ' + Math.floor((s % 86400) / 3600) + ' h' : s >= 3600 ? Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min' : Math.floor(s / 60) + ' min')
const nombreTarea = (t) => ({ optimize: 'Optimización de consultas', quick_check: 'Chequeo de integridad', analyze: 'Análisis de estadísticas', vacuum: 'Compactación' }[t] || t)
const resumen = (m) => {
  try {
    const x = JSON.parse(m.detalle || '{}')
    if (m.tarea === 'quick_check') return 'Sin problemas'
    if (m.tarea === 'vacuum') return x.omitido ? 'No hacía falta (poco espacio libre)' : 'Base compactada'
  } catch { /* detalle de texto */ }
  return ''
}

const cargar = async () => {
  cargando.value = true
  try { d.value = await fetchJSON('/sistema/diagnostico') } catch (err) { toast.error(errMsg(err)) } finally { cargando.value = false }
}
const mantener = async () => {
  corriendo.value = true
  try {
    const r = await fetchJSON('/sistema/mantenimiento', { method: 'POST', body: JSON.stringify({}) })
    const mal = (r.hechas || []).filter(h => !h.ok)
    mal.length ? toast.error('El mantenimiento terminó con errores: ' + mal.map(h => h.error).join(' | ')) : toast.success('Mantenimiento completado')
    await cargar()
  } catch (err) { toast.error(errMsg(err)) } finally { corriendo.value = false }
}
const reiniciar = async () => {
  try { await fetchJSON('/sistema/diagnostico/reiniciar', { method: 'POST', body: JSON.stringify({}) }); await cargar() } catch (err) { toast.error(errMsg(err)) }
}
</script>

<style scoped>
.diag-acciones { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.diag-lista { margin: 4px 0 0; padding-left: 18px; font-size: .9rem; }
.diag-nota { font-size: .82rem; color: var(--text-soft); margin: 6px 0 0; }
.subtitulo { margin: 18px 0 8px; font-size: .95rem; }
.subtitulo small { font-weight: 400; color: var(--text-soft); }
.ok { color: var(--success, #15803d); } .mal { color: var(--danger, #b91c1c); }
</style>
