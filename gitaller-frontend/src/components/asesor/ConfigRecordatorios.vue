<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Recordatorios de turno por correo</h3>
      <p>La app avisa al cliente por correo unas horas antes de su turno. Usa el mismo servidor de correo del pedido de repuestos, así que se carga una sola vez. Los clientes sin correo cargado en el turno no reciben aviso, y cada turno se avisa una sola vez.</p>
    </header>
    <form v-if="cfg" @submit.prevent="guardar">
      <p v-if="!cfg.smtp_listo" class="hint">Todavía no hay servidor de correo: cargalo arriba, en «Pedido de repuestos por correo», y después activá los recordatorios.</p>
      <div class="form-grid">
        <div class="form-group span-full">
          <label class="check-line"><input type="checkbox" v-model="cfg.activo" :disabled="!cfg.smtp_listo" /> Enviar recordatorios de turno</label>
        </div>
        <div class="form-group"><label>Avisar con una anticipación de (horas)</label><input type="number" min="1" max="168" v-model.number="cfg.horas" /></div>
        <div class="form-group"><label>Correo de prueba</label><input type="email" v-model="para" placeholder="tu@correo.com" /></div>
      </div>
      <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap">
        <button class="btn btn-success" :disabled="guardando">{{ guardando ? 'Guardando…' : 'Guardar' }}</button>
        <button type="button" class="btn btn-secondary" :disabled="probando || !para.trim() || !cfg.smtp_listo" @click="probar">{{ probando ? 'Enviando…' : 'Enviar correo de prueba' }}</button>
        <button type="button" class="btn btn-secondary" :disabled="revisando || !cfg.smtp_listo" @click="revisar">{{ revisando ? 'Revisando…' : 'Revisar y enviar ahora' }}</button>
      </div>
      <p class="hint" style="margin-top:8px">Enviados: {{ cfg.enviados }} · Con error: {{ cfg.con_error }}</p>
      <table v-if="errores.length" class="rec__tabla">
        <thead><tr><th>Turno</th><th>Cliente</th><th>Correo</th><th>Motivo</th></tr></thead>
        <tbody><tr v-for="r in errores" :key="r.turno_id"><td>{{ fechaPlazo(String(r.fecha_hora || '').slice(0, 10)) }}</td><td>{{ r.cliente }} {{ r.patente }}</td><td>{{ r.destino }}</td><td>{{ r.detalle }}</td></tr></tbody>
      </table>
    </form>
  </section>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { fechaPlazo } from '../../utils/plazosGarantia'

const { fetchJSON } = useApi()
const toast = useToast()
const cfg = ref(null)
const para = ref('')
const errores = ref([])
const guardando = ref(false)
const probando = ref(false)
const revisando = ref(false)

const cargar = async () => {
  try {
    cfg.value = await fetchJSON('/recordatorios')
    errores.value = ((await fetchJSON('/recordatorios/registro?limite=30')) || []).filter((r) => r.estado === 'error')
  } catch (e) { toast.error(errMsg(e)) }
}
const guardar = async () => {
  guardando.value = true
  try { cfg.value = await fetchJSON('/recordatorios', { method: 'PUT', body: JSON.stringify({ activo: cfg.value.activo, horas: cfg.value.horas }) }); toast.success('Recordatorios guardados') }
  catch (e) { toast.error(errMsg(e)); await cargar() } finally { guardando.value = false }
}
const probar = async () => {
  probando.value = true
  try { await fetchJSON('/recordatorios/prueba', { method: 'POST', body: JSON.stringify({ para: para.value.trim() }) }); toast.success('Correo de prueba enviado') }
  catch (e) { toast.error(errMsg(e)) } finally { probando.value = false }
}
const revisar = async () => {
  revisando.value = true
  try {
    const r = await fetchJSON('/recordatorios/revisar', { method: 'POST', body: '{}' })
    toast.success(r.enviados ? `Se enviaron ${r.enviados} recordatorios` : 'No había recordatorios para enviar')
    await cargar()
  } catch (e) { toast.error(errMsg(e)) } finally { revisando.value = false }
}
onMounted(cargar)
</script>

<style scoped>
.rec__tabla { width: 100%; font-size: .82rem; margin-top: 8px; border-collapse: collapse; }
.rec__tabla th, .rec__tabla td { text-align: left; padding: 4px 8px; border-bottom: 1px solid rgba(148, 163, 184, .2); }
</style>
