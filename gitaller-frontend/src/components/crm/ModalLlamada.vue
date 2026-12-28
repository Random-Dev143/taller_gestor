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

      <EstadoCuentaCliente v-if="s.cliente_id" :cliente-id="s.cliente_id" class="ml__cuenta" />

      <ul class="ml__datos">
        <li v-if="s.tipo === 'servicio' || s.tipo === 'pdi'">
          Vence el <strong>{{ fechaCorta(s.datos.vence) }}</strong> {{ MOTIVOS_VENCIMIENTO[s.datos.motivo] || '' }}.
          <template v-if="s.datos.ultimo">Último servicio: {{ fechaCorta(s.datos.ultimo.fecha) }}<template v-if="s.datos.ultimo.ot"> (OT {{ s.datos.ultimo.ot }})</template><template v-if="s.datos.ultimo.km"> · {{ s.datos.ultimo.km.toLocaleString('es-AR') }} km</template>.</template>
          <template v-else>Sin servicio registrado: se cuenta desde la entrega ({{ fechaCorta(s.datos.base) }}).</template>
          <template v-if="s.datos.km_dia"> Hace unos {{ s.datos.km_dia }} km por día.</template>
        </li>
        <li v-if="s.tipo === 'presupuesto'">Presupuesto<template v-if="s.datos.numero"> <strong>{{ String(s.datos.numero).padStart(8, '0') }}-{{ s.datos.version }}</strong></template> pendiente<template v-if="s.datos.monto"> por {{ moneda(s.datos.monto) }}</template>, sin turno ni orden de trabajo abierta.</li>
        <li v-if="s.tipo === 'turno'">
          Turno <strong>{{ fechaHora(s.datos.fecha_hora, true) }}</strong><template v-if="s.datos.motivo"> · {{ s.datos.motivo }}</template><template v-if="s.datos.codigo"> ({{ s.datos.codigo }})</template>.
          Hay que confirmarlo con el cliente <strong>como tarde el {{ fechaCorta(s.datos.llamar_antes_del) }}</strong> (24 h hábiles antes).
        </li>
        <li v-if="s.tipo === 'encuesta'">Servicio controlado en la OT <strong>{{ s.ot }}</strong>. Llamar para saber cómo fue la atención.</li>
        <li v-if="s.tipo === 'inactivo'">
          Hace <strong>{{ s.datos.meses_sin_venir }} meses</strong> que no viene (última visita {{ fechaCorta(s.datos.ultima_visita) }}).
          Antes venía seguido: {{ s.datos.visitas_previas }} visitas en el año previo<template v-if="s.datos.facturado">, {{ moneda(s.datos.facturado) }} facturados en total</template>.
          Preguntar qué pasó y si podemos ayudarlo.
        </li>
        <li>Llamada prevista: {{ fechaCorta(s.fecha_objetivo) }}<template v-if="s.intentos"> · {{ s.intentos }} intento(s) sin respuesta<template v-if="s.tipo === 'encuesta'"> (la 3.ª es la última)</template></template></li>
      </ul>

      <!-- Encuesta: tres tarjetas (marca, unidad, concesionario); al elegir la nota pasa a la siguiente.
           Si la nota es de detractor (1 a 6) la tarjeta pide el comentario antes de seguir. -->
      <template v-if="s.tipo === 'encuesta'">
        <div v-if="paso < PREGUNTAS_NPS.length && !descartando" class="ml__tarjeta" role="group" :aria-label="`Pregunta ${paso + 1} de ${PREGUNTAS_NPS.length}`">
          <small class="sub">Pregunta {{ paso + 1 }} de {{ PREGUNTAS_NPS.length }} · nota de 1 a 10</small>
          <p class="ml__pregunta">{{ actual.texto }}</p>
          <div class="ml__notas" role="radiogroup" :aria-label="actual.texto">
            <button v-for="n in 10" :key="n" type="button" role="radio" :aria-checked="notas[actual.clave] === n" class="ml__nota" :class="[categoriaNps(n), { on: notas[actual.clave] === n }]" @click="elegir(n)">{{ n }}</button>
          </div>
          <div v-if="esDetractora" class="form-group">
            <label :for="`ml-com-${actual.clave}`">¿Por qué esa nota sobre {{ actual.sobre }}?</label>
            <textarea :id="`ml-com-${actual.clave}`" v-model="comentarios[actual.clave]" rows="2" maxlength="300" placeholder="Qué dijo el cliente (obligatorio: es un detractor)"></textarea>
            <button class="btn btn-primary btn-sm" type="button" @click="seguir">Continuar</button>
          </div>
          <div class="ml__acc">
            <button v-if="paso > 0" class="btn btn-ghost btn-sm" type="button" @click="paso--">← Anterior</button>
          </div>
        </div>
        <div v-else-if="!descartando" class="ml__tarjeta">
          <ul class="ml__resumen">
            <li v-for="(p, i) in PREGUNTAS_NPS" :key="p.clave"><span>{{ p.rotulo }}</span><strong :class="categoriaNps(notas[p.clave])">{{ notas[p.clave] }}</strong><button class="btn btn-ghost btn-sm" type="button" @click="paso = i">Cambiar</button></li>
          </ul>
          <p class="ml__final">Promedio de las tres: <strong>{{ String(resultado.promedio).replace('.', ',') }}</strong>. Para el NPS interno cuenta la del concesionario: <strong>{{ resultado.nps }}</strong> · {{ textoCategoriaNps(categoriaNps(resultado.nps)) }}</p>
          <div class="form-group">
            <label for="ml-com">Comentario general (opcional)</label>
            <textarea id="ml-com" v-model="comentario" rows="2" maxlength="300" placeholder="Algo más que haya dicho el cliente"></textarea>
          </div>
        </div>
        <p v-if="error" class="error-msg">{{ error }}</p>
        <div v-if="descartando" class="ml__tarjeta" role="group" aria-label="Descartar la encuesta">
          <p class="ml__pregunta">¿Por qué se descarta?</p>
          <div class="form-group">
            <label for="ml-motivo">Causa (las mismas del NPS automático)</label>
            <select id="ml-motivo" v-model="motivoDescarte" class="form-control">
              <option value="" disabled>Elegí una causa…</option>
              <option v-for="m in motivos" :key="m" :value="m">{{ m }}</option>
            </select>
            <small v-if="sugerido" class="sub">Según los datos de la OT sugerimos: <strong>{{ sugerido }}</strong>.</small>
          </div>
          <div class="form-group">
            <label for="ml-detalle">Detalle {{ motivoDescarte === 'Otros' ? '(obligatorio)' : '(opcional)' }}</label>
            <input id="ml-detalle" type="text" v-model="detalleDescarte" maxlength="300" />
          </div>
          <div class="ml__acc">
            <button class="btn btn-primary" :disabled="enviando" @click="descartar">Descartar encuesta</button>
            <button class="btn btn-ghost" :disabled="enviando" @click="descartando = false">Cancelar</button>
          </div>
        </div>
        <p class="sub ml__reglas">Si no atiende, se vuelve a llamar el próximo día hábil. La 3.ª llamada es la última: queda como «No atendió».</p>
        <div v-if="!descartando" class="ml__acc">
          <button v-if="paso >= PREGUNTAS_NPS.length" class="btn btn-primary" :disabled="enviando" @click="cargarEncuesta">Guardar respuesta</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('no_atiende')">No atiende ({{ (s.intentos || 0) + 1 }}.ª llamada de 3)</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('rechazo')">No quiere responder</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="abrirDescarte">Descartar…</button>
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
        <!-- Confirmación de turno: cada resultado actualiza el turno y queda en su legajo -->
        <div v-if="s.tipo === 'turno'" class="ml__acc">
          <button class="btn btn-primary" :disabled="enviando" @click="contacto('confirmo')">Confirmó el turno</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('reprogramar')">Pide reprogramar</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('cancelo')">Canceló</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="contacto('no_atiende')">No atiende ({{ (s.intentos || 0) + 1 }}.ª llamada de 3)</button>
          <button class="btn btn-ghost" :disabled="enviando" @click="volver">Volver a llamar…</button>
        </div>
        <div v-else class="ml__acc">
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
import EstadoCuentaCliente from '../finanzas/EstadoCuentaCliente.vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import AppIcon from '../common/AppIcon.vue'
import { textoSeguimiento, MOTIVOS_VENCIMIENTO, categoriaNps, textoCategoriaNps, enlaceWhatsapp, PREGUNTAS_NPS, promedioNps } from '../../utils/crm.js'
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
const notas = ref({}), paso = ref(0), comentario = ref(''), comentarios = ref({})
const actual = computed(() => PREGUNTAS_NPS[Math.min(paso.value, PREGUNTAS_NPS.length - 1)])
const resultado = computed(() => promedioNps(notas.value) || { promedio: 0, nps: 0 })
const esDetractora = computed(() => paso.value < PREGUNTAS_NPS.length && categoriaNps(notas.value[actual.value.clave]) === 'detractor' && notas.value[actual.value.clave] > 0)
// Una nota de 1 a 6 no pasa sola a la siguiente tarjeta: primero se anota qué dijo el cliente.
const elegir = (n) => {
  notas.value = { ...notas.value, [actual.value.clave]: n }
  error.value = ''
  if (categoriaNps(n) !== 'detractor') paso.value++
}
const seguir = () => {
  if (!(comentarios.value[actual.value.clave] || '').trim()) { error.value = `Anotá qué dijo el cliente sobre ${actual.value.sobre}: es un detractor y hay que entender por qué.`; return }
  error.value = ''
  paso.value++
}
const historial = ref([])
const descartando = ref(false), motivos = ref([]), sugerido = ref(''), motivoDescarte = ref(''), detalleDescarte = ref('')
const abrirDescarte = async () => {
  error.value = ''; descartando.value = true
  try {
    const r = await fetchJSON(`/crm/encuestas/${s.id}/motivo-sugerido`)
    motivos.value = r.motivos; sugerido.value = r.motivo
    if (r.motivo && !motivoDescarte.value) motivoDescarte.value = r.motivo
  } catch (err) { error.value = errMsg(err) }
}
const descartar = () => {
  if (!motivoDescarte.value) { error.value = 'Elegí la causa del descarte.'; return }
  if (motivoDescarte.value === 'Otros' && detalleDescarte.value.trim().length < 3) { error.value = 'Con «Otros» contá en una línea por qué se descarta.'; return }
  enviar(`/crm/encuestas/${s.id}/descartar`, { motivo: motivoDescarte.value, nota: detalleDescarte.value }, 'Encuesta descartada')
}
const wa = computed(() => enlaceWhatsapp(s.telefono))
const TXT = { confirmo: 'Confirmó el turno', reprogramar: 'Pidió reprogramar', cancelo: 'Canceló el turno', agendo: 'Agendó turno', no_atiende: 'No atiende', volver_a_llamar: 'Volver a llamar', rechazo: 'No quiere', no_corresponde: 'No corresponde', encuesta: 'Encuesta', descartada: 'Encuesta descartada' }
const textoResultado = (r) => TXT[r] || r
const fechaHora = (v, largo) => (parseUtc(v) ? parseUtc(v).toLocaleString('es-AR', largo ? { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' } : { dateStyle: 'short', timeStyle: 'short' }) : '')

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
  const falta = PREGUNTAS_NPS.find((p) => categoriaNps(notas.value[p.clave]) === 'detractor' && !(comentarios.value[p.clave] || '').trim())
  if (falta) { paso.value = PREGUNTAS_NPS.indexOf(falta); error.value = `Anotá qué dijo el cliente sobre ${falta.sobre}: es un detractor y hay que entender por qué.`; return }
  enviar(`/crm/encuestas/${s.id}/respuesta`, { notas: notas.value, comentarios: comentarios.value, comentario: comentario.value }, 'Encuesta guardada')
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
.ml__tarjeta { border: 1px solid var(--border-soft); border-radius: 10px; padding: 14px; margin-bottom: 10px; }
.ml__pregunta { font-size: 1.05rem; font-weight: 600; margin: 4px 0 12px; }
.ml__resumen { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 4px; }
.ml__resumen li { display: flex; gap: 10px; align-items: center; }
.ml__resumen span { flex: 1; }
.ml__final { margin: 6px 0 10px; }
.ml__resumen strong.detractor { color: var(--danger, #b91c1c); }
.ml__resumen strong.promotor { color: var(--ok, #15803d); }
.ml__acc { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.ml__turno { display: inline-block; margin-top: 8px; }
.ml__reglas { margin: 8px 0 0; font-size: .8rem; }
.ml__hist { margin-top: 16px; border-top: 1px solid var(--border-soft); padding-top: 8px; font-size: .82rem; }
.ml__hist h3 { margin: 0 0 4px; font-size: .85rem; }
.ml__hist ul { margin: 0; padding-left: 16px; display: grid; gap: 2px; }
.error-msg { color: var(--danger, #b91c1c); font-size: .85rem; }
</style>
