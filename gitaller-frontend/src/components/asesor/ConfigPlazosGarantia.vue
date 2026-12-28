<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Plazos de garantía</h3>
      <p>Con estos plazos la app calcula sola hasta cuándo reclamar a la marca y hasta cuándo conservar la pieza retirada, y avisa cuando se acercan. Todos son días corridos. Si la marca cambia sus plazos, se cambian acá y rige para todas las OT.</p>
    </header>
    <form v-if="f" @submit.prevent="guardar">
      <div class="form-grid">
        <div class="form-group"><label>Plazo para reclamar <small class="hint">días desde la fecha de reparación</small></label><input type="number" min="1" max="999" v-model.number="f.garantia_plazo_reclamo_dias" /></div>
        <div class="form-group"><label>Conservar la pieza <small class="hint">días desde la fecha de pago de la marca</small></label><input type="number" min="1" max="999" v-model.number="f.garantia_plazo_conservar_dias" /></div>
        <div class="form-group"><label>Avisar con <small class="hint">días de anticipación al vencimiento</small></label><input type="number" min="0" max="999" v-model.number="f.garantia_alerta_dias" /></div>
      </div>
      <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">
        <button class="btn btn-success" :disabled="guardando">{{ guardando ? 'Guardando…' : 'Guardar' }}</button>
        <button type="button" class="btn btn-secondary" :disabled="guardando" @click="restaurar">Volver a 30 / 90 / 7</button>
      </div>
    </form>
  </section>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const CLAVES = ['garantia_plazo_reclamo_dias', 'garantia_plazo_conservar_dias', 'garantia_alerta_dias']
const DEFECTO = { garantia_plazo_reclamo_dias: 30, garantia_plazo_conservar_dias: 90, garantia_alerta_dias: 7 }
const { fetchJSON } = useApi()
const toast = useToast()
const f = ref(null)
const guardando = ref(false)

const aForm = (c) => Object.fromEntries(CLAVES.map((k) => [k, Number(c[k] ?? DEFECTO[k])]))
const cargar = async () => { try { f.value = aForm(await fetchJSON('/cumplimiento/config')) } catch (e) { toast.error(errMsg(e)) } }
const enviar = async (datos) => {
  guardando.value = true
  try {
    const r = await fetchJSON('/cumplimiento/config', { method: 'PUT', body: JSON.stringify(datos) })
    f.value = aForm(r); toast.success('Plazos de garantía guardados')
  } catch (e) { toast.error(errMsg(e)); await cargar() } finally { guardando.value = false }
}
const guardar = () => {
  const v = f.value
  if (!(v.garantia_plazo_reclamo_dias >= 1) || !(v.garantia_plazo_conservar_dias >= 1) || !(v.garantia_alerta_dias >= 0)) return toast.error('Los plazos tienen que ser números de días válidos.')
  return enviar(Object.fromEntries(CLAVES.map((k) => [k, Math.trunc(v[k])])))
}
const restaurar = () => enviar({ ...DEFECTO })
onMounted(cargar)
</script>
