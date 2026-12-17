<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content" style="max-width: 440px;">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>{{ { confirmar: 'Entregar repuesto', rechazar: 'Rechazar pedido', anular: 'Anular' }[tipo] }}</h2>
      <p><strong v-if="cargo.np_referencia" class="np">{{ cargo.np_referencia }}</strong> {{ cargo.descripcion_cargo }} <span class="sub">· OT {{ cargo.ot }}</span></p>
      <template v-if="tipo === 'confirmar'">
        <p class="sub">Pidió {{ cargo.solicitado_por }}. Falta entregar {{ faltante(cargo) }}<template v-if="esCatalogo"> · hay en stock {{ cargo.stock_actual }}</template><template v-if="cargo.ubicacion_fisica"> · 📍 {{ cargo.ubicacion_fisica }}</template>.</p>
        <label v-if="esCatalogo" class="campo">Cantidad que entregás ahora
          <input v-model="cantidad" class="form-control" inputmode="decimal" />
        </label>
        <p v-if="esCatalogo && !hayStockPara(cargo)" class="aviso">No alcanza el stock para todo: podés entregar una parte y el resto queda pendiente.</p>
      </template>
      <template v-else>
        <p v-if="tipo === 'anular' && cargo.cantidad_entregada > 0" class="aviso">Las piezas entregadas vuelven al stock y queda el movimiento contrario en el kardex.</p>
        <label class="campo">Motivo (obligatorio)
          <input v-model="motivo" class="form-control" :placeholder="tipo === 'rechazar' ? 'Ej.: sin stock, discontinuado' : 'Ej.: error de carga'" />
        </label>
      </template>
      <p v-if="error" class="error">{{ error }}</p>
      <button class="btn w-100" :class="tipo === 'confirmar' ? 'btn-success' : 'btn-danger'" :disabled="enviando" @click="ejecutar">Confirmar</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { faltante, hayStockPara } from '../../utils/repuestos'

// Entregar / rechazar / anular un pedido de repuesto. Lo usan la OT y la cola de repuestos.
const props = defineProps({ tipo: { type: String, required: true }, cargo: { type: Object, required: true } })
const emit = defineEmits(['close', 'hecho'])
const { fetchJSON } = useApi()
const toast = useToast()

const esCatalogo = computed(() => props.cargo.tipo_cargo === 'Catalogo')
const quedan = faltante(props.cargo)
// Propone entregar lo que haya en stock (hasta lo pedido); si no hay nada, propone el total y el servidor avisa.
const cantidad = ref(String(esCatalogo.value ? (Math.min(quedan, Math.max(props.cargo.stock_actual || 0, 0)) || quedan) : quedan))
const motivo = ref(''); const error = ref(''); const enviando = ref(false)

const ejecutar = async () => {
  error.value = ''
  if (props.tipo !== 'confirmar' && !motivo.value.trim()) { error.value = 'Indicá el motivo.'; return }
  const body = props.tipo === 'confirmar' ? (esCatalogo.value ? { cantidad: Number(String(cantidad.value).replace(',', '.')) } : {}) : { motivo: motivo.value }
  enviando.value = true
  try {
    await fetchJSON(`/repuestos/cargos/${props.cargo.id}/${props.tipo}`, { method: 'POST', body: JSON.stringify(body) })
    toast.success({ confirmar: 'Entrega registrada.', rechazar: 'Pedido rechazado.', anular: 'Anulado.' }[props.tipo])
    emit('hecho')
  } catch (e) { error.value = errMsg(e) }
  finally { enviando.value = false }
}
</script>

<style scoped>
.sub { font-size: .8rem; color: var(--muted); }
.campo { display: grid; gap: 4px; font-size: .82rem; color: var(--muted); margin: 10px 0; }
.aviso { margin: 8px 0; font-size: .86rem; color: var(--status-warn-text); }
.error { margin: 8px 0; color: var(--danger-solid); font-size: .88rem; }
.np { font-variant-numeric: tabular-nums; }
</style>
