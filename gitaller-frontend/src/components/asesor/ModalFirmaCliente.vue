<template>
  <teleport to="body">
    <div class="modal-overlay" @click.self="$emit('close')">
      <div class="modal-content" style="max-width: 560px;">
        <h2>Firma del cliente · OT {{ ot }}</h2>
        <p v-if="!est" class="ayuda">Cargando…</p>
        <template v-else>
          <p v-if="!est.config.activo" class="alert">La firma del cliente no está activada. Se activa en Configuración.</p>
          <div v-if="est.config.pantallas.length >= 2" class="fc__pant">
            <label>Pantalla del cliente</label>
            <select v-model="pantalla" class="form-control" @change="recordar"><option value="" disabled>Elegí una…</option><option v-for="p in est.config.pantallas" :key="p" :value="p">{{ p }}</option></select>
          </div>
          <div v-for="d in est.documentos" :key="d.tipo" class="fc__doc">
            <div class="fc__cab">
              <strong>{{ d.tipo === 'ingreso' ? 'OT de apertura' : 'Orden de cierre' }}</strong>
              <span :class="['fc__estado', 'fc__estado--' + d.estado]">{{ ETIQUETA[d.estado] }}</span>
            </div>
            <p v-if="d.firma && d.firma.estado === 'firmada'" class="ayuda">Firmó {{ d.firma.nombre }} ({{ d.firma.relacion }}) el {{ d.firma.fecha }}.<span v-if="d.estado === 'desactualizada'"> Después cambió la OT (valores, actividades o comentarios): hace falta firmar de nuevo.</span></p>
            <p v-if="d.firma && d.firma.estado === 'omitida'" class="ayuda">Sin firma: {{ d.firma.motivo }} ({{ d.firma.por }}).</p>
            <div class="fc__acc">
              <button v-if="d.estado !== 'pendiente'" class="btn btn-primary btn-sm" :disabled="!est.config.activo || trabajando || (est.config.pantallas.length >= 2 && !pantalla)" @click="pedir(d.tipo)">{{ d.estado === 'firmada' ? 'Pedir otra firma' : 'Pedir firma en pantalla' }}</button>
              <button v-else class="btn btn-secondary btn-sm" :disabled="trabajando" @click="cancelar(d)">Cancelar el pedido</button>
              <button v-if="puedeOmitir && d.estado !== 'firmada' && d.estado !== 'omitida'" class="btn btn-ghost btn-sm" @click="omitiendo = d.tipo">Registrar sin firma</button>
            </div>
            <div v-if="omitiendo === d.tipo" class="fc__omitir">
              <input v-model="motivo" class="form-control" placeholder="Motivo (por qué no se pudo firmar)" />
              <button class="btn btn-warning btn-sm" :disabled="motivo.trim().length < 5 || trabajando" @click="omitir(d.tipo)">Registrar</button>
            </div>
          </div>
          <p v-if="est.faltan_para_entregar && est.faltan_para_entregar.length" class="hint">Para entregar falta la firma en {{ est.faltan_para_entregar.join(' y ') }}.</p>
        </template>
        <div class="acciones"><button class="btn btn-secondary" @click="$emit('close')">Cerrar</button></div>
      </div>
    </div>
  </teleport>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, computed } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useAuthStore } from '../../stores/useAuthStore'

const props = defineProps({ ot: { type: String, required: true } })
defineEmits(['close'])
const { fetchJSON } = useApi()
const toast = useToast()
const auth = useAuthStore()
const pantalla = ref(localStorage.getItem('firma_mi_pantalla') || '')
const recordar = () => localStorage.setItem('firma_mi_pantalla', pantalla.value)
const est = ref(null), trabajando = ref(false), omitiendo = ref(''), motivo = ref('')
const ETIQUETA = { sin_firma: 'Sin firma', pendiente: 'Esperando al cliente', firmada: 'Firmada', desactualizada: 'Cambió después de firmar', omitida: 'Registrada sin firma' }
const puedeOmitir = computed(() => (auth.usuario?.permisos || []).includes('firma_omitir'))
let timer = null

const cargar = async () => { try { est.value = await fetchJSON(`/firmas/ot/${encodeURIComponent(props.ot)}`) } catch (e) { toast.error(errMsg(e)) } }
const accion = async (fn, ok) => { trabajando.value = true; try { await fn(); toast.success(ok); await cargar() } catch (e) { toast.error(errMsg(e)) } finally { trabajando.value = false } }
const pedir = (tipo) => accion(() => fetchJSON(`/firmas/ot/${encodeURIComponent(props.ot)}/${tipo}/solicitar`, { method: 'POST', body: JSON.stringify({ pantalla: est.value.config.pantallas.includes(pantalla.value) ? pantalla.value : '' }) }), 'El documento ya está en la pantalla del cliente')
const cancelar = (d) => accion(() => fetchJSON(`/firmas/solicitudes/${d.solicitud_id}/cancelar`, { method: 'POST' }), 'Pedido cancelado')
const omitir = (tipo) => accion(async () => { await fetchJSON(`/firmas/ot/${encodeURIComponent(props.ot)}/${tipo}/omitir`, { method: 'POST', body: JSON.stringify({ motivo: motivo.value.trim() }) }); omitiendo.value = ''; motivo.value = '' }, 'Registrado')
onMounted(() => { cargar(); timer = setInterval(cargar, 4000) }) // se entera solo cuando el cliente firma
onBeforeUnmount(() => clearInterval(timer))
</script>

<style scoped>
.fc__doc { border: 1px solid var(--border-soft); border-radius: 10px; padding: 10px 12px; margin: 10px 0; }
.fc__cab { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.fc__estado { font-size: .8rem; padding: 2px 8px; border-radius: 99px; background: var(--surface-sunken, #eee); }
.fc__estado--firmada { background: #d1f2d9; color: #14532d; }
.fc__estado--desactualizada, .fc__estado--pendiente { background: #fde9c4; color: #7a4a00; }
.fc__acc { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.fc__pant { margin: 8px 0; }
.fc__omitir { display: flex; gap: 8px; margin-top: 8px; }
</style>
