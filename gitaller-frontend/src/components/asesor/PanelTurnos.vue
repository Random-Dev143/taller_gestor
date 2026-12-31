<template>
  <div class="panel-turnos">
    <!-- Buscador: en todas las fechas, por cliente, patente, contacto, teléfono, motivo, OT o código -->
    <div class="buscador" ref="buscadorRef">
      <AppIcon name="search" class="buscador__lupa" />
      <input v-model="q" type="search" class="form-control buscador__input" placeholder="Buscar turno: cliente, patente, teléfono, OT…" aria-label="Buscar turnos" autocomplete="off"
             @input="alEscribir" @focus="abierto = true" @keydown.esc="cerrarBusqueda" />
      <div v-if="abierto && q.trim().length >= 2" class="buscador__res" role="listbox">
        <p v-if="buscando" class="buscador__msg">Buscando…</p>
        <p v-else-if="!resultados.length" class="buscador__msg">No hay turnos con «{{ q.trim() }}».</p>
        <button v-for="r in resultados" :key="r.id" type="button" class="buscador__fila" role="option" @click="irAlTurno(r)">
          <span class="dot" :class="`dot--${r.estado}`"></span>
          <span class="buscador__cuando">{{ fechaCorta(r.fecha_hora) }}</span>
          <span class="buscador__quien"><b>{{ r.cliente }}</b><small>{{ r.patente }} · {{ r.unidad }}<template v-if="r.ot"> · OT {{ r.ot }}</template></small></span>
          <span class="buscador__est">{{ ESTADOS[r.estado]?.texto || r.estado }}</span>
        </button>
      </div>
    </div>

    <div class="cabecera">
      <div class="rango" style="margin-right: auto;">
        <button class="btn btn-secondary btn-sm" @click="mover(-1)" :title="modo === 'mes' ? 'Mes anterior' : 'Semana anterior'" :aria-label="modo === 'mes' ? 'Mes anterior' : 'Semana anterior'"><AppIcon name="chevron-left" /></button>
        <button class="btn btn-secondary btn-sm" @click="irAHoy">Hoy</button>
        <button class="btn btn-secondary btn-sm" @click="mover(1)" :title="modo === 'mes' ? 'Mes siguiente' : 'Semana siguiente'" :aria-label="modo === 'mes' ? 'Mes siguiente' : 'Semana siguiente'"><AppIcon name="chevron-right" /></button>
        <span class="rango__texto">{{ textoRango }}</span>
        <span class="modo" role="group" aria-label="Rango a mostrar">
          <button type="button" class="btn btn-sm" :class="modo === 'semana' ? '' : 'btn-secondary'" :aria-pressed="modo === 'semana'" @click="cambiarModo('semana')">Semana</button>
          <button type="button" class="btn btn-sm" :class="modo === 'mes' ? '' : 'btn-secondary'" :aria-pressed="modo === 'mes'" @click="cambiarModo('mes')">Mes completo</button>
        </span>
      </div>
      <BotonExportar titulo="Turnos" :subtitulo="textoRango" :columnas="colsExport" :filas="turnos" />
      <button class="btn btn-secondary btn-sm" @click="cargar" :disabled="cargando"><AppIcon name="refresh" /> Actualizar</button>
      <button class="btn btn-sm" v-can="'turno_gestionar'" @click="abrirNuevo"><AppIcon name="plus" /> Nuevo turno</button>
    </div>

    <div v-if="cargando && !turnos.length" class="loading-state"><div class="spinner"></div>Cargando turnos...</div>
    <div v-else class="panel">
      <!-- Lista agrupada por día, con la capacidad de cada uno -->
      <aside class="lista">
        <section v-for="dia in diasConTurnos" :key="dia.fecha" class="dia">
          <button type="button" class="dia__cab" :disabled="!dia.cap || !dia.cap.abierto" @click="alternarDia(dia.fecha)"
            :aria-expanded="!!diaAbierto[dia.fecha]" :title="resumenCap(dia.cap)">
            <span class="dia__nombre">{{ nombreDia(dia.fecha) }}</span>
            <span v-if="dia.cap && !dia.cap.abierto" class="dia__cerrado">Cerrado</span>
            <span v-else-if="dia.cap" class="dia__cap num" :class="{ 'dia__cap--excedido': dia.cap.horas_libres < 0 }">
              {{ dia.cap.horas_libres < 0 ? `${redondear(-dia.cap.horas_libres)} h de sobrecupo` : `${redondear(dia.cap.horas_libres)} h libres` }}
              <small>de {{ redondear(dia.cap.horas_disponibles) }} h</small>
            </span>
            <AppIcon v-if="dia.cap && dia.cap.abierto" :name="diaAbierto[dia.fecha] ? 'chevron-up' : 'chevron-down'" class="dia__chev" />
          </button>
          <p v-if="dia.cap && dia.cap.ausentes && dia.cap.ausentes.length" class="dia__ausentes" :title="dia.cap.ausentes.map(a => `${a.nombre}: ${a.motivo}`).join(' · ')">
            <AppIcon name="user" /> Ausentes: {{ dia.cap.ausentes.map(a => `${a.nombre} (${a.motivo})`).join(', ') }}
          </p>
          <div v-if="dia.cap && dia.cap.abierto" class="barra" role="img" :aria-label="resumenCap(dia.cap)">
            <div class="barra__ot" :style="{ width: pctDe(dia.cap.horas_ot, dia.cap) + '%' }"></div>
            <div class="barra__turnos" :class="{ 'barra__turnos--excedida': dia.cap.horas_libres < 0 }" :style="{ width: pctDe(dia.cap.horas_turnos, dia.cap, dia.cap.horas_ot) + '%' }"></div>
          </div>
          <div v-if="diaAbierto[dia.fecha] && dia.cap" class="dia__detalle">
            <div class="dia__tot num">
              <span><i class="k k--ot"></i>En taller {{ redondear(dia.cap.horas_ot) }} h</span>
              <span><i class="k k--turnos"></i>Turnos {{ redondear(dia.cap.horas_turnos) }} h<template v-if="dia.cap.horas_prioritarias"> ({{ redondear(dia.cap.horas_prioritarias) }} h de garantías y retrabajos)</template></span>
            </div>
            <ul class="personas">
              <li v-for="p in dia.cap.por_persona" :key="p.legajo">
                <span class="personas__n">{{ p.nombre }}<small v-if="p.rol === 'jefe'"> · jefe</small></span>
                <span v-if="p.ausencia" class="personas__aus">{{ p.ausencia }}</span>
                <span v-else class="personas__b"><i :style="{ width: Math.min(100, p.capacidad ? ((p.ot + p.turnos) / p.capacidad) * 100 : 0) + '%' }" :class="{ 'personas__b--lleno': p.libres <= 0 }"></i></span>
                <span v-if="!p.ausencia" class="personas__l num" :class="{ 'personas__l--cero': p.libres <= 0 }">{{ redondear(p.libres) }} h</span>
                <span v-else class="personas__l num">—</span>
                <small v-if="p.ocupado_con.length" class="personas__oc">con OT {{ p.ocupado_con.map(o => o.ot).join(', ') }}</small>
              </li>
            </ul>
          </div>

          <p v-if="dia.items.length === 0" class="dia__vacio">Sin turnos</p>
          <button v-for="t in dia.items" :key="t.id" type="button" class="item" :class="{ 'item--sel': seleccionado && seleccionado.id === t.id }" @click="seleccionar(t)">
            <span class="dot" :class="`dot--${t.estado}`"></span>
            <span class="item__txt">
              <span class="item__l1">
                <strong>{{ hora(t.fecha_hora) }}</strong>
                <small class="item__nro" title="Número de turno">{{ t.codigo || `N.º ${t.id}` }}</small>
                <span class="patente patente--mini">{{ t.patente }}</span>
                <span v-if="t.tipo !== 'normal'" class="prio" :class="`prio--${t.tipo}`">{{ t.tipo === 'garantia' ? 'Garantía' : 'Retrabajo' }}</span>
              </span>
              <span class="item__l2" :title="$unidadCompleta(t.unidad)">{{ $modelo(t.unidad) }} · {{ t.cliente }}</span>
              <span class="item__l3">{{ ESTADOS[t.estado].texto }}<template v-if="t.ot"> · OT {{ t.ot }}</template><template v-if="t.horas_estimadas"> · {{ t.horas_estimadas }} h</template><template v-if="t.mecanico_nombre"> · {{ t.mecanico_nombre }}</template></span>
            </span>
          </button>
        </section>

        <details class="leyenda" open>
          <summary>Referencia de colores</summary>
          <ul>
            <li v-for="(e, clave) in ESTADOS" :key="clave" :title="e.ayuda"><span class="dot" :class="`dot--${clave}`"></span>{{ e.texto }}</li>
          </ul>
        </details>
      </aside>

      <!-- Detalle y acciones -->
      <main class="detalle">
        <div v-if="!seleccionado" class="empty-state">Elegí un turno de la lista para ver sus datos y gestionarlo.</div>
        <template v-else>
          <header class="det-cab">
            <div class="det-cab__fila">
              <strong class="det-cab__nro" title="Número de turno">Turno {{ seleccionado.codigo || `N.º ${seleccionado.id}` }}</strong>
              <span class="det-cab__hora">{{ fechaLarga(seleccionado.fecha_hora) }}</span>
              <span class="patente">{{ seleccionado.patente }}</span>
              <span class="chip"><span class="dot" :class="`dot--${seleccionado.estado}`"></span>{{ ESTADOS[seleccionado.estado].texto }}</span>
              <span v-if="seleccionado.tipo !== 'normal'" class="prio" :class="`prio--${seleccionado.tipo}`">{{ seleccionado.tipo === 'garantia' ? 'Garantía · prioridad' : 'Retrabajo · prioridad' }}</span>
            </div>
            <h3 class="det-cab__unidad" :title="$unidadCompleta(seleccionado.unidad)">{{ $modelo(seleccionado.unidad) }}</h3>
            <div class="sub">{{ seleccionado.cliente }}</div>
            <BotonExportar class="det-cab__exp" :titulo="`Turno ${seleccionado.codigo || seleccionado.id}`" :subtitulo="`${seleccionado.cliente} · ${seleccionado.patente}`" :archivo="nombreArchivoTurno(seleccionado)" :hojas="hojasTurno(seleccionado)" />
          </header>

          <div class="datos">
            <div><small>Contacto</small><strong>{{ seleccionado.contacto_nombre || '—' }}</strong></div>
            <div><small>Teléfono</small><strong>{{ seleccionado.telefono || '—' }}</strong></div>
            <div><small>Correo</small><strong>{{ seleccionado.correo || '—' }}</strong></div>
            <div><small>Horas estimadas</small><strong>{{ seleccionado.horas_estimadas || 0 }} h</strong></div>
            <div><small>Mecánico previsto</small><strong>{{ seleccionado.mecanico_nombre || 'Sin asignar' }}</strong></div>
            <div><small>Km estimado</small><strong>{{ seleccionado.km_estimado ?? '—' }}</strong></div>
            <div><small>Chasis</small><strong>{{ seleccionado.chasis || '—' }}</strong></div>
          </div>
          <p v-if="seleccionado.motivo" class="motivo"><small>Motivo</small>{{ seleccionado.motivo }}</p>
          <p v-if="seleccionado.estado === 'cancelado' && seleccionado.cancelado_motivo" class="motivo"><small>Motivo de la cancelación</small>{{ seleccionado.cancelado_motivo }}</p>

          <TurnoRepuestos v-if="seleccionado.estado !== 'cancelado' && seleccionado.estado !== 'no_asistio'" :turno-id="seleccionado.id" :key="`rep-${seleccionado.id}`" />

          <div class="acciones" v-if="!seleccionado.ot">
            <template v-if="seleccionado.estado !== 'cancelado'">
              <button class="act-btn act-btn--principal" v-can="'turno_gestionar'" @click="generarOt = seleccionado">Generar OT</button>
              <button class="act-btn" @click="$emit('ver-documentos-turno', seleccionado.id)"><AppIcon name="folder" /> Presupuestos y documentos</button>
              <button class="act-btn" v-can="'turno_gestionar'" @click="abrirLlamado"><AppIcon name="phone" /> Registrar llamado</button>
              <button v-if="seleccionado.estado !== 'confirmado'" class="act-btn" v-can="'turno_gestionar'" @click="confirmarDirecto"><AppIcon name="check" /> Marcar confirmado</button>
              <button class="act-btn" v-can="'turno_gestionar'" @click="editando = seleccionado; mostrarModalTurno = true">Reprogramar / editar</button>
              <button class="act-btn" v-can="'turno_gestionar'" @click="cambiarEstado('no_asistio')">No asistió</button>
              <button class="act-btn act-btn--peligro" v-can="'turno_gestionar'" @click="cancelando = seleccionado; motivoCancelacion = ''">Cancelar turno</button>
            </template>
            <p v-else class="sub">Turno cancelado. Para reagendar, programá uno nuevo.</p>
          </div>
          <div class="acciones" v-else>
            <button class="act-btn act-btn--principal" @click="$emit('ver-legajo', seleccionado.ot)"><AppIcon name="folder" /> Ver legajo de la OT {{ seleccionado.ot }}</button>
          </div>

          <h4>Historial del turno</h4>
          <ul class="linea-tiempo">
            <li v-for="e in (seleccionado.eventos || [])" :key="e.id">
              <span class="cuando">{{ fechaCorta(e.ts) }}</span>
              <span class="que"><strong>{{ nombreEvento(e.tipo) }}</strong><template v-if="e.detalle"> — {{ e.detalle }}</template></span>
              <span v-if="e.usuario" class="quien">{{ e.usuario }}</span>
            </li>
          </ul>
        </template>
      </main>
    </div>

    <!-- Registro de llamado -->
    <div v-if="llamando" class="modal-overlay" @click.self="llamando = null">
      <div class="modal-content" style="max-width: 460px;">
        <button class="close-btn" @click="llamando = null">&times;</button>
        <h3>Registrar llamado</h3>
        <p class="sub">{{ llamando.cliente }} · {{ llamando.telefono || 'sin teléfono cargado' }}</p>
        <div class="form-group">
          <label>Resultado</label>
          <select v-model="llamadoForm.resultado">
            <option value="confirmo">Confirmó el turno</option>
            <option value="no_atiende">No atendió / no se pudo contactar</option>
            <option value="reprogramar">Pidió reprogramar</option>
            <option value="cancelo">Canceló</option>
            <option value="otro">Otro</option>
          </select>
        </div>
        <div class="form-group"><label>Nota</label><input type="text" v-model="llamadoForm.nota" placeholder="Opcional" /></div>
        <div style="display: flex; gap: 10px; margin-top: 12px;">
          <button class="btn btn-success" :disabled="procesando" @click="guardarLlamado">Guardar</button>
          <button class="btn btn-secondary" @click="llamando = null">Cerrar</button>
        </div>
      </div>
    </div>

    <!-- Cancelación: exige motivo -->
    <div v-if="cancelando" class="modal-overlay" @click.self="cancelando = null">
      <div class="modal-content" style="max-width: 460px;">
        <button class="close-btn" @click="cancelando = null">&times;</button>
        <h3>Cancelar el turno</h3>
        <p class="sub">{{ cancelando.cliente }} · {{ cancelando.patente }} · {{ fechaLarga(cancelando.fecha_hora) }}</p>
        <div class="form-group"><label>Motivo *</label><input type="text" v-model="motivoCancelacion" placeholder="Ej: el cliente vendió la unidad" /></div>
        <div style="display: flex; gap: 10px; margin-top: 12px;">
          <button class="btn btn-danger" :disabled="motivoCancelacion.trim().length < 3 || procesando" @click="cambiarEstado('cancelado', motivoCancelacion.trim()); cancelando = null">Cancelar turno</button>
          <button class="btn btn-secondary" @click="cancelando = null">Volver</button>
        </div>
      </div>
    </div>

    <ModalTurno v-if="mostrarModalTurno" :turno="editando" @close="mostrarModalTurno = false" @guardado="turnoGuardado" />
    <ModalGenerarOT v-if="generarOt" :turno="generarOt" @close="generarOt = null" @creada="otCreada" />
  </div>
</template>

<script setup>
import TurnoRepuestos from './TurnoRepuestos.vue'
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { parseUtc } from '../../utils/fechas'
import ModalTurno from './ModalTurno.vue'
import BotonExportar from '../common/BotonExportar.vue'
import { nombreArchivoTurno } from '../../utils/exportar'
import ModalGenerarOT from './ModalGenerarOT.vue'

const props = defineProps({ turnoInicial: { type: Number, default: null } })
const emit = defineEmits(['resumen-cambio', 'ver-legajo', 'ver-documentos-turno'])
const { fetchJSON } = useApi()
const toast = useToast()

const ESTADOS = {
  sin_confirmar: { texto: 'Sin confirmar', ayuda: 'El cliente todavía no confirmó el turno.' },
  confirmado: { texto: 'Confirmado', ayuda: 'Confirmado por el cliente (o turno otorgado con poca antelación). Listo para generar la OT.' },
  reprogramar: { texto: 'Pidió reprogramar', ayuda: 'El cliente pidió otra fecha: modificá el turno.' },
  ot_creada: { texto: 'OT creada', ayuda: 'El cliente llegó y ya se generó la OT.' },
  no_asistio: { texto: 'No asistió', ayuda: 'No se presentó al turno.' },
  cancelado: { texto: 'Cancelado', ayuda: 'Turno cancelado.' }
}

const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const desde = ref(iso(new Date()))
// Vista: 7 días desde `desde`, o el mes calendario completo que contiene a `desde`.
const modo = ref('semana')
const hastaDe = (d) => {
  const f = new Date(`${d}T12:00:00`)
  if (modo.value === 'mes') return iso(new Date(f.getFullYear(), f.getMonth() + 1, 0, 12))
  f.setDate(f.getDate() + 6); return iso(f)
}
const hasta = computed(() => hastaDe(desde.value))

const turnos = ref([])
const colsExport = [
  { t: 'Turno', v: (t) => t.codigo || t.id },
  { t: 'Fecha y hora', v: (t) => { const d = parseUtc(t.fecha_hora); return d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) : '' } },
  { t: 'Patente', v: 'patente' }, { t: 'Unidad', v: 'unidad' }, { t: 'Cliente', v: 'cliente' }, { t: 'Tipo', v: 'tipo' }, { t: 'Estado', v: 'estado' },
  { t: 'Motivo', v: 'motivo' }, { t: 'Horas estimadas', v: 'horas_estimadas', tipo: 'numero' }, { t: 'Mecánico', v: 'mecanico_nombre' }, { t: 'OT', v: 'ot' }
]
// Ficha de UN turno (PDF o Excel): datos y historial. El archivo se llama {nro_turno}_{cliente}_{patente}.
const hojasTurno = (t) => [
  { nombre: 'Turno', columnas: [{ t: 'Dato', v: 0 }, { t: 'Valor', v: 1 }], filas: [
    ['Turno', t.codigo || t.id], ['Fecha y hora', fechaCorta(t.fecha_hora)], ['Estado', ESTADOS[t.estado]?.texto || t.estado], ['Tipo', t.tipo],
    ['Cliente', t.cliente], ['Patente', t.patente], ['Unidad', t.unidad], ['Chasis', t.chasis || ''],
    ['Contacto', t.contacto_nombre || ''], ['Teléfono', t.telefono || ''], ['Correo', t.correo || ''],
    ['Horas estimadas', t.horas_estimadas || 0], ['Mecánico previsto', t.mecanico_nombre || 'Sin asignar'], ['Km estimado', t.km_estimado ?? ''],
    ['Motivo', t.motivo || ''], ['OT', t.ot || '']] },
  { nombre: 'Historial', columnas: [{ t: 'Fecha', v: (e) => fechaCorta(e.ts) }, { t: 'Evento', v: (e) => nombreEvento(e.tipo) }, { t: 'Detalle', v: 'detalle' }, { t: 'Usuario', v: 'usuario' }], filas: t.eventos || [] }
]
const capacidad = ref([])
const cargando = ref(true)
const seleccionado = ref(null)
const procesando = ref(false)

const mostrarModalTurno = ref(false)
const editando = ref(null)
const generarOt = ref(null)
const llamando = ref(null)
const llamadoForm = ref({ resultado: 'confirmo', nota: '' })
const cancelando = ref(null)
const motivoCancelacion = ref('')

const textoRango = computed(() => {
  if (modo.value === 'mes') { const m = new Date(`${desde.value}T12:00:00`).toLocaleDateString('es-AR', { month: 'long' }); return `${m.charAt(0).toUpperCase()}${m.slice(1)} ${desde.value.slice(0, 4)}` }
  const f = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })
  return `${f(desde.value)} – ${f(hasta.value)}`
})

const diasConTurnos = computed(() => {
  const dias = []
  const cursor = new Date(`${desde.value}T12:00:00`)
  const cant = Math.round((new Date(`${hasta.value}T12:00:00`) - cursor) / 86400000) + 1
  for (let i = 0; i < cant; i++) {
    const fecha = iso(cursor)
    dias.push({ fecha, cap: capacidad.value.find(c => c.fecha === fecha), items: turnos.value.filter(t => t.dia === fecha) })
    cursor.setDate(cursor.getDate() + 1)
  }
  return dias
})

const diaAbierto = ref({})
const alternarDia = (f) => { diaAbierto.value = { ...diaAbierto.value, [f]: !diaAbierto.value[f] } }
const resumenCap = (c) => c && c.abierto
  ? `Capacidad ${redondear(c.horas_disponibles)} h (personas × horas productivas) · en taller ${redondear(c.horas_ot)} h · turnos ${redondear(c.horas_turnos)} h · libres ${redondear(c.horas_libres)} h`
  : 'Día sin atención'
// Ancho (en % de la capacidad) de cada tramo de la barra; el de turnos se apila después del de OT.
const pctDe = (horas, c, previo = 0) => c.horas_disponibles > 0 ? Math.max(0, Math.min(100 - (previo / c.horas_disponibles) * 100, (horas / c.horas_disponibles) * 100)) : 0
const redondear = (n) => Math.round((Number(n) || 0) * 10) / 10
const nombreDia = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'numeric' })
const hora = (v) => { const d = parseUtc(v); return d ? d.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false }) : '' }
const fechaLarga = (v) => { const d = parseUtc(v); return d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '' }
const fechaCorta = (v) => { const d = parseUtc(v); return d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) : '' }
const nombreEvento = (t) => ({
  creado: 'Turno programado', editado: 'Turno modificado', reprogramado: 'Turno reprogramado', llamado: 'Llamado al cliente',
  confirmado: 'Confirmado', sin_confirmar: 'Sin confirmar', reprogramar: 'Pidió reprogramar', cancelado: 'Cancelado',
  no_asistio: 'No asistió', ot_creada: 'OT creada', tarea_asignada: 'Tarea asignada'
}[t] || t)

// ── Buscador de turnos (todas las fechas) ──
const q = ref('')
const resultados = ref([])
const buscando = ref(false)
const abierto = ref(false)
const buscadorRef = ref(null)
let timerBusqueda = null
let pedidoBusqueda = 0     // descarta respuestas viejas si se escribe más rápido de lo que responde el servidor
const alEscribir = () => {
  abierto.value = true
  clearTimeout(timerBusqueda)
  if (q.value.trim().length < 2) { resultados.value = []; buscando.value = false; return }
  buscando.value = true
  timerBusqueda = setTimeout(async () => {
    const mio = ++pedidoBusqueda
    try { const r = await fetchJSON(`/turnos/buscar?q=${encodeURIComponent(q.value.trim())}`); if (mio === pedidoBusqueda) resultados.value = r }
    catch (err) { if (mio === pedidoBusqueda) { resultados.value = []; toast.error(errMsg(err)) } }
    finally { if (mio === pedidoBusqueda) buscando.value = false }
  }, 300)
}
const cerrarBusqueda = () => { abierto.value = false }
// Lleva la agenda al día del turno y lo abre.
const irAlTurno = async (r) => {
  abierto.value = false
  const d = parseUtc(r.fecha_hora)
  if (d) desde.value = iso(d)
  await cargar()
  try { await seleccionar(r) } catch (e) { /* si no se pudo abrir, queda en el día */ }
}
const clickAfuera = (ev) => { if (buscadorRef.value && !buscadorRef.value.contains(ev.target)) abierto.value = false }
onMounted(() => document.addEventListener('click', clickAfuera))
onBeforeUnmount(() => { document.removeEventListener('click', clickAfuera); clearTimeout(timerBusqueda) })

const cargar = async () => {
  cargando.value = true
  try {
    const [t, c] = await Promise.all([
      fetchJSON(`/turnos?desde=${desde.value}&hasta=${hasta.value}`),
      fetchJSON(`/turnos/capacidad?desde=${desde.value}&hasta=${hasta.value}`)
    ])
    turnos.value = t
    capacidad.value = c.dias
    if (seleccionado.value) {
      const actual = t.find(x => x.id === seleccionado.value.id)
      if (actual) await seleccionar(actual); else seleccionado.value = null
    }
    emit('resumen-cambio')
  } catch (err) { toast.error('Error cargando turnos: ' + errMsg(err)) }
  finally { cargando.value = false }
}

// Trae el detalle completo (con su historial) del turno elegido.
const seleccionar = async (t) => {
  try { seleccionado.value = await fetchJSON(`/turnos/${t.id}`) } catch (err) { toast.error(errMsg(err)) }
}

const moverSemana = (dias) => { const f = new Date(`${desde.value}T12:00:00`); f.setDate(f.getDate() + dias); desde.value = iso(f); seleccionado.value = null; cargar() }
const primeroDelMes = (d) => { const f = new Date(`${d}T12:00:00`); return iso(new Date(f.getFullYear(), f.getMonth(), 1, 12)) }
const mover = (sentido) => {
  if (modo.value === 'semana') return moverSemana(7 * sentido)
  const f = new Date(`${desde.value}T12:00:00`)
  desde.value = iso(new Date(f.getFullYear(), f.getMonth() + sentido, 1, 12)); seleccionado.value = null; cargar()
}
const cambiarModo = (m) => {
  if (modo.value === m) return
  modo.value = m
  desde.value = m === 'mes' ? primeroDelMes(desde.value) : iso(new Date())
  seleccionado.value = null; cargar()
}
const irAHoy = () => { desde.value = modo.value === 'mes' ? primeroDelMes(iso(new Date())) : iso(new Date()); seleccionado.value = null; cargar() }

const abrirNuevo = () => { editando.value = null; mostrarModalTurno.value = true }
const turnoGuardado = () => { mostrarModalTurno.value = false; cargar() }
const otCreada = (ot) => { generarOt.value = null; cargar(); emit('ver-legajo', ot) }

const abrirLlamado = () => { llamando.value = seleccionado.value; llamadoForm.value = { resultado: 'confirmo', nota: '' } }
const guardarLlamado = async () => {
  procesando.value = true
  try {
    await fetchJSON(`/turnos/${llamando.value.id}/llamado`, { method: 'POST', body: JSON.stringify(llamadoForm.value) })
    toast.success('Llamado registrado')
    llamando.value = null
    await cargar()
  } catch (err) { toast.error(errMsg(err)) }
  finally { procesando.value = false }
}

const confirmarDirecto = () => cambiarEstado('confirmado')

const cambiarEstado = async (estado, motivo = '') => {
  procesando.value = true
  try {
    await fetchJSON(`/turnos/${seleccionado.value.id}/estado`, { method: 'POST', body: JSON.stringify({ estado, motivo, via: 'asesor' }) })
    toast.success('Turno actualizado')
    await cargar()
  } catch (err) { toast.error(errMsg(err)) }
  finally { procesando.value = false }
}

// Si se llega con un turno puntual (desde el inicio), la semana se posiciona en su fecha y se abre.
onMounted(async () => {
  if (props.turnoInicial) {
    try {
      const t = await fetchJSON(`/turnos/${props.turnoInicial}`)
      const d = parseUtc(t.fecha_hora)
      if (d) desde.value = iso(d)
      await cargar()
      await seleccionar(t)
      return
    } catch (e) { /* si no existe, se muestra la semana actual */ }
  }
  cargar()
})
defineExpose({ cargar, abrirNuevo })
</script>

<style scoped>
.buscador { position: relative; margin-bottom: 12px; max-width: 520px; }
.buscador__lupa { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
.buscador__input { padding-left: 34px; width: 100%; }
.buscador__res { position: absolute; z-index: 30; left: 0; right: 0; top: calc(100% + 4px); max-height: 60vh; overflow-y: auto; background: var(--surface); border: 1px solid var(--border-soft); border-radius: 10px; box-shadow: 0 8px 24px rgba(0, 0, 0, .25); }
.buscador__msg { margin: 0; padding: 12px; color: var(--muted); font-size: .88rem; }
.buscador__fila { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; border: 0; border-bottom: 1px solid var(--border-soft); background: transparent; color: var(--text); padding: 10px 12px; cursor: pointer; min-height: 48px; }
.buscador__fila:hover { background: var(--border-soft); }
.buscador__cuando { font-size: .8rem; color: var(--muted); white-space: nowrap; }
.buscador__quien { flex: 1; display: grid; min-width: 0; }
.buscador__quien small { color: var(--muted); }
.buscador__est { font-size: .75rem; color: var(--muted); white-space: nowrap; }
.cabecera { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 12px; }
.rango { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.modo { display: inline-flex; gap: 4px; margin-left: 8px; }
.rango__texto { font-weight: 600; margin-left: 6px; }
.sub { font-size: 0.82rem; color: var(--text-soft); }

.panel { display: grid; grid-template-columns: minmax(280px, 360px) 1fr; gap: 16px; align-items: start; }
@media (max-width: 860px) { .panel { grid-template-columns: 1fr; } }

.lista { border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: 6px; max-height: 76vh; overflow-y: auto; }
.dia { padding: 8px 6px 4px; border-bottom: 1px solid var(--border-soft); }
/* Encabezado del día: botón que despliega el detalle por persona */
.dia__cab { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; width: 100%; padding: 2px 0; border: none; background: transparent; font: inherit; color: inherit; cursor: pointer; text-align: left; }
.dia__cab:disabled { cursor: default; }
.dia__chev { color: var(--muted); align-self: center; }
.dia__nombre { font-weight: 700; }

.dia__cap { margin-left: auto; font-size: 0.8rem; font-weight: 650; color: var(--status-progress-text); }
.dia__cap small { font-weight: 500; color: var(--muted); }
.dia__cap--excedido { color: var(--warning); font-weight: 700; }
.dia__cerrado { font-size: 0.78rem; color: var(--muted); }
.dia__vacio { font-size: 0.82rem; color: var(--muted); margin: 4px 0; }

.barra { display: flex; height: 6px; background: var(--border-soft); border-radius: 4px; margin: 4px 0 6px; overflow: hidden; }
.barra__ot { background: var(--muted); opacity: 0.7; }
.barra__turnos { background: var(--success); }
.barra__turnos--excedida { background: var(--amber); }
.dia__detalle { margin: 0 0 8px; padding: 8px 10px; background: var(--surface-sub); border-radius: 8px; font-size: 0.8rem; }
.dia__tot { display: flex; flex-direction: column; gap: 2px; color: var(--text-soft); margin-bottom: 8px; }
.k { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 6px; }
.k--ot { background: var(--muted); opacity: 0.7; }
.k--turnos { background: var(--success); }
.personas { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.personas li { display: grid; grid-template-columns: 1fr 70px 44px; align-items: center; gap: 8px; }
.personas__n small { color: var(--muted); }
.personas__b { height: 5px; background: var(--border-soft); border-radius: 3px; overflow: hidden; }
.personas__b i { display: block; height: 100%; background: var(--success); }
.personas__b i.personas__b--lleno { background: var(--amber); }
.personas__l { text-align: right; font-weight: 650; color: var(--status-progress-text); }
.personas__l--cero { color: var(--status-danger-text); }
.dia__ausentes { margin: 4px 0 0; padding: 3px 8px; font-size: .78rem; border-radius: 6px; background: var(--status-warn-bg); color: var(--status-warn-text); display: flex; gap: 6px; align-items: center; }
.personas__aus { grid-column: 2 / 4; justify-self: stretch; text-align: center; font-size: .74rem; padding: 1px 6px; border-radius: 999px; background: var(--status-warn-bg); color: var(--status-warn-text); }
.personas__oc { grid-column: 1 / -1; color: var(--muted); margin-top: -3px; }

.item { display: flex; align-items: flex-start; gap: 4px; width: 100%; text-align: left; padding: 7px 8px; margin: 2px 0; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--text); font: inherit; cursor: pointer; }
.item:hover { background: var(--hover-row); }
.item--sel { background: var(--primary-light); border-color: var(--primary); }
.item__txt { display: grid; gap: 1px; min-width: 0; }
.item__l1 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.item__l2 { font-size: 0.84rem; color: var(--text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item__l3 { font-size: 0.76rem; color: var(--text-soft); }

/* Estado = punto de color + texto. Mismos colores en lista, detalle y leyenda. */
.dot { width: 10px; height: 10px; border-radius: 50%; background: var(--muted); flex-shrink: 0; display: inline-block; margin: 5px 6px 0 0; }
.chip .dot { margin: 0 6px 0 0; }
.dot--sin_confirmar { background: var(--amber); }
.dot--confirmado { background: var(--success); }
.dot--reprogramar { background: var(--violet); }
.dot--ot_creada { background: var(--primary); }
.dot--no_asistio { background: var(--muted); }
.dot--cancelado { background: var(--danger); }

.prio { padding: 1px 8px; border-radius: 10px; font-size: 0.72rem; font-weight: 700; background: var(--warning-light); color: var(--warning); }
.prio--retrabajo { background: var(--danger-light); color: var(--danger); }

.leyenda { margin: 10px 6px 4px; font-size: 0.82rem; }
.leyenda summary { cursor: pointer; font-weight: 600; color: var(--text-soft); }
.leyenda ul { list-style: none; padding: 6px 0 0; margin: 0; display: grid; gap: 2px; }
.leyenda li { display: flex; align-items: center; }
.leyenda .dot { margin: 0 6px 0 0; }

.detalle { border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: 16px; min-height: 260px; }
.det-cab__fila { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.det-cab__hora { font-size: 1.1rem; font-weight: 700; }
.det-cab__unidad { margin: 8px 0 0; }
.datos { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin: 14px 0 8px; }
.datos div { display: grid; }
.datos small, .motivo small { color: var(--text-soft); display: block; }
.motivo { margin: 6px 0; }

.acciones { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0; }
.act-btn { flex: 1 1 150px; min-height: 40px; padding: 8px 14px; border: 1px solid var(--border); border-radius: 8px; background: transparent; color: var(--text); font: inherit; font-size: 0.88rem; font-weight: 600; cursor: pointer; transition: background 0.15s; }
.act-btn:hover { background: var(--hover-row); }
.act-btn--principal { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
.act-btn--principal:hover { filter: brightness(1.08); background: var(--primary); }
.act-btn--peligro { color: var(--danger); border-color: var(--danger); }
.act-btn:focus-visible, .item:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }

h4 { margin: 14px 0 6px; }
.linea-tiempo { list-style: none; margin: 0; padding: 0; border-left: 2px solid var(--border); }
.linea-tiempo li { display: grid; grid-template-columns: 120px 1fr auto; gap: 8px; padding: 3px 0 3px 10px; font-size: 0.88rem; }
.linea-tiempo .cuando, .linea-tiempo .quien { color: var(--text-soft); font-size: 0.8rem; }
.item__nro { color: var(--text-soft); font-size: .72rem; }
.det-cab__nro { font-size: .9rem; }
.det-cab__exp { margin-top: 6px; }
</style>
