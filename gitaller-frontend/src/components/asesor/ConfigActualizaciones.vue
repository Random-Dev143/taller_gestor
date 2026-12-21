<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Actualizaciones</h3>
      <p>La app busca versiones nuevas sola al arrancar. Desde acá podés buscarlas y actualizar a mano.</p>
    </header>

    <p v-if="!esApp" class="hint">Las actualizaciones se instalan desde la app de escritorio de GITaller; esta pantalla se abrió desde el navegador.</p>
    <template v-else>
      <p class="act__version">Versión instalada: <strong>v{{ versionActual || '…' }}</strong></p>

      <div class="act__fila">
        <button type="button" class="btn btn-secondary" :disabled="ocupado" @click="buscar">
          {{ estado === 'buscando' ? 'Buscando…' : 'Buscar actualizaciones' }}
        </button>
        <span v-if="estado === 'al_dia'" class="act__ok">✔ Estás al día: no hay una versión más nueva.</span>
      </div>

      <div v-if="estado === 'hay' || estado === 'descargando' || estado === 'listo'" class="act__nueva">
        <p><strong>Hay una versión nueva: v{{ nueva.version }}</strong><span v-if="nueva.fecha" class="hint"> · publicada {{ nueva.fecha }}</span></p>
        <p v-if="nueva.notas" class="hint">{{ nueva.notas }}</p>
        <p v-if="estado === 'hay'" class="hint">Al instalarla, la app se cierra y vuelve a abrirse sola. Conviene que nadie esté cargando datos en ese momento.</p>
        <button v-if="estado === 'hay'" type="button" class="btn btn-primary" @click="instalar">Descargar e instalar v{{ nueva.version }}</button>
        <div v-if="estado === 'descargando'" class="act__progreso">
          <div class="act__barra"><div class="act__barra-llena" :style="{ width: (porcentaje ?? 100) + '%' }"></div></div>
          <small class="hint">Descargando{{ porcentaje !== null ? ` ${porcentaje} %` : '…' }} No cierres la aplicación.</small>
        </div>
        <p v-if="estado === 'listo'" class="act__ok">Instalada. Reiniciando…</p>
      </div>

      <p v-if="error" class="act__error">{{ error }}</p>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'

// Búsqueda e instalación manual de actualizaciones (la misma que corre sola al arrancar, ver App.vue).
const esApp = window.__TAURI_INTERNALS__ !== undefined
const versionActual = ref('')
const estado = ref('inicial')   // inicial | buscando | al_dia | hay | descargando | listo
const nueva = ref({ version: '', notas: '', fecha: '' })
const error = ref('')
const porcentaje = ref(null)
let actualizacion = null

const ocupado = computed(() => ['buscando', 'descargando', 'listo'].includes(estado.value))

const explicar = (e) => {
  const t = String(e?.message || e || '')
  if (/different key|signature/i.test(t)) return 'La actualización está firmada con otra clave y la app la rechazó por seguridad. Hay que volver a publicarla con la clave correcta.'
  if (/network|fetch|request|connect|timed? ?out|dns|tls|certificate/i.test(t)) return 'No se pudo consultar el servidor de actualizaciones. Revisá la conexión a internet y probá de nuevo.'
  if (/404|not found/i.test(t)) return 'No se encontró el archivo de actualización publicado.'
  return `No se pudo actualizar: ${t || 'error desconocido'}`
}

onMounted(async () => {
  if (!esApp) return
  try { const { getVersion } = await import('@tauri-apps/api/app'); versionActual.value = await getVersion() } catch { /* se deja vacío */ }
})

const buscar = async () => {
  error.value = ''; actualizacion = null; estado.value = 'buscando'
  try {
    const { check } = await import('@tauri-apps/plugin-updater')
    const u = await check()
    if (!u) { estado.value = 'al_dia'; return }
    actualizacion = u
    nueva.value = { version: u.version, notas: u.body || '', fecha: u.date ? String(u.date).slice(0, 10) : '' }
    estado.value = 'hay'
  } catch (e) { estado.value = 'inicial'; error.value = explicar(e) }
}

const instalar = async () => {
  if (!actualizacion) return
  error.value = ''; porcentaje.value = 0; estado.value = 'descargando'
  let total = 0, bajado = 0
  try {
    await actualizacion.downloadAndInstall((ev) => {
      if (ev.event === 'Started') { total = ev.data.contentLength || 0; porcentaje.value = total ? 0 : null }
      else if (ev.event === 'Progress') { bajado += ev.data.chunkLength; if (total) porcentaje.value = Math.min(100, Math.round((bajado / total) * 100)) }
    })
    estado.value = 'listo'
    const { relaunch } = await import('@tauri-apps/plugin-process')
    setTimeout(() => { relaunch() }, 2000)
  } catch (e) { estado.value = 'hay'; error.value = explicar(e) }
}
</script>

<style scoped>
.act__version { margin: 0 0 10px; }
.act__fila { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.act__ok { color: var(--success-solid); font-size: .9rem; font-weight: 600; }
.act__error { color: var(--danger-solid); font-size: .9rem; margin-top: 10px; }
.act__nueva { margin-top: 14px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 8px; display: grid; gap: 8px; }
.act__nueva p { margin: 0; }
.act__barra { height: 8px; background: var(--chip-bg); border-radius: 999px; overflow: hidden; }
.act__barra-llena { height: 100%; background: var(--primary); transition: width .2s; }
.hint { font-size: .82rem; color: var(--muted); }
.config-block__head { margin-bottom: 16px; }
.config-block__head h3 { margin: 0 0 4px; }
.config-block__head p { margin: 0; font-size: 0.86rem; color: var(--text-soft); }
</style>
