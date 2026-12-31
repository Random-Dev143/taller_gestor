<template>
  <section class="bloque">
    <h3>Documentos de la OT</h3>
    <p class="sub">Se arman con los datos actuales de la OT. «Ver» no cuenta como copia impresa; «Imprimir» sí.</p>
    <div v-for="d in filas" :key="d.tipo" class="dsis">
      <div class="dsis__cab">
        <strong>{{ d.nombre }}</strong>
        <span v-if="d.chip" :class="['dsis__chip', 'dsis__chip--' + d.estado]">{{ d.chip }}</span>
        <span :class="['dsis__chip', d.enCarpeta ? 'dsis__chip--ok' : '']">{{ d.enCarpeta ? 'En la carpeta' : 'No está en la carpeta' }}</span>
      </div>
      <div class="dsis__acc">
        <button class="btn btn-secondary btn-sm" :disabled="ocupado" @click="ver(d.tipo)">Ver</button>
        <button class="btn btn-secondary btn-sm" :disabled="ocupado" @click="imprimir(d.tipo)">Imprimir</button>
        <button v-if="d.firmable && d.estado === 'firmada'" class="btn btn-secondary btn-sm" :disabled="ocupado" @click="verFirmado(d.tipo)">Ver firmado</button>
        <button v-if="d.firmable && puedeFirmar" class="btn btn-primary btn-sm" :disabled="ocupado" @click="modalFirma = true">{{ d.estado === 'firmada' ? 'Firmar de nuevo' : 'Firmar' }}</button>
      </div>
    </div>
    <div v-if="puedeRegenerar" class="dsis__regen">
      <button class="btn btn-warning btn-sm" :disabled="ocupado" @click="confirmando = true">Regenerar documentos</button>
      <span class="sub">Reemplaza los de la carpeta por versiones nuevas. Los que tienen la firma del cliente no se borran: el nuevo lleva otro nombre.</span>
    </div>

    <div v-if="confirmando" class="modal-overlay" @click.self="confirmando = false">
      <div class="modal-content" style="max-width: 480px;">
        <h3>Regenerar los documentos</h3>
        <p>Se van a armar de nuevo con los datos actuales de la OT: {{ filas.map(f => f.nombre).join(', ') }}.</p>
        <p class="sub">Los que ya estaban en la carpeta se dan de baja y se borran. Los firmados por el cliente se conservan. Cada documento nuevo cuenta como una copia más.</p>
        <div style="display: flex; gap: 10px; margin-top: 12px;">
          <button class="btn btn-warning" :disabled="ocupado" @click="regenerar">{{ ocupado ? 'Regenerando…' : 'Regenerar' }}</button>
          <button class="btn btn-secondary" @click="confirmando = false">Cancelar</button>
        </div>
      </div>
    </div>
    <ModalFirmaCliente v-if="modalFirma" :ot="ot" @close="modalFirma = false; cargar()" />
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useApi } from '../../composables/useApi'
import { useDocumentosOT } from '../../composables/useDocumentosOT'
import { useToast, errMsg } from '../../composables/useToast'
import { useAuthStore } from '../../stores/useAuthStore'
import ModalFirmaCliente from './ModalFirmaCliente.vue'

const props = defineProps({ ot: { type: String, required: true }, docs: { type: Array, default: () => [] } })
const emit = defineEmits(['cambio'])
const { fetchJSON, API_BASE, getToken } = useApi()
const { armar, imprimir: imprimirDoc, ver: verDoc } = useDocumentosOT()
const toast = useToast()
const auth = useAuthStore()
const permisos = computed(() => auth.usuario?.permisos || [])
const puedeRegenerar = computed(() => permisos.value.includes('ot_documento_subir') && permisos.value.includes('ot_documento_borrar'))
const puedeFirmar = computed(() => permisos.value.includes('firma_solicitar'))

const lleva = ref(false)
const firmas = ref(null)
const ocupado = ref(false)
const confirmando = ref(false)
const modalFirma = ref(false)

const PATRON = { ingreso: /(- ingreso\.pdf$|apertura)/i, cierre: /^Orden de cierre/i, garantia: /^Anexo de garantia/i }
const ETIQUETA = { sin_firma: 'Sin firma', pendiente: 'Esperando al cliente', firmada: 'Firmada', desactualizada: 'Cambió después de firmar', omitida: 'Sin firma (con motivo)' }

const filas = computed(() => {
  const base = [{ tipo: 'ingreso', nombre: 'OT de ingreso (con dorso)', firmable: true }, { tipo: 'cierre', nombre: 'Orden de cierre', firmable: true }]
  if (lleva.value) base.push({ tipo: 'garantia', nombre: 'Anexo de garantía', firmable: false })
  const activa = !!(firmas.value && firmas.value.config.activo)
  return base.map(b => {
    const f = activa && b.firmable ? firmas.value.documentos.find(x => x.tipo === b.tipo) : null
    return { ...b, firmable: activa && b.firmable, estado: f ? f.estado : '', chip: f ? ETIQUETA[f.estado] : '',
      enCarpeta: props.docs.some(d => d.tipo === 'ot' && !d.borrado_en && PATRON[b.tipo].test(d.nombre_original || '')) }
  })
})

const cargar = async () => {
  try { lleva.value = !!(await fetchJSON(`/cumplimiento/os/${encodeURIComponent(props.ot)}`)).lleva_reclamo } catch (_) { lleva.value = false }
  try { firmas.value = await fetchJSON(`/firmas/ot/${encodeURIComponent(props.ot)}`) } catch (_) { firmas.value = null }
}
const ver = async (tipo) => { ocupado.value = true; try { await verDoc(props.ot, tipo) } finally { ocupado.value = false } }
const verFirmado = async (tipo) => { ocupado.value = true; try { await verDoc(props.ot, tipo, { firmado: true }) } finally { ocupado.value = false } }
const imprimir = async (tipo) => { ocupado.value = true; try { await imprimirDoc(props.ot, tipo) } finally { ocupado.value = false } }

const regenerar = async () => {
  ocupado.value = true
  try {
    const fd = new FormData()
    for (const f of filas.value) {
      const { blob, nombre } = await armar(props.ot, f.tipo)
      fd.append(f.tipo, blob, nombre)
    }
    const res = await fetch(`${API_BASE}/ot-documentos/${encodeURIComponent(props.ot)}/regenerar`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'No se pudieron regenerar los documentos')
    const cons = (data.documentos || []).reduce((a, d) => a + d.conservados_firmados, 0)
    toast.success(`Documentos regenerados${cons ? ` (${cons} firmado${cons === 1 ? '' : 's'} conservado${cons === 1 ? '' : 's'})` : ''}`)
    confirmando.value = false
    emit('cambio')
  } catch (e) { toast.error(errMsg(e)) } finally { ocupado.value = false }
}
onMounted(cargar)
</script>

<style scoped>
.bloque { border-top: 1px solid var(--border); padding-top: 10px; margin-top: 14px; }
.bloque h3 { margin: 0 0 4px; }
.sub { font-size: 0.82rem; color: var(--text-soft); }
.dsis { border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; margin: 8px 0; }
.dsis__cab { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.dsis__acc { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.dsis__chip { font-size: 0.74rem; padding: 1px 8px; border-radius: 10px; background: var(--border-soft); color: var(--text-soft); }
.dsis__chip--ok, .dsis__chip--firmada { background: #d1f2d9; color: #14532d; }
.dsis__chip--desactualizada, .dsis__chip--pendiente { background: #fde9c4; color: #7a4a00; }
.dsis__regen { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 8px; }
</style>
