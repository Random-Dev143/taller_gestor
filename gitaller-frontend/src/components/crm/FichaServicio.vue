<template>
  <section class="card fs">
    <header class="fs__cab">
      <h3>Servicio de la unidad</h3>
      <button v-if="u && !editando && puedeEditar" class="btn btn-ghost btn-sm" @click="editar">Editar datos</button>
    </header>
    <p v-if="!u" class="sub">Cargando…</p>
    <template v-else>
      <p v-if="prox" class="fs__prox" :class="{ 'fs__prox--vencido': prox.dias_para_vencer < 0 }">
        <strong>{{ prox.tipo === 'pdi' ? 'Primer servicio' : 'Próximo servicio' }}:</strong>
        {{ fechaCorta(prox.vence) }} <small>({{ textoDia(prox.vence, hoy) }}, {{ MOTIVOS_VENCIMIENTO[prox.motivo] }})</small>
        <small v-if="prox.ultimo" class="sub"> · último servicio {{ fechaCorta(prox.ultimo.fecha) }}<template v-if="prox.ultimo.ot"> (OT {{ prox.ultimo.ot }})</template></small>
      </p>
      <p v-else class="sub">Sin datos para calcular el próximo servicio: cargá la fecha de entrega o el último servicio.</p>

      <dl v-if="!editando" class="fs__datos">
        <div><dt>Entrega</dt><dd>{{ u.fecha_entrega ? fechaCorta(u.fecha_entrega) : '—' }}</dd></div>
        <div><dt>Inicio de garantía</dt><dd>{{ u.inicio_garantia ? fechaCorta(u.inicio_garantia) : '—' }}</dd></div>
        <div><dt>Intervalo</dt><dd>{{ intervaloTxt }}</dd></div>
        <div><dt>Último servicio cargado</dt><dd>{{ u.ult_servicio_fecha ? fechaCorta(u.ult_servicio_fecha) : '—' }}</dd></div>
      </dl>

      <details v-if="!editando && sug && sug.repuestos.length" class="fs__sug" open>
        <summary>Repuestos sugeridos para el servicio <small class="sub">(según {{ sug.ots_base }} servicio(s) {{ sug.alcance === 'modelo' ? 'del mismo modelo' : 'de la flota' }})</small></summary>
        <table class="fs__tabla">
          <thead><tr><th>Código</th><th>Repuesto</th><th class="r">Cant.</th><th class="r">Se usó</th><th class="r">Stock</th><th class="r">Importe</th></tr></thead>
          <tbody><tr v-for="r in sug.repuestos" :key="r.catalogo_id">
            <td>{{ r.np }}</td><td>{{ r.descripcion }}<small v-if="r.en_ultimo_servicio" class="sub"> · en el último servicio</small></td>
            <td class="r">{{ r.cantidad_sugerida }}</td><td class="r">{{ r.porcentaje }} %</td>
            <td class="r" :class="{ 'fs__falta': !r.hay_stock }">{{ r.stock_actual }}</td><td class="r">{{ moneda(r.importe) }}</td></tr></tbody>
        </table>
        <p class="sub">Total estimado {{ moneda(sug.total_estimado) }}<template v-if="sug.faltantes"> · <span class="fs__falta">{{ sug.faltantes }} sin stock suficiente</span></template>.</p>
      </details>

      <form v-else-if="editando" class="fs__form" @submit.prevent="guardar">
        <div class="form-group"><label>Fecha de entrega</label><input type="date" v-model="f.fecha_entrega" /></div>
        <div class="form-group"><label>Inicio de garantía</label><input type="date" v-model="f.inicio_garantia" /></div>
        <div class="form-group"><label>Servicio cada (km)</label><input type="number" min="1" step="1" v-model="f.intervalo_km" placeholder="Ej.: 40000" /></div>
        <div class="form-group"><label>Servicio cada (horas de motor)</label><input type="number" min="1" step="1" v-model="f.intervalo_horas_motor" placeholder="Opcional" /></div>
        <div class="form-group"><label>Servicio cada (meses)</label><input type="number" min="1" step="1" v-model="f.intervalo_meses" placeholder="Por defecto el de Configuración" /></div>
        <div class="form-group"><label>Último servicio: fecha</label><input type="date" v-model="f.ult_servicio_fecha" /></div>
        <div class="form-group"><label>Último servicio: km</label><input type="number" min="1" step="1" v-model="f.ult_servicio_km" /></div>
        <div class="form-group"><label>Último servicio: horas de motor</label><input type="number" min="1" step="1" v-model="f.ult_servicio_hs" /></div>
        <p class="sub fs__ayuda">Solo hace falta cargar el último servicio si fue antes de usar el sistema; si hay OT de servicio en el historial, se detecta solo. Vence lo primero que llegue: el tiempo, los km o las horas.</p>
        <p v-if="error" class="error-msg">{{ error }}</p>
        <div class="fs__acc"><button type="button" class="btn btn-ghost" @click="editando = false">Cancelar</button><button class="btn btn-primary" :disabled="enviando">Guardar</button></div>
      </form>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useAuthStore } from '../../stores/useAuthStore'
import { MOTIVOS_VENCIMIENTO, textoDia } from '../../utils/crm.js'
import { hoyIso, fechaCorta } from '../../utils/esperas.js'
const moneda = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n || 0)

const props = defineProps({ patente: { type: String, required: true } })
const { fetchJSON } = useApi()
const toast = useToast()
const authStore = useAuthStore()
const hoy = hoyIso()
const u = ref(null), prox = ref(null), sug = ref(null), editando = ref(false), f = ref({}), error = ref(''), enviando = ref(false)
const puedeEditar = computed(() => (authStore.usuario?.permisos || []).includes('agenda_gestionar'))
const CAMPOS = ['fecha_entrega', 'inicio_garantia', 'intervalo_km', 'intervalo_horas_motor', 'intervalo_meses', 'ult_servicio_fecha', 'ult_servicio_km', 'ult_servicio_hs']
const intervaloTxt = computed(() => {
  if (!u.value) return ''
  const p = []
  if (u.value.intervalo_km) p.push(`${u.value.intervalo_km.toLocaleString('es-AR')} km`)
  if (u.value.intervalo_horas_motor) p.push(`${u.value.intervalo_horas_motor.toLocaleString('es-AR')} h de motor`)
  p.push(u.value.intervalo_meses ? `${u.value.intervalo_meses} meses` : 'meses por defecto')
  return p.join(' · ')
})

const cargar = async () => {
  try { u.value = await fetchJSON(`/unidades/${encodeURIComponent(props.patente)}`) } catch (err) { toast.error(errMsg(err)); return }
  try { prox.value = (await fetchJSON(`/crm/proximos-servicios?patente=${encodeURIComponent(props.patente)}`))[0] || null } catch (_) { prox.value = null }
  try { sug.value = await fetchJSON(`/crm/proximos-servicios/repuestos?patente=${encodeURIComponent(props.patente)}`) } catch (_) { sug.value = null }
}
const editar = () => { f.value = Object.fromEntries(CAMPOS.map(c => [c, u.value[c] ?? ''])); error.value = ''; editando.value = true }
const guardar = async () => {
  enviando.value = true; error.value = ''
  try {
    await fetchJSON(`/unidades/${u.value.id}`, { method: 'PUT', body: JSON.stringify({ cliente: u.value.cliente, unidad: u.value.unidad, telefono: u.value.telefono, correo: u.value.correo, contacto_nombre: u.value.contacto_nombre, contacto_apellido: u.value.contacto_apellido, ...f.value }) })
    toast.success('Datos de servicio guardados'); editando.value = false; await cargar()
  } catch (err) { error.value = errMsg(err) } finally { enviando.value = false }
}
onMounted(cargar)
</script>

<style scoped>
.fs { display: grid; gap: 8px; }
.fs__cab { display: flex; justify-content: space-between; align-items: center; }
.fs__cab h3 { margin: 0; font-size: .95rem; }
.fs__prox { margin: 0; }
.fs__prox--vencido { color: var(--danger, #b91c1c); }
.fs__datos { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; margin: 0; }
.fs__datos dt { font-size: .72rem; color: var(--muted); }
.fs__datos dd { margin: 0; }
.fs__form { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px; }
.fs__sug summary { cursor: pointer; font-weight: 600; font-size: .9rem; }
.fs__tabla { width: 100%; border-collapse: collapse; font-size: .85rem; margin: 6px 0; } .fs__tabla th, .fs__tabla td { padding: 3px 6px; text-align: left; } .fs__tabla .r { text-align: right; font-variant-numeric: tabular-nums; }
.fs__falta { color: var(--danger, #b91c1c); font-weight: 700; }
.fs__ayuda, .error-msg, .fs__acc { grid-column: 1 / -1; }
.fs__acc { display: flex; justify-content: flex-end; gap: 8px; }
.error-msg { color: var(--danger, #b91c1c); font-size: .85rem; }
</style>
