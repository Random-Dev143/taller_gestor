<template>
  <section class="card config-block">
    <header class="config-block__head">
      <h3>Pedido de repuestos por correo</h3>
      <p>Cuando se carga un repuesto a un turno, la app puede mandar el pedido por correo. Se puede desactivar; con el envío apagado los repuestos se cargan igual y el pedido se hace a mano.</p>
    </header>
    <form v-if="cfg" @submit.prevent="guardar">
      <div class="form-grid">
        <div class="form-group span-full">
          <label class="check-line"><input type="checkbox" v-model="cfg.activo" /> Enviar el pedido por correo al cargar repuestos</label>
        </div>
        <div class="form-group"><label>Destinatario <small class="hint">(varios, separados por coma)</small></label><input type="text" v-model="cfg.destinatario" placeholder="repuestos@concesionario.com" /></div>
        <div class="form-group"><label>Remitente</label><input type="email" v-model="cfg.remitente" placeholder="taller@concesionario.com" /></div>
        <div class="form-group span-full"><label>Asunto</label><input type="text" maxlength="120" v-model="cfg.asunto" /></div>
        <div class="form-group"><label>Servidor SMTP</label><input type="text" v-model="cfg.smtp_host" placeholder="smtp.concesionario.com" autocomplete="off" /></div>
        <div class="form-group"><label>Puerto</label><input type="number" min="1" max="65535" v-model.number="cfg.smtp_puerto" /></div>
        <div class="form-group"><label>Usuario</label><input type="text" v-model="cfg.smtp_usuario" autocomplete="off" /></div>
        <div class="form-group"><label>Contraseña</label><input type="password" v-model="clave" autocomplete="new-password" :placeholder="cfg.smtp_clave_guardada ? 'Guardada: escribí otra solo para cambiarla' : ''" /></div>
        <div class="form-group span-full"><label class="check-line"><input type="checkbox" v-model="cfg.smtp_seguro" /> Conexión segura directa (SSL, puerto 465). Destildado = STARTTLS (587).</label></div>
      </div>
      <div style="display:flex;gap:10px;margin-top:10px">
        <button class="btn btn-success" :disabled="guardando">{{ guardando ? 'Guardando…' : 'Guardar' }}</button>
        <button type="button" class="btn btn-secondary" :disabled="probando" @click="probar">{{ probando ? 'Enviando…' : 'Enviar correo de prueba' }}</button>
      </div>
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
const clave = ref('')
const guardando = ref(false)
const probando = ref(false)

const cargar = async () => { try { cfg.value = await fetchJSON('/tablero/correo') } catch (e) { toast.error(errMsg(e)) } }
const guardar = async () => {
  guardando.value = true
  try {
    const { smtp_clave_guardada, ...resto } = cfg.value
    cfg.value = await fetchJSON('/tablero/correo', { method: 'PUT', body: JSON.stringify({ ...resto, smtp_clave: clave.value }) })
    clave.value = ''
    toast.success('Configuración del correo guardada')
  } catch (e) { toast.error(errMsg(e)) } finally { guardando.value = false }
}
const probar = async () => {
  probando.value = true
  try { await fetchJSON('/tablero/correo/probar', { method: 'POST', body: '{}' }); toast.success('Correo de prueba enviado') }
  catch (e) { toast.error(errMsg(e)) } finally { probando.value = false }
}
onMounted(cargar)
</script>
