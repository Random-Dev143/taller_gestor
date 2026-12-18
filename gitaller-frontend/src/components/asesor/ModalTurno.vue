<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content modal-large">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>{{ esEdicion ? 'Modificar turno' : 'Nuevo turno' }}</h2>

      <form @submit.prevent="guardar">
        <!-- 1. Cuándo y cuánto: de acá sale la disponibilidad -->
        <section class="form-section">
          <h3>El turno</h3>
          <div class="form-grid">
            <div class="form-group">
              <label>Fecha y hora *</label>
              <input type="datetime-local" v-model="form.fecha_hora" required @change="revisarCapacidad" />
            </div>
            <div class="form-group">
              <label>Tipo de turno</label>
              <select v-model="form.tipo" @change="revisarCapacidad">
                <option value="normal">Normal</option>
                <option value="garantia">Garantía (prioridad)</option>
                <option value="retrabajo">Retrabajo (prioridad)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Horas estimadas</label>
              <input type="number" step="0.5" min="0" v-model.number="form.horas_estimadas" @input="revisarCapacidad" />
            </div>
            <div class="form-group">
              <label>Km estimado <small class="sub">(opcional)</small></label>
              <input type="text" inputmode="numeric" v-model="form.km_estimado" placeholder="Ej: 45000" />
            </div>
            <div class="form-group span-full">
              <label class="check-diag"><input type="checkbox" v-model="form.requiere_diagnostico" /> Lleva diagnóstico <small class="sub">(destildalo en un servicio ligero: el tablero no lo frena esperando el diagnóstico)</small></label>
            </div>
            <div class="form-group span-full">
              <label>Motivo del turno</label>
              <textarea v-model="form.motivo" rows="2" class="form-control" placeholder="Ej: Service de 40.000 km + ruido en tren delantero"></textarea>
            </div>
          </div>
        </section>

        <!-- 2. Quién lo hace: se ve cuántas horas libres tiene cada uno ese día (personas × horas, menos OT y turnos) -->
        <section class="form-section">
          <h3>Quién lo hace <small class="sub">(opcional: sirve para planificar quién puede hacer el trabajo)</small></h3>
          <div v-if="disp && disp.abierto" class="personas" role="group" aria-label="Disponibilidad del día">
            <button type="button" class="persona" :class="{ 'persona--on': !form.mecanico_legajo }" @click="elegirMecanico('')">
              <strong>Sin asignar</strong><span class="persona__libres">lo define el jefe</span>
            </button>
            <button v-for="p in personasOrdenadas" :key="p.legajo" type="button" class="persona"
              :class="{ 'persona--on': form.mecanico_legajo === p.legajo, 'persona--justo': p.libres > 0 && p.libres < horasNecesarias, 'persona--lleno': p.libres <= 0 }"
              :title="p.ocupado_con.length ? `Ocupado con: ${p.ocupado_con.map(o => `OT ${o.ot} (${o.horas} h)`).join(', ')}` : ''"
              @click="elegirMecanico(p.legajo)">
              <strong>{{ p.nombre }}<small v-if="p.rol === 'jefe'"> · jefe</small></strong>
              <span class="persona__libres num">{{ p.libres }} h libres</span>
              <small v-if="p.ocupado_con.length" class="persona__oc">OT {{ p.ocupado_con.map(o => o.ot).join(', ') }}</small>
            </button>
          </div>
          <p v-else-if="disp && !disp.abierto" class="sub">El taller no trabaja ese día.</p>
          <p v-else class="sub">Elegí la fecha para ver quién tiene lugar ese día.</p>
          <p v-if="avisoMecanico" class="aviso aviso--alerta">{{ avisoMecanico }}</p>
          <p v-if="sugerencia" class="aviso aviso--info">{{ sugerencia }}</p>
          <p v-if="avisoCapacidad" class="aviso" :class="avisoCapacidad.nivel === 'alerta' ? 'aviso--alerta' : 'aviso--info'">{{ avisoCapacidad.texto }}</p>
          <p v-if="sinConfirmacion" class="aviso aviso--info">
            Se otorga con 1 día o menos de antelación: <strong>no necesita confirmación</strong> y queda confirmado.
          </p>
        </section>

        <!-- 3. Cliente y unidad -->
        <section class="form-section">
          <h3>Cliente y unidad</h3>
          <div class="form-grid">
            <div class="form-group">
              <label>Patente *</label>
              <input type="text" v-model="form.patente" @blur="buscarPatente" required placeholder="Ej: AB123CD" />
            </div>
            <div class="form-group" style="position: relative;">
              <label>Cliente *</label>
              <input type="text" v-model="form.cliente" @input="buscarClientes" required style="text-transform: uppercase;" autocomplete="off" />
              <ul v-if="clientesSugeridos.length > 0" class="autocomplete-list">
                <li v-for="c in clientesSugeridos" :key="c.id" @click="seleccionarCliente(c)">
                  <strong>{{ c.nombre }}</strong> <span class="sub">{{ c.telefono || '' }}</span>
                </li>
              </ul>
            </div>
            <div class="form-group">
              <label>Vehículos del cliente</label>
              <select v-model="unidadElegida" :disabled="unidadesCliente.length === 0" @change="onElegirUnidad($event.target.value)">
                <option value="">{{ unidadesCliente.length === 0 ? 'Elegí un cliente de la lista' : `${unidadesCliente.length} vehículo(s) registrados` }}</option>
                <option v-for="u in unidadesCliente" :key="u.patente" :value="u.patente">{{ u.patente }} · {{ $modelo(u.unidad) }}</option>
              </select>
            </div>
            <div class="form-group">
              <label>Unidad *</label>
              <input type="text" v-model="form.unidad" required placeholder="Marca TIPO, MODELO" />
            </div>
            <div class="form-group">
              <label>Chasis <small class="sub">(se puede completar después)</small></label>
              <input type="text" v-model="form.chasis" />
            </div>
          </div>
        </section>

        <!-- 4. Contacto -->
        <section class="form-section">
          <h3>Contacto</h3>
          <div class="form-grid">
            <div class="form-group">
              <label>Nombre</label>
              <input type="text" v-model="form.contacto_nombre" />
            </div>
            <div class="form-group">
              <label>Teléfono</label>
              <input type="tel" v-model="form.telefono" placeholder="Ej: +54 9 11 2233-4455" />
            </div>
            <div class="form-group">
              <label>Correo</label>
              <input type="email" v-model="form.correo" />
            </div>
          </div>
        </section>

        <div style="display: flex; gap: 10px; margin-top: 12px;">
          <button type="submit" class="btn btn-success" :disabled="enviando">{{ enviando ? 'Guardando...' : (esEdicion ? 'Guardar cambios' : 'Programar turno') }}</button>
          <button type="button" class="btn btn-secondary" @click="$emit('close')">Cancelar</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { utcAInputLocal, fechaParaGuardar } from '../../utils/fechas'

const props = defineProps({ turno: { type: Object, default: null } })
const emit = defineEmits(['close', 'guardado'])
const { fetchJSON } = useApi()
const toast = useToast()

const esEdicion = computed(() => !!props.turno)
const t = props.turno || {}
const form = ref({
  fecha_hora: utcAInputLocal(t.fecha_hora) || '',
  tipo: t.tipo || 'normal',
  patente: t.patente || '', cliente: t.cliente || '', unidad: t.unidad || '', chasis: t.chasis || '',
  contacto_nombre: t.contacto_nombre || '', telefono: t.telefono || '', correo: t.correo || '',
  horas_estimadas: t.horas_estimadas || 0, km_estimado: t.km_estimado ?? '', motivo: t.motivo || '',
  mecanico_legajo: t.mecanico_legajo || '',
  // Por defecto lleva diagnóstico: solo un servicio ligero se destilda.
  requiere_diagnostico: props.turno ? !!t.requiere_diagnostico : true
})
const enviando = ref(false)
const clientesSugeridos = ref([])
const unidadesCliente = ref([])
const unidadElegida = ref('')
const avisoCapacidad = ref(null)
const disp = ref(null)
let searchTimeout = null

const normalizarPatente = (p) => p.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()

// Mismo criterio que el backend: 1 día o menos de antelación = sin confirmación.
const sinConfirmacion = computed(() => {
  if (!form.value.fecha_hora) return false
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  const dia = new Date(form.value.fecha_hora); dia.setHours(0, 0, 0, 0)
  return Math.round((dia - hoy) / 86400000) <= 1
})

// Al elegir una unidad que ya existe se completa TODO lo que se sabe de ella: modelo, chasis y contacto
// (el contacto de la unidad; si no tiene, el del cliente). Reemplaza lo de la unidad anterior, pero nunca pisa con vacío.
const completarDesdeUnidad = (u) => {
  const poner = (campo, valor) => { if (valor) form.value[campo] = valor }
  poner('unidad', u.unidad)
  form.value.chasis = u.chasis || ''
  form.value.contacto_nombre = [u.contacto_nombre, u.contacto_apellido].filter(Boolean).join(' ')
  form.value.telefono = u.telefono || u.cliente_telefono || ''
  form.value.correo = u.correo || u.cliente_correo || ''
}

const buscarPatente = async () => {
  form.value.patente = normalizarPatente(form.value.patente)
  if (form.value.patente.length < 3) return
  try {
    const u = await fetchJSON(`/unidades/${encodeURIComponent(form.value.patente)}`)
    if (u) {
      form.value.cliente = u.cliente || form.value.cliente
      completarDesdeUnidad(u)
      toast.info(`Datos autocompletados para ${form.value.patente}`, 2500)
    }
  } catch (err) { /* patente nueva: se completa a mano */ }
}

const buscarClientes = () => {
  form.value.cliente = form.value.cliente.toUpperCase()
  unidadesCliente.value = []
  unidadElegida.value = ''
  clearTimeout(searchTimeout)
  if (form.value.cliente.length < 2) { clientesSugeridos.value = []; return }
  searchTimeout = setTimeout(async () => {
    try { clientesSugeridos.value = await fetchJSON(`/unidades/clientes/buscar?q=${encodeURIComponent(form.value.cliente)}`) } catch (e) { /* sin sugerencias */ }
  }, 300)
}

const seleccionarCliente = async (c) => {
  form.value.cliente = c.nombre
  if (!form.value.telefono && c.telefono) form.value.telefono = c.telefono
  clientesSugeridos.value = []
  try { unidadesCliente.value = await fetchJSON(`/unidades/cliente/${c.id}`) } catch (e) { unidadesCliente.value = [] }
}

const onElegirUnidad = (patente) => {
  const u = unidadesCliente.value.find(x => x.patente === patente)
  if (!u) return
  form.value.patente = u.patente
  completarDesdeUnidad(u)
  if (u.ultimo_kilometraje && !form.value.km_estimado) form.value.km_estimado = String(u.ultimo_kilometraje).replace(/[^\d]/g, '')
}

// ─── Disponibilidad del día ─────────────────────────────────────────
// Capacidad = (mecánicos + jefe) × horas productivas, menos el trabajo que ya está en el taller y los
// otros turnos. Todo es informativo: nunca bloquea (las garantías y retrabajos pueden ser sobreturno).
const horasNecesarias = computed(() => Number(form.value.horas_estimadas) || 0)
const personasOrdenadas = computed(() => [...(disp.value?.personas || [])].sort((a, b) => b.libres - a.libres))
const fechaTexto = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'numeric' })

const seleccionada = computed(() => personasOrdenadas.value.find(p => p.legajo === form.value.mecanico_legajo))
const avisoMecanico = computed(() => {
  const p = seleccionada.value; if (!p || !horasNecesarias.value) return ''
  if (p.libres <= 0) return `${p.nombre} no tiene horas libres ese día${p.ocupado_con.length ? ` (está con la OT ${p.ocupado_con.map(o => o.ot).join(', ')})` : ''}. El trabajo empezaría cuando se libere.`
  if (p.libres < horasNecesarias.value) return `${p.nombre} tiene ${p.libres} h libres ese día y el trabajo lleva ${horasNecesarias.value} h: el resto pasaría al día siguiente.`
  return ''
})
const sugerencia = computed(() => {
  const d = disp.value; if (!d || !d.abierto || !horasNecesarias.value) return ''
  const p = form.value.mecanico_legajo ? d.primer_dia_del_mecanico : d.primer_dia_con_lugar
  if (!p || p.fecha === d.fecha) return ''
  const necesita = form.value.mecanico_legajo ? !seleccionada.value || seleccionada.value.libres < Math.min(horasNecesarias.value, d.horas_productivas) : d.horas_libres < Math.min(horasNecesarias.value, d.horas_productivas)
  return necesita ? `El primer día con lugar para ${Math.min(horasNecesarias.value, d.horas_productivas)} h${form.value.mecanico_legajo ? ' de ' + p.nombre : ''} es el ${fechaTexto(p.fecha)}${form.value.mecanico_legajo ? '' : ' (' + p.nombre + ')'}.` : ''
})

const elegirMecanico = (legajo) => { form.value.mecanico_legajo = form.value.mecanico_legajo === legajo ? '' : legajo; revisarCapacidad() }

let timerDisp = null
const revisarCapacidad = () => { clearTimeout(timerDisp); timerDisp = setTimeout(consultarDisponibilidad, 250) }
const consultarDisponibilidad = async () => {
  avisoCapacidad.value = null
  if (!form.value.fecha_hora) { disp.value = null; return }
  const fecha = form.value.fecha_hora.slice(0, 10)
  const q = new URLSearchParams({ fecha, horas: horasNecesarias.value })
  if (form.value.mecanico_legajo) q.set('mecanico', form.value.mecanico_legajo)
  if (esEdicion.value) q.set('excluirTurno', props.turno.id)
  try {
    const d = await fetchJSON(`/turnos/disponibilidad?${q.toString()}`)
    disp.value = d
    if (!d.abierto) { avisoCapacidad.value = { nivel: 'alerta', texto: 'Ese día el taller está cerrado (domingo, sábado sin atención o feriado).' }; return }
    if (form.value.tipo !== 'normal') {
      avisoCapacidad.value = { nivel: 'info', texto: 'Garantías y retrabajos tienen prioridad: se pueden dar como sobreturno.' }
      return
    }
    if (horasNecesarias.value > d.horas_libres) {
      avisoCapacidad.value = { nivel: 'alerta', texto: `Ese día quedan ${d.horas_libres} h libres de ${d.horas_disponibles} h y el turno necesita ${horasNecesarias.value} h. Podés darlo igual.` }
    } else {
      avisoCapacidad.value = { nivel: 'info', texto: `Ese día quedan ${d.horas_libres} h libres de ${d.horas_disponibles} h (mecánicos y jefe, menos el trabajo en curso y otros turnos).` }
    }
  } catch (e) { /* el aviso es opcional */ }
}

const guardar = async () => {
  enviando.value = true
  try {
    const payload = { ...form.value, patente: normalizarPatente(form.value.patente) }
    payload.fecha_hora = esEdicion.value
      ? fechaParaGuardar(form.value.fecha_hora, props.turno.fecha_hora)
      : new Date(form.value.fecha_hora).toISOString()
    if (esEdicion.value) {
      await fetchJSON(`/turnos/${props.turno.id}`, { method: 'PUT', body: JSON.stringify(payload) })
      toast.success('Turno actualizado')
    } else {
      const r = await fetchJSON('/turnos', { method: 'POST', body: JSON.stringify(payload) })
      toast.success(r.estado === 'confirmado' ? 'Turno programado (no necesita confirmación)' : 'Turno programado: queda sin confirmar')
    }
    emit('guardado')
  } catch (err) { toast.error(errMsg(err)) }
  finally { enviando.value = false }
}

watch(() => form.value.patente, (p) => { if (unidadElegida.value && p !== unidadElegida.value) unidadElegida.value = '' })
consultarDisponibilidad()
</script>

<style scoped>
.sub { font-size: 0.8rem; color: var(--text-soft); font-weight: normal; }
.autocomplete-list {
  position: absolute; top: 100%; left: 0; right: 0;
  background: var(--surface); border: 1px solid var(--border); border-radius: 4px;
  box-shadow: var(--shadow-sm); list-style: none; padding: 0; margin: 4px 0 0 0;
  z-index: 1000; max-height: 180px; overflow-y: auto;
}
.autocomplete-list li { padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border-soft); display: flex; justify-content: space-between; }
.autocomplete-list li:hover { background: var(--primary-light); color: var(--primary-text); }
.aviso { margin: 10px 0 0; padding: 8px 12px; border-radius: 6px; font-size: 0.88rem; border: 1px solid var(--border); }
.aviso--info { background: var(--primary-light); color: var(--text); }
.aviso--alerta { background: var(--warning-light); border-color: var(--warning); color: var(--text); }
.check-diag { display: flex; gap: 8px; align-items: center; cursor: pointer; }
.check-diag input { width: auto; }
.form-section > h3 .sub { text-transform: none; letter-spacing: 0; font-weight: 500; }
.personas { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; }
.persona {
  display: grid; gap: 1px; text-align: left; padding: 9px 12px; cursor: pointer;
  background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: 8px; font: inherit;
  transition: border-color 0.12s, background-color 0.12s;
}
.persona:hover { border-color: var(--muted); }
.persona strong { font-size: 0.88rem; }
.persona strong small { font-weight: 500; color: var(--muted); }
.persona__libres { font-size: 0.8rem; color: var(--status-progress-text); font-weight: 600; }
.persona__oc { color: var(--muted); font-size: 0.74rem; }
.persona--justo .persona__libres { color: var(--status-warn-text); }
.persona--lleno { background: var(--surface-sub); }
.persona--lleno .persona__libres { color: var(--status-danger-text); }
.persona--on { border-color: var(--primary-text); background: var(--primary-light); box-shadow: 0 0 0 1px var(--primary-text); }
</style>
