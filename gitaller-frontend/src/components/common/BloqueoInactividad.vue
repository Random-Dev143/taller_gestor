<template>
  <teleport to="body">
    <div v-if="bloqueado" class="modal-overlay bloqueo" role="alertdialog" aria-modal="true" aria-labelledby="blq-t">
      <div class="modal-content" style="max-width: 380px;">
        <h2 id="blq-t">Pantalla bloqueada</h2>
        <p class="ayuda">Pasaron {{ minutos }} minutos sin actividad. Ingresá tu contraseña para seguir como <strong>{{ nombre }}</strong>.</p>
        <input ref="campo" type="password" v-model="clave" class="form-control" autocomplete="current-password" placeholder="Contraseña" @keyup.enter="desbloquear" />
        <p v-if="error" class="alert">{{ error }}</p>
        <div class="acciones">
          <button class="btn btn-secondary" @click="salir">Cerrar sesión</button>
          <button class="btn btn-primary" :disabled="trabajando" @click="desbloquear">Desbloquear</button>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useAuthStore } from '../../stores/useAuthStore'
import { useApi } from '../../composables/useApi'

// Bloqueo por inactividad (Fase 1): después de N minutos sin tocar nada se pide la contraseña de nuevo.
// N sale de cumplimiento_config.bloqueo_inactividad_min (0 = apagado) y llega en /auth/me.
const auth = useAuthStore()
const { fetchJSON, setToken } = useApi()

const bloqueado = ref(false)
const clave = ref('')
const error = ref('')
const trabajando = ref(false)
const campo = ref(null)
let temporizador = null

const minutos = computed(() => Number(auth.usuario?.bloqueo_inactividad_min) || 0)
const nombre = computed(() => auth.usuario?.nombre || auth.usuario?.email || '')

const armar = () => {
  clearTimeout(temporizador)
  if (!auth.isAuthenticated || !minutos.value || bloqueado.value) return
  temporizador = setTimeout(() => { bloqueado.value = true }, minutos.value * 60000)
}
const actividad = () => { if (!bloqueado.value) armar() }
const EVENTOS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll']

watch([minutos, () => auth.isAuthenticated], armar)
watch(bloqueado, async (v) => { if (v) { clave.value = ''; error.value = ''; await nextTick(); campo.value && campo.value.focus() } })

onMounted(() => { EVENTOS.forEach((e) => window.addEventListener(e, actividad, { passive: true })); armar() })
onBeforeUnmount(() => { EVENTOS.forEach((e) => window.removeEventListener(e, actividad)); clearTimeout(temporizador) })

const desbloquear = async () => {
  if (!clave.value) { error.value = 'Ingresá tu contraseña.'; return }
  trabajando.value = true; error.value = ''
  try {
    const r = await fetchJSON('/auth/login', { method: 'POST', body: JSON.stringify({ email: auth.usuario.email, password: clave.value }) })
    if (r && r.token) setToken(r.token)
    bloqueado.value = false
    armar()
  } catch (e) {
    error.value = (e && e.error) || 'Contraseña incorrecta.'
  } finally { trabajando.value = false }
}
const salir = async () => { bloqueado.value = false; await auth.logout(); window.location.href = '/login' }
</script>

<style scoped>
.bloqueo { z-index: 10000; backdrop-filter: blur(6px); }
.ayuda { color: var(--muted); font-size: 0.9rem; margin: 0 0 14px; }
.acciones { display: flex; justify-content: space-between; gap: 10px; margin-top: 14px; }
</style>
