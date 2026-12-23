<template>
  <section class="card fc">
    <p v-if="!cfg" class="sub">Cargando…</p>
    <template v-else>
      <h3>Datos del emisor</h3>
      <div class="fc__grid">
        <label>Razón social<input v-model="cfg.emisor.razon_social" class="form-control" :disabled="!editar" /></label>
        <label>CUIT<input v-model="cfg.emisor.cuit" class="form-control" placeholder="30-12345678-9" :disabled="!editar" /></label>
        <label>Condición frente al IVA<select v-model.number="cfg.emisor.condicion_iva" class="form-control" :disabled="!editar"><option v-for="(t, k) in condiciones" :key="k" :value="Number(k)">{{ t }}</option></select></label>
        <label>Ingresos Brutos<input v-model="cfg.emisor.iibb" class="form-control" :disabled="!editar" /></label>
        <label>Inicio de actividades<input v-model="cfg.emisor.inicio_actividades" type="date" class="form-control" :disabled="!editar" /></label>
        <label>Domicilio comercial<input v-model="cfg.emisor.domicilio" class="form-control" :disabled="!editar" /></label>
      </div>

      <h3>Puntos de venta</h3>
      <table class="fc__pv"><thead><tr><th>N.º</th><th>Descripción</th><th>Activo</th><th></th></tr></thead>
        <tbody><tr v-for="(p, i) in cfg.puntos_venta" :key="i">
          <td><input v-model.number="p.nro" type="number" min="1" max="99999" class="form-control fc__n" :disabled="!editar" /></td>
          <td><input v-model="p.descripcion" class="form-control" :disabled="!editar" /></td>
          <td><input v-model="p.activo" type="checkbox" :disabled="!editar" /></td>
          <td><button v-if="editar && cfg.puntos_venta.length > 1" class="btn btn-ghost btn-sm" @click="cfg.puntos_venta.splice(i, 1)">✕</button></td></tr></tbody></table>
      <button v-if="editar" class="btn btn-outline btn-sm" @click="cfg.puntos_venta.push({ nro: siguientePv, descripcion: '', activo: true })">+ Punto de venta</button>
      <label class="fc__una">Punto de venta por defecto
        <select v-model.number="cfg.pto_vta_defecto" class="form-control fc__n2" :disabled="!editar"><option v-for="p in cfg.puntos_venta" :key="p.nro" :value="p.nro">{{ p.nro }}</option></select></label>

      <h3>IVA y plazos</h3>
      <div class="fc__grid">
        <label>IVA por defecto (%)<select v-model.number="cfg.iva_defecto" class="form-control" :disabled="!editar"><option v-for="a in alicuotas" :key="a" :value="a">{{ a }}</option></select></label>
        <label>Alícuotas habilitadas (separadas por espacio)<input v-model="alicuotasTxt" class="form-control" placeholder="0 10.5 21 27" :disabled="!editar" /></label>
        <label>Plazo de pago por defecto (días)<input v-model.number="cfg.plazo_dias" type="number" min="0" class="form-control" :disabled="!editar" /></label>
      </div>

      <h3>Costos</h3>
      <div class="fc__grid">
        <label>Costo de una hora de mano de obra ($)<input v-model="costoHora" class="form-control" inputmode="decimal" placeholder="0" :disabled="!editar" /></label>
      </div>
      <p class="sub">Se usa para calcular cuánto deja cada OT (pestaña Rentabilidad): horas trabajadas × este costo. Sin cargarlo, la mano de obra se cuenta sin costo.</p>

      <h3>Deuda y bloqueos</h3>
      <div class="fc__grid">
        <label>Avisar cuando el atraso supere (días)<input v-model.number="cfg.dias_gracia" type="number" min="0" class="form-control" :disabled="!editar" /></label>
        <label class="fc__chk"><input v-model="cfg.avisar_por_deuda" type="checkbox" :disabled="!editar" /> Avisar por deuda vencida o límite de crédito superado</label>
        <label class="fc__chk"><input v-model="cfg.exigir_permiso_bloqueo" type="checkbox" :disabled="!editar" /> Un cliente bloqueado solo se atiende con permiso especial</label>
      </div>
      <p class="sub">El aviso es automático y no frena el trabajo. El bloqueo se pone a mano desde la ficha del cliente, con un motivo. El límite de crédito y el plazo se pueden ajustar por cliente.</p>
      <p v-if="error" class="fc__error">{{ error }}</p>
      <div v-if="editar" class="fc__acc"><button class="btn btn-primary" :disabled="guardando" @click="guardar">Guardar configuración</button></div>
      <p v-else class="sub">Solo lo puede cambiar quien tenga el permiso «configurar finanzas».</p>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { parseNumero } from '../../utils/numeros'

defineProps({ editar: { type: Boolean, default: false } })
const emit = defineEmits(['guardado'])
const { fetchJSON } = useApi(); const toast = useToast()
const costoHora = ref('0'); const cfg = ref(null); const condiciones = ref({}); const alicuotasTxt = ref(''); const error = ref(''); const guardando = ref(false)
const alicuotas = computed(() => { const l = alicuotasTxt.value.split(/\s+/).map((x) => parseNumero(x)).filter((n) => Number.isFinite(n) && n >= 0); return l.length ? l : [cfg.value?.iva_defecto ?? 21] })
const siguientePv = computed(() => Math.max(0, ...(cfg.value?.puntos_venta || []).map((p) => p.nro)) + 1)
const cargar = async () => {
  try { const r = await fetchJSON('/finanzas/config'); cfg.value = r.config; costoHora.value = String(r.config.costo_hora || 0); condiciones.value = r.condiciones_iva; alicuotasTxt.value = r.config.alicuotas.join(' ') } catch (e) { error.value = errMsg(e) }
}
const guardar = async () => {
  error.value = ''; guardando.value = true
  try {
    const r = await fetchJSON('/finanzas/config', { method: 'PUT', body: JSON.stringify({ ...cfg.value, alicuotas: alicuotas.value, costo_hora: parseNumero(costoHora.value) || 0 }) })
    cfg.value = r; costoHora.value = String(r.costo_hora || 0); alicuotasTxt.value = r.alicuotas.join(' '); toast.success('Configuración guardada.'); emit('guardado')
  } catch (e) { error.value = errMsg(e) } finally { guardando.value = false }
}
onMounted(cargar)
</script>

<style scoped>
.fc h3 { margin: 18px 0 8px; font-size: 1rem; }
.fc__grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.fc label { display: grid; gap: 3px; font-size: .88rem; }
.fc__chk { display: flex !important; align-items: center; gap: 8px; align-self: end; }
.fc__una { margin-top: 10px; max-width: 220px; }
.fc__pv { width: 100%; max-width: 640px; border-collapse: collapse; margin-bottom: 8px; } .fc__pv th, .fc__pv td { padding: 4px 6px; text-align: left; }
.fc__n { max-width: 100px; } .fc__n2 { max-width: 120px; }
.fc__acc { margin-top: 14px; } .fc__error { color: var(--danger-solid); }
.sub { font-size: .85rem; color: var(--muted); }
@media (max-width: 800px) { .fc__grid { grid-template-columns: 1fr; } }
</style>
