<template>
  <section class="tr">
    <header class="tr__cab">
      <h4>Repuestos del turno</h4>
      <small class="sub">Escribí lo que hace falta, en criollo; repuestos lo confirma antes de que llegue la unidad.</small>
    </header>

    <p v-if="cargando" class="sub">Cargando…</p>
    <ul v-else-if="items.length" class="tr__lista">
      <li v-for="i in items" :key="i.id" class="tr__item">
        <span class="tr__txt"><strong class="num">{{ i.cantidad }} ×</strong> {{ i.descripcion }}</span>
        <span v-if="i.confirmado" class="tr__est tr__est--ok" :title="`Confirmó ${i.confirmado_por || 'repuestos'}`">Confirmado</span>
        <span v-else-if="i.pedido_enviado_en" class="tr__est" title="Se envió el pedido por correo">Pedido enviado</span>
        <span v-else class="tr__est tr__est--pend">Sin enviar</span>
        <button v-if="puedeCargar && !i.confirmado" class="btn btn-ghost btn-sm" type="button" title="Quitar" :disabled="ocupado" @click="quitar(i)">Quitar</button>
      </li>
    </ul>
    <p v-else class="sub">Todavía no se pidió ningún repuesto para este turno.</p>

    <form v-if="puedeCargar" class="tr__form" @submit.prevent="agregar">
      <input v-model="nuevo.descripcion" class="form-control" maxlength="200" placeholder="Qué repuesto hace falta (ej. kit de distribución Daily 2.3)" />
      <input v-model="nuevo.cantidad" class="form-control tr__cant" inputmode="decimal" aria-label="Cantidad" />
      <button class="btn btn-primary btn-sm" :disabled="ocupado || !nuevo.descripcion.trim()">Pedir</button>
    </form>
    <p v-if="aviso" class="tr__aviso">{{ aviso }}</p>
  </section>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useAuthStore } from '../../stores/useAuthStore'

// Repuestos pedidos desde el turno (antes de que exista la OT). Son los mismos que ve el tablero de procesos.
const props = defineProps({ turnoId: { type: Number, required: true } })
const { fetchJSON } = useApi()
const toast = useToast()
const auth = useAuthStore()
const permisos = computed(() => auth.usuario?.permisos || [])
const puedeCargar = computed(() => ['turno_gestionar', 'repuesto_solicitar', 'repuesto_confirmar'].some(p => permisos.value.includes(p)))

const items = ref([])
const cargando = ref(false)
const ocupado = ref(false)
const aviso = ref('')
const nuevo = ref({ descripcion: '', cantidad: '1' })

const cargar = async () => {
  cargando.value = true
  try { items.value = await fetchJSON(`/tablero/turnos/${props.turnoId}/repuestos`) } catch (e) { items.value = []; aviso.value = errMsg(e) } finally { cargando.value = false }
}
const agregar = async () => {
  ocupado.value = true; aviso.value = ''
  try {
    const r = await fetchJSON(`/tablero/turnos/${props.turnoId}/repuestos`, { method: 'POST', body: JSON.stringify({ descripcion: nuevo.value.descripcion, cantidad: nuevo.value.cantidad }) })
    nuevo.value = { descripcion: '', cantidad: '1' }
    toast.success('Repuesto pedido')
    if (r.correo && !r.correo.enviado && r.correo.motivo) aviso.value = `Quedó cargado, pero el correo no salió: ${r.correo.motivo}`
    await cargar()
  } catch (e) { toast.error(errMsg(e)) } finally { ocupado.value = false }
}
const quitar = async (i) => {
  ocupado.value = true
  try { await fetchJSON(`/tablero/repuestos/${i.id}`, { method: 'DELETE' }); await cargar() } catch (e) { toast.error(errMsg(e)) } finally { ocupado.value = false }
}
onMounted(cargar)
watch(() => props.turnoId, () => { aviso.value = ''; cargar() })
</script>

<style scoped>
.tr { border: 1px solid var(--border-soft); border-radius: 8px; padding: 10px 12px; margin: 10px 0; display: grid; gap: 8px; }
.tr__cab h4 { margin: 0; font-size: .95rem; }
.tr__lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.tr__item { display: flex; gap: 10px; align-items: center; }
.tr__txt { flex: 1; min-width: 0; }
.tr__est { font-size: .74rem; padding: 1px 8px; border-radius: 999px; background: var(--chip-bg); color: var(--muted); white-space: nowrap; }
.tr__est--ok { background: var(--status-done-bg, var(--chip-bg)); color: var(--status-done-text, var(--success-solid)); }
.tr__est--pend { background: var(--status-warn-bg); color: var(--status-warn-text); }
.tr__form { display: flex; gap: 8px; }
.tr__form .form-control:first-child { flex: 1; }
.tr__cant { width: 70px; }
.tr__aviso { margin: 0; font-size: .82rem; color: var(--status-warn-text); }
</style>
