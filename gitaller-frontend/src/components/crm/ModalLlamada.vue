<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content" style="max-width: 520px;">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>{{ textoSeguimiento(s.tipo) }}</h2>
      <p class="ml__quien">
        <strong>{{ s.cliente || 'Cliente sin nombre' }}</strong>
        <span v-if="s.patente" class="patente">{{ s.patente }}</span>
        <span v-if="s.unidad" class="sub" :title="$unidadCompleta(s.unidad)">{{ $modelo(s.unidad) }}</span>
      </p>
      <p class="ml__tel">
        <AppIcon name="phone" />
        <template v-if="s.telefono">
          <a :href="'tel:' + s.telefono">{{ s.telefono }}</a>
          <a v-if="wa" :href="wa" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">WhatsApp</a>
        </template>
        <span v-else class="sub">Sin teléfono cargado</span>
        <span v-if="s.contacto" class="sub"> · {{ s.contacto }}</span>
      </p>

      <ul class="ml__datos">
        <li v-if="s.tipo === 'servicio' || s.tipo === 'pdi'">
          Vence el <strong>{{ fechaCorta(s.datos.vence) }}</strong> {{ MOTIVOS_VENCIMIENTO[s.datos.motivo] || '' }}.
          <template v-if="s.datos.ultimo">Último servicio: {{ fechaCorta(s.datos.ultimo.fecha) }}<template v-if="s.datos.ultimo.ot"> (OT {{ s.datos.ultimo.ot }})</template><template v-if="s.datos.ultimo.km"> · {{ s.datos.ultimo.km.toLocaleString('es-AR') }} km</template>.</template>
          <template v-else>Sin servicio registrado: se cuenta desde la entrega ({{ fechaCorta(s.datos.base) }}).</template>
          <template v-if="s.datos.km_dia"> Hace unos {{ s.datos.km_dia }} km por día.</template>
        </li>
        <li v-if="s.tipo === 'presupuesto'">Presupuesto pendiente<template v-if="s.datos.monto"> por {{ moneda(s.datos.monto) }}</template>, sin turno ni orden de trabajo abierta.</li>
        <li v-if="s.tipo === 'encuesta'">Servicio controlado en la OT <strong>{{ s.ot }}</strong>. Llamar para saber cómo fue la atención.</li>
        <li v-if="s.tipo === 'inactivo'">
          Hace <strong>{{ s.datos.meses_sin_venir }} meses</strong> que no viene (última visita {{ fechaCorta(s.datos.ultima_visita) }}).
          Antes venía seguido: {{ s.datos.visitas_previas }} visitas en el año previo<template v-if="s.datos.facturado">, {{ moneda(s.datos.facturado) }} facturados en total</template>.
          Preguntar qué pasó y si podemos ayudarlo.
        </li>
        <li>Llamada prevista: {{ fechaCorta(s.fecha_objetivo) }}<template v-if="s.intentos"> · {{ s.intentos }} intento(s) sin respuesta</template></li>
      </ul>

      <!-- Encuesta: la nota de 1 a 10 -->
      <template v-if="s.tipo === 'encuesta'">
        <div class="form-group">
          <label>Nota que dio el cliente (1 a 10)</label>
          <div class="ml__notas" role="radiogroup" aria-label="Nota">
            <button v-for="n in 10" :key="n" type="button" role="radio" :aria-checked="nota === n" class="ml__nota" :class="[categoriaNps(n), { on: nota === n }]" @click="nota = n">{{ n }}</button>
          </div>
          <small v-if="nota" class="sub">{{ textoCategoriaNps(categoriaNps(nota)) }}</small>
        </div>
        <div class="form-group">
          <label for="ml-com">Comentario</label>
          <textarea id="ml-com" v-model="comentario" rows="2" maxlength="600" placeholder="Qué dijo el cliente (obligatorio para detractores)"></textarea>
        </div>
        <p v-if="error" class="error-msg">{{ error }}</p>
        <div class="ml__acc">
          <button class="btn btn-primary" :disabled="enviando || !nota" @click="cargarEncuesta">Guardar respuesta</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('no_atiende')">No atiende</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('rechazo')">No quiere responder</button>
        </div>
      </template>

      <!-- Resto: resultado de la llamada -->
      <template v-else>
        <div class="form-group">
          <label for="ml-nota">Nota de la llamada</label>
          <input id="ml-nota" type="text" v-model="notaTxt" maxlength="500" placeholder="Opcional" />
        </div>
        <div v-if="verFecha" class="form-group">
          <label for="ml-fecha">¿Cuándo volver a llamar?</label>
          <input id="ml-fecha" type="date" v-model="fecha" :min="hoy" />
        </div>
        <p v-if="error" class="error-msg">{{ error }}</p>
        <div class="ml__acc">
          <button class="btn btn-primary" :disabled="enviando" @click="contacto('agendo')">Agendó un turno</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('no_atiende')">No atiende</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="volver">Volver a llamar…</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('rechazo')">No quiere</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('no_corresponde')">No corresponde</button>
        </div>
        <router-link v-if="s.patente" class="sub ml__turno" :to="{ path: '/turnos', query: { patente: s.patente } }">Ir a la agenda de turnos →</router-link>
      </template>

      <div v-if="historial.length" class="ml__hist">
        <h3>Llamadas anteriores</h3>
        <ul><li v-for="(h, i) in historial" :key="i"><strong>{{ textoResultado(h.resultado) }}</strong> · {{ fechaHora(h.fecha) }} · {{ h.usuario }}<template v-if="h.nota"> — {{ h.nota }}</template></li></ul>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import AppIcon from '../common/AppIcon.vue'
import { textoSeguimiento, MOTIVOS_VENCIMIENTO, categoriaNps, textoCategoriaNps, enlaceWhatsapp } from '../../utils/crm.js'
import { hoyIso, fechaCorta } from '../../utils/esperas.js'
import { parseUtc } from '../../utils/fechas'
import { moneda } from '../../utils/formato'

const props = defineProps({ seguimiento: { type: Object, required: true } })
const emit = defineEmits(['close', 'hecho'])
const s = props.seguimiento
const { fetchJSON } = useApi()
const toast = useToast()

const hoy = hoyIso()
const notaTxt = ref(''), fecha = ref(''), verFecha = ref(false), error = ref(''), enviando = ref(false)
const nota = ref(0), comentario = ref('')
const historial = ref([])
const wa = computed(() => enlaceWhatsapp(s.telefono))
const TXT = { agendo: 'Agendó turno', no_atiende: 'No atiende', volver_a_llamar: 'Volver a llamar', rechazo: 'No quiere', no_corresponde: 'No corresponde', encuesta: 'Encuesta' }
const textoResultado = (r) => TXT[r] || r
const fechaHora = (v) => (parseUtc(v) ? parseUtc(v).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '')

onMounted(async () => {
  try { historial.value = await fetchJSON(`/crm/seguimientos/${s.id}/historial`) } catch (_) { /* el historial es accesorio */ }
})

const enviar = async (ruta, cuerpo, mensaje) => {
  enviando.value = true; error.value = ''
  try {
    await fetchJSON(ruta, { method: 'POST', body: JSON.stringify(cuerpo) })
    toast.success(mensaje); emit('hecho')
  } catch (err) { error.value = errMsg(err) }
  finally { enviando.value = false }
}
const contacto = (resultado) => enviar(`/crm/seguimientos/${s.id}/contacto`, { resultado, nota: notaTxt.value }, 'Llamada registrada')
const volver = () => {
  if (!verFecha.value) { verFecha.value = true; return }
  if (!fecha.value) { error.value = 'Elegí la fecha para volver a llamar.'; return }
  enviar(`/crm/seguimientos/${s.id}/contacto`, { resultado: 'volver_a_llamar', fecha_nueva: fecha.value, nota: notaTxt.value }, 'Llamada reprogramada')
}
const cargarEncuesta = () => {
  if (categoriaNps(nota.value) === 'detractor' && !comentario.value.trim()) { error.value = 'Anotá qué dijo el cliente: es un detractor y hay que entender por qué.'; return }
  enviar(`/crm/encuestas/${s.id}/respuesta`, { nota: nota.value, comentario: comentario.value }, 'Encuesta guardada')
}
</script>

<style scoped>
.ml__quien { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; margin: 0 0 4px; }
.ml__tel { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 0 0 10px; }
.ml__datos { margin: 0 0 12px; padding-left: 18px; font-size: .88rem; display: grid; gap: 4px; }
.ml__notas { display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px; }
.ml__nota { min-height: 40px; border: 1px solid var(--border-soft); background: var(--surface); border-radius: 6px; cursor: pointer; font-weight: 600; }
.ml__nota.detractor.on { background: var(--danger, #b91c1c); color: #fff; }
.ml__nota.neutral.on { background: #b45309; color: #fff; }
.ml__nota.promotor.on { background: var(--ok, #15803d); color: #fff; }
.ml__acc { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.ml__turno { display: inline-block; margin-top: 8px; }
.ml__hist { margin-top: 16px; border-top: 1px solid var(--border-soft); padding-top: 8px; font-size: .82rem; }
.ml__hist h3 { margin: 0 0 4px; font-size: .85rem; }
.ml__hist ul { margin: 0; padding-left: 16px; display: grid; gap: 2px; }
.error-msg { color: var(--danger, #b91c1c); font-size: .85rem; }
</style>
