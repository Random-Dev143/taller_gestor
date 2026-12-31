<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Estado de la base y migraciones</h3>
      <p>Muestra si la base de datos quedó completamente actualizada después de instalar una versión nueva. Si falta algo, dice qué migración falló y por qué.</p>
    </header>

    <div class="diag-acciones">
      <button type="button" class="btn btn-sm btn-secondary" :disabled="cargando" @click="cargar">{{ e ? 'Actualizar' : 'Ver estado' }}</button>
      <button v-if="e && !e.ok" type="button" class="btn btn-sm btn-primary" :disabled="reintentando" @click="reintentar">
        {{ reintentando ? 'Reintentando…' : 'Reintentar migraciones' }}
      </button>
    </div>

    <div v-if="e">
      <p :class="['estado', e.ok ? 'ok' : 'mal']" role="status">
        {{ e.ok ? '✓ La base está al día.' : '✗ La base no está completamente actualizada.' }}
        <small>{{ e.total_aplicadas }} migraciones aplicadas<template v-if="e.version"> · programa {{ e.version }}</template></small>
      </p>

      <div v-if="e.fallida" class="aviso mal">
        <strong>Falló la migración {{ e.fallida.id }}:</strong> {{ e.fallida.mensaje }}
        <small>Las migraciones siguientes no se aplican hasta resolverlo. Pasale este texto a soporte.</small>
      </div>

      <template v-if="e.pendientes.length">
        <h4 class="subtitulo">Migraciones pendientes</h4>
        <p class="diag-nota">{{ e.pendientes.join(', ') }}</p>
      </template>

      <template v-if="e.tablas_faltantes.length">
        <h4 class="subtitulo">Tablas que faltan en la base</h4>
        <div class="table-wrapper">
          <table>
            <thead><tr><th>Tabla</th><th>La crea la migración</th></tr></thead>
            <tbody><tr v-for="t in e.tablas_faltantes" :key="t.tabla"><td>{{ t.tabla }}</td><td>{{ t.migracion }}</td></tr></tbody>
          </table>
        </div>
      </template>

      <h4 class="subtitulo">Últimas migraciones aplicadas</h4>
      <div class="table-wrapper">
        <table>
          <thead><tr><th>Migración</th><th>Aplicada</th></tr></thead>
          <tbody><tr v-for="m in e.ultimas" :key="m.id"><td>{{ m.id }}</td><td>{{ m.aplicada_en }}</td></tr></tbody>
        </table>
      </div>

      <h4 class="subtitulo">Errores internos recientes <small>(también quedan en la carpeta de datos de GITaller, archivo errores.log)</small></h4>
      <p v-if="!e.errores.length" class="diag-nota">No se registraron errores internos.</p>
      <div v-else class="table-wrapper">
        <table>
          <thead><tr><th>Cuándo</th><th>Dónde</th><th>Detalle</th></tr></thead>
          <tbody>
            <tr v-for="(x, i) in e.errores" :key="i">
              <td>{{ cuando(x.cuando) }}</td><td>{{ x.titulo }}</td><td class="detalle">{{ x.detalle }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const { fetchJSON } = useApi()
const toast = useToast()
const e = ref(null), cargando = ref(false), reintentando = ref(false)

const cuando = (iso) => { const f = new Date(iso); return isNaN(f) ? iso : f.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) }
const cargar = async () => {
  cargando.value = true
  try { e.value = await fetchJSON('/sistema/migraciones') } catch (err) { toast.error(errMsg(err)) } finally { cargando.value = false }
}
const reintentar = async () => {
  reintentando.value = true
  try {
    e.value = await fetchJSON('/sistema/migraciones/reintentar', { method: 'POST', body: JSON.stringify({}) })
    e.value.ok ? toast.success('Migraciones aplicadas: la base está al día.') : toast.error('Todavía queda algo sin actualizar: mirá el detalle.')
  } catch (err) { toast.error(errMsg(err)); await cargar() } finally { reintentando.value = false }
}
</script>

<style scoped>
.diag-acciones { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
.diag-nota { font-size: .82rem; color: var(--text-soft); margin: 6px 0 0; }
.subtitulo { margin: 18px 0 8px; font-size: .95rem; }
.subtitulo small { font-weight: 400; color: var(--text-soft); }
.estado { font-weight: 650; margin: 10px 0; }
.estado small { font-weight: 400; color: var(--text-soft); margin-left: 8px; }
.aviso { border: 1px solid currentColor; border-radius: 8px; padding: 10px 12px; font-size: .9rem; display: grid; gap: 4px; }
.aviso small { color: var(--text-soft); }
.detalle { white-space: pre-wrap; font-family: ui-monospace, monospace; font-size: .78rem; }
.ok { color: var(--success, #15803d); } .mal { color: var(--danger, #b91c1c); }
</style>
