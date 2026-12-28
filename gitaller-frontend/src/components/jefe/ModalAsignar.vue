<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content" style="max-width: 420px;">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>{{ isEdit ? 'Editar Asignación' : 'Asignar Tarea' }} - OT {{ ot }}</h2>

      <form @submit.prevent="submitAsignacion">
        <div class="form-group">
          <label>Mecánicos (tocá para elegir uno o varios)</label>
          <div class="mecs" role="group" aria-label="Mecánicos">
            <label v-for="m in mecanicos" :key="m.legajo" class="mec" :class="{ 'mec--on': form.legajos.includes(m.legajo) }">
              <input v-model="form.legajos" type="checkbox" :value="m.legajo" /> {{ m.nombre }}
            </label>
          </div>
          <small v-if="sinMecanico" class="mecs__err">Elegí al menos un mecánico.</small>
        </div>
        <div v-if="puedeVerSrt" class="form-group">
          <label>Operación SRT {{ isEdit ? '(se puede completar ahora o después)' : '(opcional)' }}</label>
          <p v-if="isEdit && srtActual && !srtElegida" class="srt-actual">Vinculada: <strong>{{ srtActual }}</strong>. Buscá otra para cambiarla.</p>
          <BuscadorSrt @elegir="aplicarSrt" />
          <small v-if="srtElegida && !isEdit" class="text-muted">Se completaron la descripción y el tiempo ({{ srtElegida.ut }} UT = {{ srtElegida.horas }} h). Podés ajustarlos.</small>
          <template v-if="srtElegida && isEdit">
            <label class="check-line"><input type="checkbox" v-model="usarTiempoSrt" /> Poner el tiempo estimado del SRT ({{ srtElegida.ut }} UT = {{ srtElegida.horas }} h)</label>
            <label class="check-line"><input type="checkbox" v-model="usarDescripcionSrt" /> Reemplazar la descripción por la del SRT</label>
          </template>
        </div>
        <div class="form-group">
          <label for="clase-serv">Clase de servicio</label>
          <select id="clase-serv" v-model="form.clase_servicio" class="form-control">
            <option v-for="c in CLASES_SERVICIO" :key="c.valor" :value="c.valor">{{ c.texto }}</option>
          </select>
          <small class="text-muted">Se guarda en la operación del SRT: la próxima vez que se use, la clase viene sola.</small>
        </div>
        <div v-if="form.srt_id" class="form-group">
          <label class="check-line"><input type="checkbox" v-model="form.es_servicio" /> Esta operación es un servicio (M0, M1, mantenimiento, pre-entrega…)</label>
          <small class="text-muted">Sirve para calcular cuándo le toca el próximo servicio a la unidad. Se recuerda en el SRT.</small>
        </div>
        <div class="form-group">
          <label>Descripción de la tarea</label>
          <textarea v-model="form.descripcion" required rows="3"></textarea>
        </div>
        <div class="form-group">
          <label>Tiempo estimado (horas)</label>
          <input type="number" v-model="form.tiempo_estimado" step="0.1" min="0.1" required />
        </div>
        <div class="form-group" v-if="ot === '0000' && !isEdit">
          <label>Tipo de tarea interna</label>
          <div class="tipo-tarea-toggle">
            <label class="tipo-tarea-opcion">
              <input type="radio" v-model="form.es_rutina" :value="true" />
              <AppIcon name="refresh" /> Rutina (limpieza, capacitaciones — siempre disponible, no se cierra)
            </label>
            <label class="tipo-tarea-opcion">
              <input type="radio" v-model="form.es_rutina" :value="false" />
              <AppIcon name="wrench" /> Extraordinaria (con un tiempo estimado — se cierra al terminar)
            </label>
          </div>
        </div>
        <div class="form-group" v-if="isEdit">
          <label>Corrección: Tiempo Real Invertido</label>
          <input type="number" v-model="form.tiempo_real" step="0.1" min="0" />
        </div>
        <div class="form-group" v-if="isEdit">
          <label>Forzar Inicio (Opcional)</label>
          <input type="datetime-local" v-model="form.fecha_inicio" />
        </div>
        <div class="form-group" v-if="isEdit">
          <label>Forzar Fin (Opcional)</label>
          <input type="datetime-local" v-model="form.fecha_fin" />
        </div>
        <button type="submit" class="btn btn-success w-100" :disabled="mecanicos.length === 0">
          {{ mecanicos.length === 0 ? 'No hay mecánicos' : (isEdit ? 'Guardar Cambios' : 'Confirmar Asignación') }}
        </button>
      </form>
    </div>
  </div>
</template>

<script setup>
import { utcAInputLocal, fechaParaGuardar } from '../../utils/fechas'
import { redondear1 } from '../../utils/horas'
import { ref, onMounted, computed } from 'vue'
import BuscadorSrt from '../common/BuscadorSrt.vue'
import { CLASES_SERVICIO } from '../../utils/clasesServicio.js'
import { useAuthStore } from '../../stores/useAuthStore'
import { textoOperacionSrt } from '../../utils/repuestos'

const props = defineProps({ 
  ot: { type: String, required: true }, 
  mecanicos: { type: Array, default: () => [] },
  mecanicoInicial: { type: String, default: '' },   // preselecciona a un mecánico (desde la vista del jefe)
  actividadEdit: { type: Object, default: null } // Nueva prop para recibir los datos a editar
})
const emit = defineEmits(['close', 'confirm'])

const isEdit = computed(() => !!props.actividadEdit)

// Operación SRT: completa la descripción ("código – descripción") y el tiempo estimado (UT × 6 min, en horas).
const authStore = useAuthStore()
const puedeVerSrt = computed(() => (authStore.usuario?.permisos || []).some(p => ['srt_ver', 'srt_cargar', 'srt_gestionar'].includes(p)))
const srtElegida = ref(null)
const usarTiempoSrt = ref(true)
const usarDescripcionSrt = ref(false)
const srtActual = computed(() => props.actividadEdit?.srt_codigo || '')
const aplicarSrt = (op) => {
  srtElegida.value = op
  // Al crear, la operación completa descripción y tiempo. Al editar (completar el SRT de una tarea que ya existe)
  // se respeta lo escrito y se ofrece, con tildes, usar el tiempo o la descripción del SRT.
  if (!isEdit.value) {
    form.value.descripcion = textoOperacionSrt(op)
    form.value.tiempo_estimado = Math.max(op.horas, 0.1)
  }
  form.value.srt_id = op.id
  if (op.clase_servicio) form.value.clase_servicio = op.clase_servicio   // clase aprendida de la vez anterior
  form.value.es_servicio = !!op.es_servicio
}
const sinMecanico = ref(false)
const form = ref({ id: null, legajos: props.mecanicoInicial ? [props.mecanicoInicial] : [], descripcion: '', tiempo_estimado: 1, tiempo_real: 0, fecha_inicio: '', fecha_fin: '', es_rutina: false, clase_servicio: 'ligero', srt_id: null, es_servicio: undefined })

const fechasOriginales = { inicio: null, fin: null }
let tiempoRealMostrado = 0

onMounted(() => {
  if (props.actividadEdit) {
    // El tiempo real viene calculado con todos sus decimales: se MUESTRA redondeado al décimo
    // pero el valor exacto queda en la base (solo se envía si la persona lo modifica).
    fechasOriginales.inicio = props.actividadEdit.fecha_inicio
    fechasOriginales.fin = props.actividadEdit.fecha_fin
    tiempoRealMostrado = redondear1(props.actividadEdit.tiempo_real)
    
    form.value = {
      id: props.actividadEdit.id,
      legajos: props.actividadEdit.legajos_mecanicos ? props.actividadEdit.legajos_mecanicos.split(',') : [],
      descripcion: props.actividadEdit.descripcion,
      tiempo_estimado: props.actividadEdit.tiempo_estimado,
      tiempo_real: tiempoRealMostrado,
      fecha_inicio: utcAInputLocal(props.actividadEdit.fecha_inicio),
      fecha_fin: utcAInputLocal(props.actividadEdit.fecha_fin),
      clase_servicio: props.actividadEdit.clase_servicio || 'ligero',
      srt_id: null,
      es_servicio: undefined
    }
  }
})

// Agrega esta función arriba de submitAsignacion
const parseNum = (val) => {
  if (val === undefined || val === null || val === '') return 0;
  const num = Number(String(val).replace(',', '.')); // Transforma la coma argentina en punto de PC
  return isNaN(num) ? 0 : num;
}

const submitAsignacion = () => {
  sinMecanico.value = form.value.legajos.length === 0
  if (sinMecanico.value) return
  if (isEdit.value && srtElegida.value) {
    if (usarTiempoSrt.value) form.value.tiempo_estimado = Math.max(srtElegida.value.horas, 0.1)
    if (usarDescripcionSrt.value) form.value.descripcion = textoOperacionSrt(srtElegida.value)
  }
  const payload = {
    ...form.value,
    tiempo_estimado: parseNum(form.value.tiempo_estimado),
    // Solo se envía si la persona lo cambió: así el valor calculado (con todos sus decimales)
    // no se pisa con el redondeado que se ve en pantalla.
    tiempo_real: (isEdit.value && parseNum(form.value.tiempo_real) !== tiempoRealMostrado)
                    ? parseNum(form.value.tiempo_real)
                    : undefined,
    // Hora local -> UTC; si no se tocó el campo se reenvía el original sin cambios.
    fecha_inicio: isEdit.value ? fechaParaGuardar(form.value.fecha_inicio, fechasOriginales.inicio) : undefined,
    fecha_fin: isEdit.value ? fechaParaGuardar(form.value.fecha_fin, fechasOriginales.fin) : undefined,
    legajos_mecanicos: form.value.legajos
  };
  
  delete payload.legajos; // remove original array
  
  emit('confirm', payload)
}

</script>

<style scoped>
.mecs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
.mec { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px solid var(--border-soft); border-radius: 8px; cursor: pointer; font-weight: 500; min-height: 44px; }
.mec--on { border-color: var(--primary, #2563eb); background: color-mix(in srgb, var(--primary, #2563eb) 12%, transparent); }
.mec input { width: 18px; height: 18px; }
.mecs__err { color: var(--danger, #b91c1c); display: block; margin-top: 4px; }
.srt-actual { margin: 0 0 6px; font-size: .86rem; color: var(--text-soft); }
.form-group { margin-bottom: 15px; }
.form-group label { display: block; margin-bottom: 5px; font-weight: 600; font-size: 0.9rem; color: var(--text-soft); }
.tipo-tarea-toggle { display: flex; flex-direction: column; gap: 8px; }
.tipo-tarea-opcion {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 400;
  font-size: 0.85rem;
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  cursor: pointer;
}
.tipo-tarea-opcion input { margin: 0; }
</style>
