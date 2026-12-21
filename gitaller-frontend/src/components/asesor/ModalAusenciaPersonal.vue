<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content" style="max-width: 560px;" role="dialog" aria-modal="true" :aria-label="`Ausencias de ${persona.nombre}`">
      <button class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>Ausencias de {{ persona.nombre }}</h2>
      <p class="sub">Vacaciones, licencias y francos. Mientras dure la ausencia no suma horas disponibles para turnos ni órdenes, y no se le exigen horas en el rendimiento.</p>

      <form class="aus__form" @submit.prevent="guardar">
        <div class="form-group">
          <label for="aus-motivo">Motivo</label>
          <select id="aus-motivo" v-model="form.motivo" class="form-control">
            <option v-for="m in MOTIVOS" :key="m" :value="m">{{ m }}</option>
          </select>
        </div>
        <div class="form-group">
          <label for="aus-desde">Desde</label>
          <input id="aus-desde" type="date" v-model="form.desde" class="form-control" required @change="ajustarHasta" />
        </div>
        <div class="form-group">
          <label for="aus-hasta">Hasta (inclusive)</label>
          <input id="aus-hasta" type="date" v-model="form.hasta" class="form-control" :min="form.desde" required />
        </div>
        <button type="submit" class="btn btn-primary" :disabled="guardando">{{ guardando ? 'Guardando…' : 'Cargar ausencia' }}</button>
      </form>
      <p class="sub aus__nota">Se cargan solo los días de trabajo: no cuentan domingos, feriados ni sábados sin atención. Los días que ya tenían una excepción se respetan.</p>

      <h3>Ausencias programadas</h3>
      <p v-if="cargando" class="sub">Cargando…</p>
      <p v-else-if="!periodos.length" class="sub">No hay ausencias vigentes ni futuras.</p>
      <ul v-else class="aus__lista">
        <li v-for="p in periodos" :key="p.desde + p.motivo">
          <div>
            <strong>{{ p.motivo }}</strong>
            <span v-if="p.vigente" class="aus__vig">en curso</span><br />
            {{ fecha(p.desde) }} al {{ fecha(p.hasta) }} · {{ p.dias }} día(s) de trabajo
          </div>
          <button class="btn btn-ghost btn-sm" :disabled="guardando" @click="cancelar(p)">Cancelar</button>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const props = defineProps({ persona: { type: Object, required: true } })
const emit = defineEmits(['close', 'cambio'])
const { fetchJSON } = useApi()
const toast = useToast()

const MOTIVOS = ['Vacaciones', 'Licencia', 'Enfermedad', 'Franco', 'Permiso']
const pad = (n) => String(n).padStart(2, '0')
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const form = ref({ motivo: 'Vacaciones', desde: hoy(), hasta: hoy() })
const periodos = ref([]), cargando = ref(true), guardando = ref(false)
const fecha = (f) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`
const ajustarHasta = () => { if (form.value.hasta < form.value.desde) form.value.hasta = form.value.desde }

const cargar = async () => {
  cargando.value = true
  try { periodos.value = await fetchJSON(`/legajos/ausencias?legajo=${encodeURIComponent(props.persona.legajo)}`) }
  catch (e) { toast.error(errMsg(e)) }
  finally { cargando.value = false }
}
const guardar = async () => {
  guardando.value = true
  try {
    const r = await fetchJSON(`/legajos/${encodeURIComponent(props.persona.legajo)}/ausencias`, { method: 'POST', body: JSON.stringify(form.value) })
    toast.success(`${form.value.motivo} cargada: ${r.dias_cargados} día(s) de trabajo`)
    await cargar(); emit('cambio')
  } catch (e) { toast.error(errMsg(e)) }
  finally { guardando.value = false }
}
const cancelar = async (p) => {
  guardando.value = true
  try {
    await fetchJSON(`/legajos/${encodeURIComponent(props.persona.legajo)}/ausencias?desde=${p.desde}&hasta=${p.hasta}`, { method: 'DELETE' })
    toast.success('Ausencia cancelada')
    await cargar(); emit('cambio')
  } catch (e) { toast.error(errMsg(e)) }
  finally { guardando.value = false }
}
onMounted(cargar)
</script>

<style scoped>
.aus__form { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; align-items: end; margin: 12px 0 4px; }
.aus__form button { grid-column: 1 / -1; justify-self: start; }
.aus__nota { font-size: .78rem; margin: 4px 0 14px; }
.aus__lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; max-height: 40vh; overflow: auto; }
.aus__lista li { display: flex; justify-content: space-between; gap: 10px; align-items: center; padding: 8px 10px; border: 1px solid var(--border-soft); border-radius: 8px; font-size: .88rem; }
.aus__vig { margin-left: 8px; padding: 1px 8px; border-radius: 10px; background: #14b8a6; color: #fff; font-size: .72rem; font-weight: 600; }
@media (max-width: 520px) { .aus__form { grid-template-columns: 1fr; } }
</style>
