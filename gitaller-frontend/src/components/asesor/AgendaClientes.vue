<template>
  <div class="flat">
    <div class="header-row">
      <span class="toolbar-spacer"></span>
      <div class="search">
        <AppIcon name="search" />
        <input type="text" v-model="busqueda" placeholder="Buscar por patente, cliente o unidad" class="form-control" aria-label="Buscar en la agenda" />
      </div>
      <BotonExportar titulo="Clientes y unidades" :subtitulo="busqueda.trim() ? `Búsqueda: ${busqueda.trim()}` : ''" :columnas="colsExport" :obtener="obtenerExport" />
      <button class="btn btn-secondary btn-sm" @click="cargarAgenda"><AppIcon name="refresh" /> Actualizar</button>
      <button class="btn btn-outline btn-sm" v-can="'agenda_importar'" @click="mostrarImportar = true"><AppIcon name="download" /> Importar planillas</button>
    </div>

    <div v-if="loading" class="loading-state"><div class="spinner"></div>Cargando agenda...</div>
    <div v-else class="agenda-list" style="max-height: 550px; overflow-y: auto; padding-right: 5px;">
      <div v-if="clientesFiltrados.length === 0" class="empty-state">No se encontraron resultados.</div>
      
      <div v-for="grupo in clientesFiltrados" :key="grupo.id" class="client-group">
        <div class="client-header" @click="toggleExpand(grupo.id)">
          <div class="client-title">
            <span class="expand-icon"><AppIcon :name="expandedClients.has(grupo.id) ? 'chevron-down' : 'chevron-right'" /></span>
            <span class="client-name">{{ grupo.nombre }}</span>
            <span class="badge-sm">{{ grupo.unidades.length }} unidad{{ grupo.unidades.length !== 1 ? 'es' : '' }}</span>
          </div>
        </div>
        
        <div v-show="expandedClients.has(grupo.id)" class="client-body table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Patente</th>
                <th>Unidad</th>
                <th>Contacto Principal</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="u in grupo.unidades" :key="u.id">
                <td>
                  <div v-if="editandoId === u.id" class="edit-group">
                    <label class="edit-label">Patente:</label>
                    <input v-model="editForm.patente" class="edit-input" style="text-transform: uppercase;" autocomplete="off" />
                    <small v-if="patenteCambio(u)" class="aviso-patente">Se actualizará en todas las OT de esta unidad.</small>
                  </div>
                  <strong v-else>{{ u.patente }}</strong>
                </td>
                <td>
                  <div v-if="editandoId === u.id" class="edit-group">
                    <label class="edit-label">Cliente (Transferir):</label>
                    <input v-model="editForm.cliente" class="edit-input mb-1" />
                    <label class="edit-label">CUIT (del cliente):</label>
                    <input v-model="editForm.cuit" placeholder="30-12345678-9" class="edit-input mb-1" />
                    <label class="edit-label">Domicilio (del cliente):</label>
                    <input v-model="editForm.domicilio" class="edit-input mb-1" />
                    <label class="edit-label">Ing. Brutos (del cliente):</label>
                    <input v-model="editForm.ing_brutos" class="edit-input mb-1" />
                    <label class="edit-label">Condición de venta:</label>
                    <select v-model="editForm.cond_venta" class="edit-input mb-1"><option value="">—</option><option value="contado">Contado</option><option value="cta_cte">Cuenta corriente</option></select>
                    <label class="edit-label">Unidad:</label>
                    <input v-model="editForm.unidad" class="edit-input mb-1" />
                    <label class="edit-label">Chasis:</label>
                    <input v-model="editForm.chasis" class="edit-input" />
                  </div>
                  <div v-else>
                    <div :title="$unidadCompleta(u.unidad)">{{ $modelo(u.unidad) }}</div>
                    <div class="text-muted dato-sec" v-if="u.chasis">Chasis: {{ u.chasis }}</div>
                    <div class="text-muted dato-sec" v-if="u.cliente_cuit">CUIT: {{ u.cliente_cuit }}</div>
                    <div class="text-muted dato-sec" v-if="u.cliente_domicilio">Domicilio: {{ u.cliente_domicilio }}</div>
                  </div>
                </td>
                <td>
                  <template v-if="editandoId === u.id">
                    <input v-model="editForm.contacto_nombre" placeholder="Nombre" class="edit-input mb-1" />
                    <input v-model="editForm.contacto_apellido" placeholder="Apellido" class="edit-input mb-1" />
                    <input v-model="editForm.telefono" placeholder="Teléfono" class="edit-input mb-1" />
                    <input v-model="editForm.correo" placeholder="Correo" class="edit-input" />
                  </template>
                  <template v-else>
                    <strong>{{ u.contacto_nombre }} {{ u.contacto_apellido }}</strong>
                    <div v-if="u.telefono"><AppIcon name="phone" /> {{ u.telefono }}</div>
                    <div v-if="u.correo"><AppIcon name="mail" /> {{ u.correo }}</div>
                  </template>
                </td>
                <td style="white-space: nowrap; vertical-align: top;">
                  <template v-if="editandoId === u.id">
                    <button class="btn btn-success btn-sm mb-1 w-100" v-can="'agenda_gestionar'" @click="confirmarEdicion(u)">Guardar</button>
                    <button class="btn btn-secondary btn-sm w-100" @click="cancelarEdicion">Cancelar</button>
                  </template>
                  <template v-else>
                    <button class="btn btn-sm" v-can="'agenda_gestionar'" @click="iniciarEdicion(u)">Editar</button>
                    <router-link class="btn btn-outline btn-sm" v-can="'agenda_ver'" :to="`/unidades/${encodeURIComponent(u.patente)}`"><AppIcon name="folder" /> Legajo</router-link>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <details class="agregar">
      <summary><AppIcon name="plus" /> Agregar cliente o unidad manualmente</summary>
    <form @submit.prevent="enviarNuevoCliente">
      <div class="form-grid">
        <div class="form-group"><label>Patente *</label><input type="text" v-model="form.patente" required /></div>
        <div class="form-group"><label>Cliente *</label><input type="text" v-model="form.cliente" required /></div>
        <div class="form-group"><label>Unidad *</label><input type="text" v-model="form.unidad" required /></div>
        <div class="form-group"><label>CUIT del cliente</label><input type="text" v-model="form.cuit" placeholder="30-12345678-9" /></div>
        <div class="form-group"><label>Domicilio del cliente</label><input type="text" v-model="form.domicilio" /></div>
        <div class="form-group"><label>Ing. Brutos</label><input type="text" v-model="form.ing_brutos" /></div>
        <div class="form-group"><label>Condición de venta</label><select v-model="form.cond_venta"><option value="">—</option><option value="contado">Contado</option><option value="cta_cte">Cuenta corriente</option></select></div>
        <div class="form-group"><label>Chasis</label><input type="text" v-model="form.chasis" /></div>
        <div class="form-group"><label>Nombre del Contacto</label><input type="text" v-model="form.contacto_nombre" /></div>
        <div class="form-group"><label>Apellido del Contacto</label><input type="text" v-model="form.contacto_apellido" /></div>
        <div class="form-group"><label>Teléfono</label><input type="text" v-model="form.telefono" /></div>
        <div class="form-group"><label>Correo Electrónico</label><input type="email" v-model="form.correo" /></div>
      </div>
      <button type="submit" class="btn btn-success" v-can="'agenda_gestionar'" :disabled="enviando">Guardar en agenda</button>
    </form>
    </details>

    <ImportarPlanillasModal v-if="mostrarImportar" @close="mostrarImportar = false" @cambios="cargarAgenda" />

  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useAgenda } from '../../composables/useAgenda'
import ImportarPlanillasModal from './ImportarPlanillasModal.vue'
import BotonExportar from '../common/BotonExportar.vue'

const { unidadesRaw, loading, busqueda, pagina, totalClientes, POR_PAGINA, cargarAgenda, obtenerTodo, crearCliente, guardarEdicion } = useAgenda()

const mostrarImportar = ref(false)

const enviando = ref(false)
const form = ref({ patente: '', cliente: '', unidad: '', telefono: '', correo: '', contacto_nombre: '', contacto_apellido: '', cuit: '', chasis: '', domicilio: '', ing_brutos: '', cond_venta: '' })
const editandoId = ref(null)
const editForm = ref({ patente: '', cliente: '', unidad: '', telefono: '', correo: '', contacto_nombre: '', contacto_apellido: '', cuit: '', chasis: '', domicilio: '', ing_brutos: '', cond_venta: '' })
const clienteOriginal = ref('')

const expandedClients = ref(new Set())

const toggleExpand = (id) => {
  const newSet = new Set(expandedClients.value)
  if (newSet.has(id)) newSet.delete(id)
  else newSet.add(id)
  expandedClients.value = newSet
}

// Agrupamos las unidades planas por Cliente
const clientesAgrupados = computed(() => {
  const map = new Map()
  unidadesRaw.value.forEach(u => {
    const key = u.cliente_id || u.cliente.toUpperCase()
    if (!map.has(key)) {
      map.set(key, {
        id: key,
        nombre: u.cliente,
        unidades: []
      })
    }
    map.get(key).unidades.push(u)
  })
  return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre))
})

// El servidor ya filtró y paginó: acá solo se agrupan las unidades de la página por cliente.
const clientesFiltrados = clientesAgrupados
const totalPaginas = computed(() => Math.max(1, Math.ceil(totalClientes.value / POR_PAGINA)))
const irAPagina = (n) => { pagina.value = Math.min(Math.max(1, n), totalPaginas.value); cargarAgenda() }

// Exportar trae TODO lo que coincide con la búsqueda (no solo la página que se ve): una fila por unidad con los datos del cliente al lado.
const obtenerExport = async () => (await obtenerTodo()).map(u => ({ ...u, _cliente: u.cliente }))
const colsExport = [
  { t: 'Cliente', v: '_cliente' }, { t: 'CUIT', v: 'cliente_cuit' }, { t: 'Patente', v: 'patente' }, { t: 'Unidad', v: 'unidad' },
  { t: 'Contacto', v: (u) => [u.contacto_nombre, u.contacto_apellido].filter(Boolean).join(' ') }, { t: 'Teléfono', v: 'telefono' }, { t: 'Correo', v: 'correo' }
]

// La búsqueda se manda al servidor con una espera de 300 ms (para no pedir en cada tecla) y arranca en la primera página.
let esperaBusqueda = null
watch(busqueda, () => {
  clearTimeout(esperaBusqueda)
  esperaBusqueda = setTimeout(async () => {
    pagina.value = 1
    await cargarAgenda()
    // Con búsqueda se abren los clientes que coinciden.
    if (busqueda.value.trim().length > 0) expandedClients.value = new Set(clientesFiltrados.value.map(g => g.id))
  }, 300)
})
onBeforeUnmount(() => clearTimeout(esperaBusqueda))

const enviarNuevoCliente = async () => {
  enviando.value = true
  const ok = await crearCliente(form.value)
  if (ok) {
    form.value = { patente: '', cliente: '', unidad: '', telefono: '', correo: '', contacto_nombre: '', contacto_apellido: '', cuit: '', chasis: '', domicilio: '', ing_brutos: '', cond_venta: '' }
  }
  enviando.value = false
}

const iniciarEdicion = (u) => {
  editandoId.value = u.id
  clienteOriginal.value = u.cliente
  editForm.value = { patente: u.patente, cliente: u.cliente, unidad: u.unidad, telefono: u.telefono, correo: u.correo, contacto_nombre: u.contacto_nombre, contacto_apellido: u.contacto_apellido, cuit: u.cliente_cuit || '', chasis: u.chasis || '', domicilio: u.cliente_domicilio || '', ing_brutos: u.cliente_ing_brutos || '', cond_venta: u.cliente_cond_venta || '' }
}
const cancelarEdicion = () => { editandoId.value = null }

// ¿La persona cambió la patente? (se compara sin símbolos ni mayúsculas, igual que el servidor)
const normalizar = (p) => String(p || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
const patenteCambio = (u) => editForm.value.patente.trim() !== '' && editForm.value.patente.trim() !== u.patente
  && normalizar(editForm.value.patente) !== u.patente

const confirmarEdicion = async (u) => {
  // Cambiar la patente toca el historial de la unidad: pedimos confirmación explícita.
  if (patenteCambio(u) && !confirm(`¿Confirmás cambiar la patente ${u.patente} por ${normalizar(editForm.value.patente)}?\n\nSe actualizará en todas las órdenes de trabajo de esta unidad.`)) return
  // Si se transfiere la unidad a otro cliente, el CUIT que se ve en pantalla es el del
  // cliente ANTERIOR: no se envía para no pisar el CUIT del cliente destino.
  const payload = { ...editForm.value }
  if (payload.cliente.trim().toUpperCase() !== String(clienteOriginal.value).trim().toUpperCase()) { delete payload.cuit; delete payload.domicilio; delete payload.ing_brutos; delete payload.cond_venta }
  const ok = await guardarEdicion(u.id, editForm.value.patente, payload)
  if (ok) cancelarEdicion()
}

onMounted(cargarAgenda)
</script>

<style scoped>
.agregar { margin-top: 20px; border: 1px solid var(--border-soft); border-radius: var(--radius); background: var(--surface); }
.agregar summary { display: flex; align-items: center; gap: 8px; padding: 12px 16px; cursor: pointer; font-weight: 600; color: var(--text-soft); list-style: none; }
.agregar summary:hover { color: var(--text); }
.agregar[open] summary { border-bottom: 1px solid var(--border-soft); }
.agregar form { padding: 16px; }
.header-row { display: flex; gap: 15px; align-items: center; margin-bottom: 15px; }
.search-input { max-width: 300px; }
.edit-input { padding: 4px; border: 1px solid var(--primary); border-radius: 4px; width: 100%; }
.mb-1 { margin-bottom: 4px; }
.aviso-patente { display: block; margin-top: 4px; color: var(--warning); font-size: 0.75rem; }
.dato-sec { font-size: 0.8rem; }

/* Estilos del Acordeón Agrupado */
.client-group {
  margin-bottom: 12px;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-sm);
  background: var(--surface);
  overflow: hidden;
  box-shadow: var(--shadow-sm);
}
.client-header {
  padding: 14px 16px;
  background: var(--border-soft);
  cursor: pointer;
  transition: background 0.2s;
  user-select: none;
}
.client-header:hover { background: var(--primary-light); }
.client-title { display: flex; align-items: center; gap: 12px; }
.client-name { font-weight: 700; font-size: 1.05rem; color: var(--primary-dark); flex: 1; text-transform: uppercase; }
.expand-icon { font-size: 0.8rem; color: var(--muted); width: 16px; text-align: center; }

.client-body { border-top: 1px solid var(--border-soft); padding: 0; }
.client-body table { margin: 0; }
.client-body th { background: var(--surface); border-bottom: 2px solid var(--border-soft); }

.edit-group { display: flex; flex-direction: column; gap: 2px; }
.edit-label { font-size: 0.75rem; color: var(--muted); font-weight: 600; margin-top: 4px; }
</style>
