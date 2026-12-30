<template>
  <div class="flat">
    <div class="header-row">
      <span class="toolbar-spacer"></span>
      <BotonExportar titulo="Legajos" :columnas="colsExport" :filas="legajos" />
      <button class="btn btn-secondary btn-sm" @click="cargarLegajos"><AppIcon name="refresh" /> Actualizar</button>
    </div>

    <div v-if="loading" class="loading-state"><div class="spinner"></div>Cargando legajos...</div>
    <div v-else class="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>Legajo</th>
            <th>Nombre</th>
            <th>Rol</th>
            <th>Firma</th>
            <th>Ausencia</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="legajos.length === 0">
            <td colspan="6" class="empty-state">No hay legajos registrados</td>
          </tr>
          <tr v-for="l in legajos" :key="l.legajo">
            <td><strong>{{ l.legajo }}</strong></td>
            <td>{{ l.nombre }}</td>
            <td><span class="badge">{{ l.rol }}</span></td>
            <td>
              <img v-if="l.firma_path" :src="getFirmaUrl(l.firma_path)" alt="Firma" class="firma-img" />
              <span v-else class="text-muted">Sin firma</span>
            </td>
            <td>
              <template v-if="ausenciaDe(l.legajo)">
                <span class="aus-badge" :class="{ 'aus-badge--ya': ausenciaDe(l.legajo).vigente }">
                  {{ ausenciaDe(l.legajo).vigente ? `${ausenciaDe(l.legajo).motivo} hasta` : `${ausenciaDe(l.legajo).motivo} desde` }}
                  {{ corta(ausenciaDe(l.legajo).vigente ? ausenciaDe(l.legajo).hasta : ausenciaDe(l.legajo).desde) }}
                </span>
              </template>
              <span v-else class="text-muted">—</span>
            </td>
            <td>
              <button v-if="puedeAusencias && ['mecanico', 'jefe'].includes(l.rol)" class="btn btn-sm btn-secondary" @click="ausenciaDeQuien = l">Ausencia…</button>
              <button class="btn btn-sm" v-can="'legajo_gestionar'" @click="subirFirma(l.legajo)">Subir firma</button>
              <button class="btn btn-danger btn-sm" v-can="'legajo_gestionar'" @click="eliminarLegajo(l.legajo)">Eliminar</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ModalAusenciaPersonal v-if="ausenciaDeQuien" :persona="ausenciaDeQuien" @close="ausenciaDeQuien = null" @cambio="cargarAusencias" />

    <hr style="margin: 25px 0;" />

    <h3>Crear nuevo legajo</h3>
    <form @submit.prevent="crearLegajo">
      <div class="form-grid">
        <div class="form-group">
          <label>Legajo *</label>
          <input type="text" v-model="form.legajo" required placeholder="Ej: MEC01" />
        </div>
        <div class="form-group">
          <label>Nombre *</label>
          <input type="text" v-model="form.nombre" required />
        </div>
        <div class="form-group">
          <label>Rol *</label>
          <select v-model="form.rol">
            <option value="asesor">Asesor</option>
            <option value="jefe">Jefe</option>
            <option value="mecanico">Mecánico</option>
          </select>
        </div>
      </div>
      <button type="submit" class="btn" :disabled="enviando">{{ enviando ? 'Creando...' : 'Crear legajo' }}</button>
    </form>
  </div>
</template>

<script setup>
import { urlConSesion } from '../../utils/firmasUrl.js'
import { ref, onMounted } from 'vue'
import BotonExportar from '../common/BotonExportar.vue'
import ModalAusenciaPersonal from './ModalAusenciaPersonal.vue'
import { useAuthStore } from '../../stores/useAuthStore'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const { fetchJSON, API_BASE, getToken } = useApi()
const toast = useToast()

const legajos = ref([])
const ausenciaDeQuien = ref(null), ausentes = ref([])
const puedeAusencias = (useAuthStore().usuario?.permisos || []).some(p => ['ausencia_justificar', 'legajo_gestionar'].includes(p))
// Primera ausencia vigente o, si no hay, la próxima de cada persona.
const ausenciaDe = (legajo) => ausentes.value.find(a => a.legajo === legajo)
const corta = (f) => `${f.slice(8, 10)}/${f.slice(5, 7)}`
const cargarAusencias = async () => { try { ausentes.value = await fetchJSON('/legajos/ausencias') } catch (_) { ausentes.value = [] } }
const colsExport = [{ t: 'Legajo', v: 'legajo' }, { t: 'Nombre', v: 'nombre' }, { t: 'Rol', v: 'rol' }, { t: 'Firma cargada', v: (l) => (l.firma_path ? 'Sí' : 'No') }]
const loading = ref(true)
const enviando = ref(false)

const formBase = { legajo: '', nombre: '', rol: 'mecanico' }
const form = ref({ ...formBase })

// Calcula la URL absoluta para la imagen de la firma (quita el '/api' y apunta a la raíz del server)
const getFirmaUrl = (path) => urlConSesion(API_BASE.replace('/api', ''), path, localStorage.getItem('gitaller_token'))

const cargarLegajos = async () => {
  loading.value = true
  try {
    legajos.value = await fetchJSON('/legajos')
  } catch (err) {
    toast.error('Error cargando legajos: ' + errMsg(err))
  } finally {
    loading.value = false
  }
}

const crearLegajo = async () => {
  enviando.value = true
  try {
    await fetchJSON('/legajos', {
      method: 'POST',
      body: JSON.stringify(form.value)
    })
    toast.success('Legajo creado correctamente')
    form.value = { ...formBase }
    cargarLegajos()
  } catch (err) {
    toast.error('Error: ' + errMsg(err))
  } finally {
    enviando.value = false
  }
}

const eliminarLegajo = async (legajo) => {
  if (!confirm(`¿Estás seguro de eliminar el legajo ${legajo}?`)) return
  try {
    await fetchJSON(`/legajos/${legajo}`, { method: 'DELETE' })
    toast.success('Legajo eliminado')
    cargarLegajos()
  } catch (err) {
    toast.error('Error al eliminar: ' + errMsg(err))
  }
}

// Subida de imagen saltándose el fetchJSON para poder usar FormData
const subirFirma = (legajo) => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png'

  input.onchange = async () => {
    const file = input.files[0]
    if (!file) return

    const formData = new FormData()
    formData.append('firma', file)

    try {
      const response = await fetch(`${API_BASE}/legajos/${legajo}/firma`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${getToken()}` },
        body: formData
      })
      if (!response.ok) throw new Error('Error al subir la firma')
      toast.success('Firma actualizada')
      cargarLegajos()
    } catch (err) {
      toast.error(err.message)
    }
  }

  input.click()
}

onMounted(() => { cargarLegajos(); cargarAusencias() })
</script>

<style scoped>
.header-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; }
.header-row h2 { margin: 0; }
.aus-badge { display: inline-block; padding: 2px 9px; border-radius: 10px; background: rgba(59, 130, 246, .18); color: var(--primary, #2563eb); font-size: .78rem; font-weight: 600; }
.aus-badge--ya { background: #14b8a6; color: #fff; }
.firma-img { max-height: 40px; border-radius: 4px; border: 1px solid var(--border-soft); }
.text-muted { color: var(--muted); font-style: italic; font-size: 0.85rem; }
</style>