<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Firma del cliente en pantalla</h3>
      <p>El cliente ve la OT de apertura o la orden de cierre en una pantalla táctil (una PC o tablet del mostrador, abierta en <strong>/firmar</strong>) y firma con el dedo. Los presupuestos no se firman. La firma queda guardada en el servidor del taller, no se puede modificar ni borrar, y el PDF firmado se suma al legajo de la OT.</p>
    </header>
    <form v-if="cfg" @submit.prevent="guardar">
      <div class="form-grid">
        <div class="form-group span-full">
          <label class="check-line"><input type="checkbox" v-model="cfg.activo" /> Usar la firma del cliente en pantalla</label>
        </div>
        <div class="form-group span-full">
          <label class="check-line"><input type="checkbox" v-model="cfg.exigir" :disabled="!cfg.activo" /> Exigir la firma para entregar la unidad</label>
          <p class="hint">Con esto prendido, la OT no se entrega si falta la firma de la apertura o del cierre (o el motivo de por qué no se pudo firmar). Si después de firmar se cambian valores, se agregan actividades o comentarios, hay que firmar de nuevo; corregir un error de tipeo no lo pide.</p>
        </div>
      </div>
      <div class="form-group span-full" style="margin-top:8px">
        <label>Pantallas de firma (una por línea; dejalo vacío si hay una sola)</label>
        <textarea class="form-control" rows="3" v-model="pantallasTxt" placeholder="Mostrador&#10;Oficina&#10;Asesor 2"></textarea>
        <p class="hint">Cada pantalla se identifica la primera vez que se abre <strong>/firmar</strong> en ese equipo (elige su nombre de la lista y queda recordado). Al pedir la firma, el asesor elige a qué pantalla va el documento.</p>
      </div>
      <p class="hint">Para la pantalla del mostrador: creá un usuario con un perfil que tenga solo «Usar la pantalla de firma del cliente», iniciá sesión en ese equipo y abrí la dirección <strong>/firmar</strong>. Para quienes piden la firma desde la OT, el permiso es «Pedir la firma del cliente».</p>
      <div style="margin-top:10px"><button class="btn btn-success" :disabled="guardando">{{ guardando ? 'Guardando…' : 'Guardar' }}</button></div>
    </form>
  </section>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const { fetchJSON } = useApi()
const toast = useToast()
const cfg = ref(null)
const guardando = ref(false)
const pantallasTxt = ref('')

const cargar = async () => { try { cfg.value = await fetchJSON('/firmas/config'); pantallasTxt.value = (cfg.value.pantallas || []).join('\n') } catch (e) { toast.error(errMsg(e)) } }
const guardar = async () => {
  guardando.value = true
  try {
    cfg.value = await fetchJSON('/firmas/config', { method: 'PUT', body: JSON.stringify({ activo: !!cfg.value.activo, exigir: !!cfg.value.activo && !!cfg.value.exigir, pantallas: pantallasTxt.value.split('\n').map((x) => x.trim()).filter(Boolean) }) })
    pantallasTxt.value = (cfg.value.pantallas || []).join('\n'); toast.success('Firma del cliente guardada')
  } catch (e) { toast.error(errMsg(e)); await cargar() } finally { guardando.value = false }
}
onMounted(cargar)
</script>
