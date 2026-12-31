<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content modal-large">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      
      <div v-if="loading" class="loading-state"><div class="spinner"></div>Cargando detalles...</div>
      <div v-else-if="data">
        <div class="header-section">
          <h2>{{ data.ot === '0000' ? 'Gestión de Rutinas y Tareas Internas' : `OT ${data.ot}` }}</h2>
          <span v-if="data.ot !== '0000'" class="badge">{{ data.estado_actual }}</span>
          <span v-if="data.turno_codigo" class="badge" title="Turno del que salió esta OT">Turno {{ data.turno_codigo }}</span>
          <router-link v-if="data.ot !== '0000'" v-can="'auditoria_ver'" class="btn btn-secondary btn-sm" :to="{ path: '/auditoria', query: { ot: data.ot } }">Historial de cambios</router-link>
        </div>
        
        <div v-if="espera" class="aviso-espera" :class="{ 'aviso-espera--vencida': espera.vencida }" role="status">
          <AppIcon :name="espera.vencida ? 'alert' : 'clock'" />
          <div class="aviso-espera__txt">
            <strong>{{ espera.tipo.texto }}<template v-if="espera.vencida"> — {{ espera.aviso }}</template></strong>
            <span>{{ espera.fecha ? 'Fecha estimada: ' + espera.fecha.split('-').reverse().join('/') + (espera.dias > 0 ? ` (faltan ${espera.dias} ${espera.dias === 1 ? 'día' : 'días'})` : ' · ' + espera.texto) : 'Sin fecha estimada.' }}<template v-if="data.espera && data.espera.nota"> · {{ data.espera.nota }}</template></span>
            <small>Mientras espera, la OT no cuenta en las horas asignadas ni en la agenda de los mecánicos.</small>
          </div>
          <div v-can="'ot_cambiar_estado'" class="aviso-espera__acc">
            <button class="btn btn-sm btn-ghost" @click="reprogramando = true">Reprogramar</button>
            <button class="btn btn-sm btn-primary" @click="aceptarEspera">{{ espera.vencida ? 'Aceptar: la situación cambió' : 'Terminó la espera' }}</button>
          </div>
        </div>
        <ModalEspera v-if="reprogramando && data.espera" :ot="String(data.ot)" reprogramar :tipo-inicial="data.espera.tipo"
                     :fecha-inicial="data.espera.fecha_estimada || ''" :nota-inicial="data.espera.nota || ''" @close="reprogramando = false" @confirm="guardarReprogramacion" />

        <div v-if="data.ot !== '0000'" class="info-grid">
          <p><strong>Cliente:</strong> {{ data.cliente }}</p>
          <p><strong>Patente:</strong> {{ data.patente }} <router-link class="btn btn-secondary btn-sm link-legajo" :to="`/unidades/${encodeURIComponent(data.patente)}?ot=${encodeURIComponent(data.ot)}`" @click="$emit('close')">Ficha de la unidad</router-link></p>
          <p :title="$unidadCompleta(data.unidad)"><strong>Unidad:</strong> {{ $modelo(data.unidad) }}</p>
          <p><strong>Asesor:</strong> {{ data.asesor_legajo }}</p>
          <p><strong>Garantía:</strong> {{ data.es_garantia ? 'Sí' : 'No' }}</p>
          <p v-if="marcaNombre || data.es_no_iveco"><strong>Otra marca:</strong> {{ data.es_no_iveco ? 'Sí' : 'No' }}</p>
          <p><strong>Controlada:</strong> {{ data.controlada ? 'Sí' : 'No' }}</p>
          <p><strong>Hs Asignadas:</strong> {{ data.tiempo_asignado_horas }}</p>
          <p><strong>Hs Empleadas:</strong> {{ Number(data.tiempo_empleado_horas || 0).toFixed(1) }}</p>
          <p><strong>Hs Facturadas:</strong> {{ data.tiempo_facturado_horas }}</p>
          <p><strong>Total Repuestos:</strong> <span class="highlight">{{ formatCurrency(data.monto_repuestos) }}</span></p>
          <p><strong>Total Mano Obra:</strong> <span class="highlight">{{ formatCurrency(data.monto_mano_obra) }}</span></p>
          <p v-if="data.monto_descuento > 0"><strong>Bonificación:</strong> <span class="highlight">− {{ formatCurrency(data.monto_descuento) }} ({{ data.descuento_estado }}{{ data.descuento_motivo ? ' — ' + data.descuento_motivo : '' }})</span></p>
          <p><strong>Total General:</strong> <span class="highlight bold">{{ formatCurrency((data.monto_repuestos || 0) + (data.monto_mano_obra || 0) - (data.descuento_estado === 'autorizado' ? (data.monto_descuento || 0) : 0)) }}</span></p>
        </div>

        <hr v-if="data.ot !== '0000'" />

        <div v-if="data.explicacion?.causa">
          <h3>Causa / Diagnóstico</h3>
          <p class="box-text">{{ data.explicacion.causa }}</p>
        </div>

        <div v-if="data.actividades?.length">
          <h3>Tareas Asignadas (Jefe a Mecánico)</h3>
          <div class="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Mecánico</th>
                  <th>Tarea</th>
                  <th>Estado</th>
                  <th>Hs Est.</th>
                  <th>Hs Real</th>
                  <th v-if="esJefe">Acciones</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="a in data.actividades" :key="a.id">
                  <tr>
                    <td>
                      <div v-if="parseEquipo(a.equipo_detalle).length" class="equipo-mini">
                        <span
                          v-for="(m, idx) in parseEquipo(a.equipo_detalle)"
                          :key="idx"
                          class="mini-pill"
                          :class="miniPillClass(m.estado)"
                          :title="`${m.nombre}: ${m.estado} · ${m.horas.toFixed(2)} hs`"
                        >{{ m.nombre }} <small>({{ m.estado }})</small></span>
                      </div>
                      <span v-else>{{ a.nombre_mecanico || a.legajo_mecanico }}</span>
                    </td>
                    <td>
                      {{ a.descripcion }}
                      <span v-if="a.srt_codigo" class="badge-sm" :title="`Operación SRT vinculada (${a.srt_ut} UT)`">SRT {{ a.srt_codigo }}</span>
                      <button v-else-if="esJefe" v-can="'tarea_gestionar_todas'" class="badge-sm badge-sin-srt" type="button" title="Vincular la operación del SRT a esta tarea" @click="$emit('editar-actividad', a)">Sin SRT · completar</button>
                    </td>
                    <td>
                      <span class="badge-sm">{{ a.estado }}</span>
                      <span v-if="data.ot === '0000' && a.es_rutina" class="badge-sm badge-rutina" title="Rutina: siempre disponible, no se cierra"><AppIcon name="refresh" /></span>
                    </td>
                    <td>{{ a.tiempo_estimado }}</td>
                    <td>{{ (a.tiempo_real || 0).toFixed(2) }}</td>
                    <td v-if="esJefe" style="white-space: nowrap;">
                      <button class="btn btn-sm" v-can="'tarea_gestionar_todas'" @click="$emit('editar-actividad', a)" title="Reasignar/Editar"><AppIcon name="edit" /></button>
                      <button class="btn btn-danger btn-sm" v-can="'tarea_gestionar_todas'" @click="$emit('eliminar-actividad', a.id)" title="Eliminar asignación"><AppIcon name="trash" /></button>
                      <button class="btn btn-sm" v-can="'tiempo_editar_manual'" @click="toggleTiempos(a.id)" title="Ver Tiempos"><AppIcon name="clock" /></button>
                      <button
                        v-if="data.ot === '0000' && !a.es_rutina && !['Finalizada', 'Cerrada por Jefe'].includes(a.estado)"
                        class="btn btn-success btn-sm"
                        v-can="'tarea_gestionar_todas'"
                        @click="cerrarTareaInterna(a)"
                        title="Cerrar esta tarea interna extraordinaria"
                      ><AppIcon name="check" /> Cerrar</button>
                    </td>
                  </tr>
                  <tr v-if="esJefe && tiemposAbiertos === a.id">
                    <td colspan="6" class="tiempos-edit">
                      <template v-if="hayMasDeUnMecanico(a)">
                        <!-- Más de un mecánico en la actividad: se agrupan los
                             logueos por persona, cada uno con su propio
                             desplegable — antes quedaban todos mezclados en
                             una sola lista y no se podía saber de quién era
                             cada registro, ni detectar errores de logueo. -->
                        <template v-if="gruposTiemposPorMecanico(a).length">
                          <div v-for="grupo in gruposTiemposPorMecanico(a)" :key="grupo.legajo || 'sin-legajo'" class="grupo-mecanico">
                            <button type="button" class="grupo-mecanico-header" @click="toggleGrupoMecanico(a.id, grupo.legajo)">
                              <span class="grupo-mecanico-toggle"><AppIcon :name="grupoAbierto(a.id, grupo.legajo) ? 'chevron-down' : 'chevron-right'" /></span>
                              <span class="grupo-mecanico-nombre">{{ grupo.nombre }}</span>
                              <span class="grupo-mecanico-resumen">{{ grupo.registros.length }} registro{{ grupo.registros.length === 1 ? '' : 's' }} · {{ grupo.totalHoras.toFixed(2) }} hs</span>
                            </button>
                            <div v-if="grupoAbierto(a.id, grupo.legajo)" class="grupo-mecanico-body">
                              <div v-for="t in grupo.registros" :key="t.id" class="tiempo-row">
                                <input type="datetime-local" :value="toLocalInput(t.inicio)" @change="t.inicio = fromLocalInput($event.target.value)">
                                <input type="datetime-local" :value="toLocalInput(t.fin)" @change="t.fin = fromLocalInput($event.target.value)">
                                <button class="btn btn-sm" v-can="'tiempo_editar_manual'" @click="guardarTiempo(t, a.id)" title="Guardar"><AppIcon name="save" /></button>
                                <button class="btn btn-danger btn-sm" v-can="'tiempo_editar_manual'" @click="eliminarTiempo(t.id)" title="Eliminar"><AppIcon name="trash" /></button>
                              </div>
                            </div>
                          </div>
                        </template>
                        <p v-else-if="!nuevosTiempos[a.id]?.length" class="empty-state">Sin registros de tiempo.</p>
                        <div v-for="t in (nuevosTiempos[a.id] || [])" :key="t.tempId" class="tiempo-row">
                          <input type="datetime-local" :value="toLocalInput(t.inicio)" @change="t.inicio = fromLocalInput($event.target.value)">
                          <input type="datetime-local" :value="toLocalInput(t.fin)" @change="t.fin = fromLocalInput($event.target.value)">
                          <button class="btn btn-sm" v-can="'tiempo_editar_manual'" @click="guardarTiempo(t, a.id)" title="Guardar"><AppIcon name="save" /></button>
                          <button class="btn btn-danger btn-sm" v-can="'tiempo_editar_manual'" @click="quitarNuevo(a.id, t.tempId)" title="Quitar"><AppIcon name="trash" /></button>
                        </div>
                      </template>
                      <template v-else>
                        <!-- Un solo mecánico: no hace falta agrupar, se muestra igual que antes -->
                        <template v-if="getTiempos(a.id).length || nuevosTiempos[a.id]?.length">
                          <div v-for="t in getTiempos(a.id)" :key="t.id" class="tiempo-row">
                            <input type="datetime-local" :value="toLocalInput(t.inicio)" @change="t.inicio = fromLocalInput($event.target.value)">
                            <input type="datetime-local" :value="toLocalInput(t.fin)" @change="t.fin = fromLocalInput($event.target.value)">
                            <button class="btn btn-sm" v-can="'tiempo_editar_manual'" @click="guardarTiempo(t, a.id)" title="Guardar"><AppIcon name="save" /></button>
                            <button class="btn btn-danger btn-sm" v-can="'tiempo_editar_manual'" @click="eliminarTiempo(t.id)" title="Eliminar"><AppIcon name="trash" /></button>
                          </div>
                          <div v-for="t in (nuevosTiempos[a.id] || [])" :key="t.tempId" class="tiempo-row">
                            <input type="datetime-local" :value="toLocalInput(t.inicio)" @change="t.inicio = fromLocalInput($event.target.value)">
                            <input type="datetime-local" :value="toLocalInput(t.fin)" @change="t.fin = fromLocalInput($event.target.value)">
                            <button class="btn btn-sm" v-can="'tiempo_editar_manual'" @click="guardarTiempo(t, a.id)" title="Guardar"><AppIcon name="save" /></button>
                            <button class="btn btn-danger btn-sm" v-can="'tiempo_editar_manual'" @click="quitarNuevo(a.id, t.tempId)" title="Quitar"><AppIcon name="trash" /></button>
                          </div>
                        </template>
                        <p v-else class="empty-state">Sin registros de tiempo.</p>
                      </template>
                      <button class="btn btn-sm" v-can="'tiempo_editar_manual'" @click="agregarTiempo(a.id, a.legajo_mecanico)"><AppIcon name="plus" /> Agregar registro</button>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </div>

        <PanelRepuestosOT :ot="String(data.ot || otId)" :es-garantia="!!data.es_garantia" :finalizada="data.estado_actual === 'Finalizada' || !!data.anulada"
          :actividades="data.actividades || []" @cambio="cargarDatos" />

        <div v-if="data.aportes?.length">
          <h3>Aportes (Trabajo realizado)</h3>
          <ul class="aportes-list">
           <li v-for="ap in data.aportes" :key="ap.id">
                <strong>{{ ap.nombre || ap.legajo }}</strong> ({{ formatearFechaAporte(ap.fecha_aporte) }})<br/>
                <span style="white-space: pre-wrap;">{{ ap.actividades }}</span> <em v-if="ap.horas > 0">(Horas: {{ Math.round(ap.horas * 100) / 100 }})</em>
                <div v-if="ap.correccion_habilitada" class="aporte-estado aporte-estado--pendiente"><AppIcon name="edit" /> Corrección habilitada: esperando que {{ ap.nombre || ap.legajo }} la haga</div>
                <div v-else-if="ap.corregido_en" class="aporte-estado aporte-estado--ok" :title="'Texto original: ' + (ap.texto_original || '')"><AppIcon name="check" /> Corregido el {{ formatearFechaAporte(ap.corregido_en) }}</div>
                <button v-if="esJefe" v-can="'tarea_gestionar_todas'" class="btn btn-outline btn-sm mt-5" @click="toggleCorreccionAporte(ap)">
                  {{ ap.correccion_habilitada ? 'Cancelar habilitación' : 'Habilitar corrección' }}
                </button>
            </li>
          </ul>
        </div>

      </div>
      <p v-else class="empty-state">No se encontraron datos para esta OT.</p>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import PanelRepuestosOT from './PanelRepuestosOT.vue'
import ModalEspera from '../common/ModalEspera.vue'
import { useModulos } from '../../composables/useModulos'
import { resumenEspera } from '../../utils/esperas.js'

const props = defineProps({
  otId: { type: String, required: true },
  esJefe: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'editar-actividad', 'eliminar-actividad'])
const { fetchJSON } = useApi()
const { marcaNombre } = useModulos()
const toast = useToast()

const data = ref(null)
const loading = ref(true)
const reprogramando = ref(false)
const espera = computed(() => (data.value && data.value.espera) ? resumenEspera(data.value.espera) : null)
const aceptarEspera = async () => {
  try {
    await fetchJSON(`/ordenes/${props.otId}/espera/aceptar`, { method: 'POST' })
    toast.success('Espera cerrada: la OT vuelve a contar en la agenda')
    await cargarDatos()
  } catch (err) { toast.error(errMsg(err)) }
}
const guardarReprogramacion = async (d) => {
  try {
    await fetchJSON(`/ordenes/${props.otId}/espera`, { method: 'PUT', body: JSON.stringify({ fecha_estimada: d.fecha_estimada, nota: d.nota }) })
    reprogramando.value = false
    toast.success('Nueva fecha estimada guardada')
    await cargarDatos()
  } catch (err) { toast.error(errMsg(err)) }
}

const formatCurrency = (val) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(val || 0)
const formatearFechaAporte = (fechaStr) => {
  if (!fechaStr) return '';
  const utcStr = fechaStr.includes('T') ? fechaStr : fechaStr.replace(' ', 'T') + 'Z';
  return new Date(utcStr).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });
}

const cargarDatos = async () => {
  try {
    data.value = await fetchJSON(`/ordenes/${props.otId}`)
  } catch (err) { toast.error('Error cargando detalle: ' + errMsg(err)) }
  finally { loading.value = false }
}

onMounted(cargarDatos)

// Cierre manual desde el Jefe: solo para tareas internas extraordinarias
// (nunca rutinas — el backend lo rechaza igual, pero el botón ni siquiera
// se muestra para esas). Útil cuando el mecánico se olvidó de cerrarla.
const cerrarTareaInterna = async (actividad) => {
  if (!confirm(`¿Cerrar la tarea "${actividad.descripcion}"? El mecánico ya no podrá seguir operándola.`)) return
  try {
    await fetchJSON(`/actividades/${actividad.id}/cerrar-jefe`, { method: 'POST' })
    toast.success('Tarea interna cerrada.')
    await cargarDatos()
  } catch (err) {
    toast.error(errMsg(err))
  }
}

// El Jefe habilita (o cancela) que el mecánico corrija ESTE aporte, una sola vez.
const toggleCorreccionAporte = async (ap) => {
  const habilitar = !ap.correccion_habilitada
  if (habilitar && !confirm(`¿Habilitar a ${ap.nombre || ap.legajo} para corregir este aporte? Podrá modificarlo una sola vez.`)) return
  try {
    await fetchJSON(`/ordenes/aportes/${ap.id}/habilitar`, { method: 'PUT', body: JSON.stringify({ habilitar }) })
    toast.success(habilitar ? 'Corrección habilitada' : 'Habilitación cancelada')
    await cargarDatos()
  } catch (err) { toast.error(errMsg(err)) }
}

const getTiempos = (actId) => {
  return (data.value?.tiempos_actividad || []).filter(t => t.actividad_id === actId);
}

// ¿Esta actividad tiene más de un mecánico asignado? Se usa
// legajos_mecanicos (lista de códigos separados por coma, ya viene armada
// desde el backend) en vez de contar registros de tiempo, porque una
// actividad puede tener 2 mecánicos asignados aunque uno de ellos todavía
// no haya logueado ni un solo minuto.
const hayMasDeUnMecanico = (a) => {
  if (a.legajos_mecanicos) {
    return new Set(a.legajos_mecanicos.split(',').filter(Boolean)).size > 1;
  }
  // Respaldo por si el campo no viniera (no debería pasar): contar
  // legajos distintos entre los propios registros de tiempo.
  return new Set(getTiempos(a.id).map(t => t.legajo_mecanico).filter(Boolean)).size > 1;
}

// Agrupa los registros de tiempo de una actividad por mecánico — antes se
// mostraban todos mezclados en una sola lista, sin forma de distinguir de
// quién era cada logueo ni de detectar errores de carga. Los registros
// sin legajo asignado (entradas manuales viejas) quedan agrupados aparte,
// bajo "Sin mecánico asignado".
const gruposTiemposPorMecanico = (a) => {
  const mapa = new Map();
  for (const t of getTiempos(a.id)) {
    const clave = t.legajo_mecanico || '__sin_legajo__';
    if (!mapa.has(clave)) {
      mapa.set(clave, {
        legajo: t.legajo_mecanico || null,
        nombre: t.nombre_mecanico || t.legajo_mecanico || 'Sin mecánico asignado',
        registros: []
      });
    }
    mapa.get(clave).registros.push(t);
  }
  const grupos = Array.from(mapa.values());
  for (const g of grupos) {
    // Solo se suman las sesiones ya cerradas (con fin cargado); una
    // sesión todavía "En Curso" no tiene un total fijo que mostrar acá.
    g.totalHoras = g.registros.reduce((acc, t) => {
      if (!t.inicio || !t.fin) return acc;
      const inicio = new Date(t.inicio.replace(' ', 'T') + 'Z');
      const fin = new Date(t.fin.replace(' ', 'T') + 'Z');
      const horas = (fin - inicio) / 3600000;
      return acc + (horas > 0 ? horas : 0);
    }, 0);
  }
  // Orden estable (alfabético) para que la lista no cambie de orden solo
  // por editar/guardar un registro.
  grupos.sort((x, y) => (x.nombre || '').localeCompare(y.nombre || ''));
  return grupos;
}

// Qué grupos (actividad + mecánico) están desplegados. Empiezan todos
// cerrados a propósito — la idea es que se pueda desplegar solo lo que se
// está buscando, no tener que scrollear todos los logueos de todo el
// equipo para encontrar el de una persona en particular.
const gruposAbiertosSet = ref(new Set());
const claveGrupo = (actId, legajo) => `${actId}::${legajo || '__sin_legajo__'}`;
const toggleGrupoMecanico = (actId, legajo) => {
  const clave = claveGrupo(actId, legajo);
  const nuevo = new Set(gruposAbiertosSet.value);
  if (nuevo.has(clave)) nuevo.delete(clave); else nuevo.add(clave);
  gruposAbiertosSet.value = nuevo;
}
const grupoAbierto = (actId, legajo) => gruposAbiertosSet.value.has(claveGrupo(actId, legajo));

// "Nombre|Estado|Horas;;Nombre|Estado|Horas" -> [{nombre, estado, horas}]
const parseEquipo = (equipoDetalle) => {
  if (!equipoDetalle) return [];
  return equipoDetalle.split(';;').map(parte => {
    const [nombre, estado, horas] = parte.split('|');
    return { nombre, estado, horas: parseFloat(horas) || 0 };
  }).filter(m => m.nombre);
}

const miniPillClass = (estado) => ({
  'Asignada': 'pill-info',
  'En Curso': 'pill-progress',
  'Pausada': 'pill-warn',
  'Finalizada': 'pill-done'
}[estado] || 'pill-info')

const tiemposAbiertos = ref(null);
const toggleTiempos = (actId) => tiemposAbiertos.value = (tiemposAbiertos.value === actId ? null : actId);

// Los registros se guardan en UTC (SQLite CURRENT_TIMESTAMP); los inputs datetime-local trabajan en hora local.
const pad = (n) => String(n).padStart(2, '0');

const toLocalInput = (utcStr) => {
  if (!utcStr) return '';
  const d = new Date(utcStr.replace(' ', 'T') + 'Z');
  if (isNaN(d)) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fromLocalInput = (localStr) => {
  if (!localStr) return null;
  const d = new Date(localStr);
  if (isNaN(d)) return null;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
};

const nuevosTiempos = ref({});

const agregarTiempo = (actId, legajoMecanico) => {
  if (!nuevosTiempos.value[actId]) nuevosTiempos.value[actId] = [];
  nuevosTiempos.value[actId].push({ tempId: Date.now(), inicio: null, fin: null, legajo_mecanico: legajoMecanico || null });
};

const quitarNuevo = (actId, tempId) => {
  nuevosTiempos.value[actId] = (nuevosTiempos.value[actId] || []).filter(t => t.tempId !== tempId);
};

const eliminarTiempo = async (id) => {
    if (!confirm("¿Borrar este registro?")) return;
    try {
        await fetchJSON(`/actividades/tiempos/${id}`, { method: 'DELETE' });
        data.value = await fetchJSON(`/ordenes/${props.otId}`);
        toast.success('Registro eliminado');
    } catch (err) {
        toast.error('Error al eliminar: ' + errMsg(err));
    }
};

const guardarTiempo = async (t, actId) => {
    if (!t.inicio) { toast.error('El inicio es obligatorio'); return; }
    try {
        if (t.id) {
            await fetchJSON(`/actividades/tiempos/${t.id}`, {
                method: 'PUT',
                body: JSON.stringify({ inicio: t.inicio, fin: t.fin })
            });
        } else {
            await fetchJSON(`/actividades/${actId}/tiempos`, {
                method: 'POST',
                body: JSON.stringify({ inicio: t.inicio, fin: t.fin, legajo_mecanico: t.legajo_mecanico })
            });
            quitarNuevo(actId, t.tempId);
        }
        data.value = await fetchJSON(`/ordenes/${props.otId}`);
        toast.success('Guardado');
    } catch (err) {
        toast.error('Error al guardar: ' + errMsg(err));
    }
};

</script>

<style scoped>
.aviso-espera { display: flex; gap: 12px; align-items: flex-start; padding: 10px 12px; margin: 8px 0 12px; border: 1px solid var(--border, #d1d5db); border-left: 4px solid var(--primary); border-radius: 6px; background: var(--surface-2, var(--surface)); }
.aviso-espera--vencida { border-left-color: var(--warning); background: var(--status-warn-bg); color: var(--status-warn-text); }
.aviso-espera__txt { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.aviso-espera__txt small { color: var(--muted); }
.badge-sin-srt { cursor: pointer; border: 1px dashed var(--border); background: transparent; color: var(--muted); margin-left: 6px; }
.aviso-espera__acc { display: flex; gap: 6px; flex-wrap: wrap; }
.link-legajo { margin-left: 8px; font-size: .85rem; font-weight: 600; color: var(--primary-text); text-decoration: underline; }
.modal-overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: var(--overlay); z-index: 1000; display: flex; justify-content: center; align-items: center; padding: 20px; }
.modal-content { background: var(--surface-raised); color: var(--text); width: 100%; border-radius: 12px; padding: 25px; position: relative; max-height: 90vh; overflow-y: auto; }
.modal-large { max-width: 900px; }
.close-btn { position: absolute; top: 10px; right: 20px; font-size: 1.8rem; background: none; border: none; cursor: pointer; }
.header-section { display: flex; align-items: center; gap: 15px; margin-bottom: 20px; }
.header-section h2 { margin: 0; }
.info-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; margin-bottom: 15px; }
.info-grid p { margin: 0; font-size: 0.95rem; }
.highlight { color: var(--primary-text); }
.bold { font-weight: bold; }
hr { border: 0; border-top: 1px solid var(--border-soft); margin: 20px 0; }
h3 { color: var(--primary-text); font-size: 1.1rem; margin-bottom: 10px; }
.box-text { background: var(--border-soft); padding: 10px; border-radius: 8px; border: 1px solid var(--border); }
.table-wrapper { overflow-x: auto; margin-bottom: 15px; }
.equipo-mini { display: flex; flex-direction: column; gap: 4px; }
.mini-pill { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 0.78rem; color: #fff; white-space: nowrap; }
.mini-pill small { opacity: 0.85; }
.pill-info { background: var(--primary); color: var(--on-primary); }
.pill-progress { background: var(--success-solid); }
.pill-warn { background: var(--warning-solid); }
.pill-done { background: var(--muted); }
.aporte-estado { font-size: 0.8rem; margin-top: 4px; }
.aporte-estado--pendiente { color: var(--warning); }
.aporte-estado--ok { color: var(--success); }
.mt-5 { margin-top: 5px; }
.aportes-list { list-style: none; padding: 0; margin: 0; }
.aportes-list li { border-bottom: 1px solid var(--border-soft); padding: 10px 0; font-size: 0.95rem; }
.btn { margin-right: 4px; }
.tiempos-edit { background: var(--border-soft); }
.tiempo-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.badge-rutina { margin-left: 4px; background: var(--primary); }
.grupo-mecanico { border: 1px solid var(--border); border-radius: 8px; margin-bottom: 8px; overflow: hidden; }
.grupo-mecanico-header {
  width: 100%; display: flex; align-items: center; gap: 8px;
  background: var(--surface-raised); border: none; cursor: pointer;
  padding: 8px 12px; text-align: left; font: inherit; color: var(--text);
}
.grupo-mecanico-header:hover { background: var(--border-soft); }
.grupo-mecanico-toggle { width: 1em; color: var(--primary-text); }
.grupo-mecanico-nombre { font-weight: bold; flex: 1; }
.grupo-mecanico-resumen { color: var(--muted); font-size: 0.85rem; white-space: nowrap; }
.grupo-mecanico-body { padding: 8px 12px; }
</style>
