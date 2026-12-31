<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <ModalFirmaCliente v-if="modalFirma" :ot="ot" @close="modalFirma = false" />
    <div class="modal-content ficha-ot" role="dialog" aria-modal="true">
      <button type="button" class="close-btn" @click="$emit('close')" aria-label="Cerrar">&times;</button>
      <h2>Datos y documentos · OT {{ ot }}</h2>
      <div v-if="cargando" class="loading-state"><div class="spinner"></div>Cargando...</div>
      <p v-else-if="error && !v" class="dot__error">{{ error }}</p>
      <template v-else-if="v">
        <p v-if="v.sellada" class="dot__aviso">La OT está <strong>sellada</strong>: para modificarla hace falta una habilitación aprobada por dos personas.</p>
        <p v-else-if="v.controlada" class="dot__aviso">La OT ya fue controlada: cada cambio pide su causa y queda en el historial.</p>
        <div v-if="v.lleva_reclamo" class="dot__garantia" :class="{ 'dot__garantia--falta': v.faltantes.length }">
          <strong>{{ v.faltantes.length ? 'Garantía / PDI: ficha incompleta. No se puede cerrar hasta cargar:' : 'Garantía / PDI: ficha completa.' }}</strong>
          <ul v-if="v.faltantes.length"><li v-for="f in v.faltantes" :key="f">{{ f }}</li></ul>
          <p v-if="v.faltantes.length" class="sub">Se completa más abajo en esta misma ventana: «Falla expresada por el cliente», «Fecha de la falla», km u horas motor, chasis y las operaciones SRT (podés traerlas de las tareas del taller).</p>
        </div>

        <form @submit.prevent="guardar">
          <h3>Datos de la OT</h3>
          <div class="dot__grid">
            <label>Preorden<input v-model="f.preorden" class="form-control" maxlength="80" /></label>
            <label>Km de ingreso<input v-model="f.kilometraje" class="form-control" inputmode="numeric" /></label>
            <label>Horas motor<input v-model="f.horas_motor" class="form-control" inputmode="numeric" /></label>
            <label>Km de salida<input v-model="f.km_salida" class="form-control" inputmode="numeric" /></label>
            <label>Hora prometida<input v-model="f.hora_prometida" type="datetime-local" class="form-control" /></label>
            <label>Hora reprogramada<input v-model="f.hora_reprogramada" type="datetime-local" class="form-control" /></label>
            <label class="dot__check"><input type="checkbox" v-model="f.retorno" /> Retorno (de un trabajo anterior)</label>
            <label class="dot__check"><input type="checkbox" v-model="f.contrato_mantenimiento" /> Contrato de mantenimiento</label>
            <label class="dot__check"><input type="checkbox" v-model="f.prueba_ruta" /> Prueba de ruta realizada</label>
          </div>
          <label class="dot__ancho">Falla expresada por el cliente <span v-if="v.lleva_reclamo">*</span>
            <textarea v-model="f.falla_cliente" rows="2" class="form-control" maxlength="1500" placeholder="Tal como la dijo el cliente"></textarea>
          </label>
          <div class="dot__grid">
            <label>Fecha de la falla <span v-if="v.lleva_reclamo">*</span><input v-model="f.fecha_falla" type="date" class="form-control" /></label>
            <label>Campañas / PMP verificadas
              <select v-model="f.pmp_verificado" class="form-control"><option :value="null">Sin dato</option><option :value="1">Sí</option><option :value="0">No</option></select>
            </label>
            <label>Referencia de campaña<input v-model="f.pmp_referencia" class="form-control" maxlength="80" /></label>
            <label>Costo estimado
              <select v-model="f.costo_estimado_modo" class="form-control"><option value="a_presupuestar">A presupuestar</option><option value="monto">Monto</option></select>
            </label>
            <label v-if="f.costo_estimado_modo === 'monto'">Monto estimado<input v-model="f.costo_estimado_monto" class="form-control" inputmode="decimal" /></label>
            <label>Presupuesto N°<input v-model="f.presupuesto_nro" class="form-control" maxlength="80" /></label>
          </div>

          <h3>Unidad <small>{{ v.unidad.patente }} · {{ v.unidad.unidad }}</small></h3>
          <div class="dot__grid">
            <label>Chasis / VIN <span v-if="v.lleva_reclamo">*</span><input v-model="u.chasis" class="form-control" maxlength="30" /></label>
            <label>Motor<input v-model="u.motor" class="form-control" maxlength="40" /></label>
            <label>VAN<input v-model="u.van" class="form-control" maxlength="40" /></label>
            <label>Concesionario vendedor<input v-model="u.concesionario_vendedor" class="form-control" maxlength="80" /></label>
            <label>Año / tipo<input v-model="u.anio_tipo" class="form-control" maxlength="40" /></label>
            <label>Fecha de entrega (F/ENTREGA)<input v-model="u.fecha_entrega" type="date" class="form-control" /></label>
            <label>Fin de garantía<input v-model="u.fin_garantia" type="date" class="form-control" /></label>
          </div>

          <h3>Operaciones <small>(1 UT = {{ minutosPorUt }} min · Cargo: C cliente · G garantía · I interno)</small></h3>
          <div class="table-wrap">
            <table class="dot__tabla">
              <thead><tr><th>Requerimiento / falla</th><th>Diagnóstico / causa</th><th>SRT (9 caracteres)</th><th>Operación</th><th>UT</th><th>Cargo</th><th></th></tr></thead>
              <tbody>
                <tr v-for="(o, i) in ops" :key="o.id || 'n' + i" :class="{ 'dot__baja': o.baja }">
                  <td><input v-model="o.requerimiento" class="form-control" :disabled="!!o.baja" maxlength="400" /></td>
                  <td><input v-model="o.diagnostico" class="form-control" :disabled="!!o.baja" maxlength="400" /></td>
                  <td><input v-model="o.srt" class="form-control" :disabled="!!o.baja" placeholder="2954 01 102" maxlength="14" /></td>
                  <td><input v-model="o.descripcion" class="form-control" :disabled="!!o.baja" maxlength="300" /></td>
                  <td><input v-model="o.ut" class="form-control dot__ut" inputmode="decimal" :disabled="!!o.baja" /></td>
                  <td><select v-model="o.cargo" class="form-control" :disabled="!!o.baja"><option>C</option><option>G</option><option>I</option></select></td>
                  <td>
                    <span v-if="o.baja" class="sub" :title="o.baja_motivo">Baja: {{ o.baja_motivo }}</span>
                    <button v-else type="button" class="btn btn-ghost btn-sm" @click="quitarOp(i)">Quitar</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="dot__acciones">
            <button type="button" class="btn btn-secondary btn-sm" @click="agregarOp">+ Operación</button>
            <button v-if="pendientesTareas.length" type="button" class="btn btn-warning btn-sm" @click="traerTareas">Traer {{ pendientesTareas.length }} {{ pendientesTareas.length === 1 ? 'operación' : 'operaciones' }} SRT de las tareas del taller</button>
            <input v-model="qSrt" class="form-control dot__buscar" placeholder="Buscar en el catálogo SRT (código o palabra)" @input="buscarSrt" />
          </div>
          <ul v-if="resultadosSrt.length" class="dot__srt">
            <li v-for="s in resultadosSrt" :key="s.id"><button type="button" class="btn btn-ghost btn-sm" @click="usarSrt(s)"><strong>{{ s.codigo }}</strong> · {{ s.descripcion }} · {{ s.ut }} UT</button></li>
          </ul>
          <p class="sub">Total: {{ totalUt }} UT = {{ totalUt * minutosPorUt }} min.</p>

          <template v-if="v.lleva_reclamo">
            <h3>Anexo de garantía</h3>
            <div class="dot__grid">
              <label>Cuenta de garantía<input v-model="g.cuenta" class="form-control" maxlength="40" /></label>
              <label>Código de avería (13)<input v-model="g.codigo_averia" class="form-control" maxlength="40" /></label>
              <label>Cód. inconveniente (6)<input v-model="g.codigo_inconveniente" class="form-control" maxlength="40" /></label>
              <label>Autorización previa N°<input v-model="g.autorizacion_nro" class="form-control" maxlength="40" /></label>
              <label>Monto autorizado<input v-model="g.autorizacion_monto" class="form-control" inputmode="decimal" /></label>
              <label>Estado de la autorización<input v-model="g.autorizacion_estado" class="form-control" maxlength="40" /></label>
              <label>Fecha de reparación<input v-model="g.fecha_reparacion" type="date" class="form-control" /></label>
              <label>Fecha de pago de la marca<input v-model="g.fecha_pago" type="date" class="form-control" /></label>
              <label>La marca pidió la pieza el<input v-model="g.envio_scrap" type="date" class="form-control" /></label>
              <label>Pieza enviada a la marca el<input v-model="g.pieza_enviada" type="date" class="form-control" /></label>
              <label>Pieza descartada el<input v-model="g.pieza_descartada" type="date" class="form-control" /></label>
            </div>
            <div v-if="v.plazos" class="dot__plazos">
              <p><strong>Reclamar a la marca hasta:</strong> {{ fechaPlazo(v.plazos.limite_reclamo) || '—' }}<span v-if="v.plazos.estado_reclamo === 'reclamado'"> · ya reclamada</span><span v-else-if="v.plazos.estado_reclamo === 'rechazado'"> · claim rechazado</span><span v-else-if="v.plazos.dias_para_reclamar !== null"> · {{ v.plazos.dias_para_reclamar >= 0 ? `quedan ${v.plazos.dias_para_reclamar} días` : `vencido hace ${-v.plazos.dias_para_reclamar} días` }}</span></p>
              <p v-if="v.plazos.estado_pieza !== 'sin_pieza'"><strong>Conservar la pieza hasta:</strong> {{ fechaPlazo(v.plazos.conservar_hasta) || 'se calcula al cargar el pago de la marca' }}</p>
              <ul v-if="v.plazos.alertas.length"><li v-for="a in v.plazos.alertas" :key="a.codigo" :class="'dot__al--' + a.nivel">{{ a.texto }}</li></ul>
            </div>
            <label class="dot__ancho">Causa encontrada<textarea v-model="g.causa" rows="2" class="form-control" maxlength="1500"></textarea></label>
            <label class="dot__ancho">Corrección realizada<textarea v-model="g.correccion" rows="2" class="form-control" maxlength="1500"></textarea></label>
            <div v-if="piezas.length" class="table-wrap">
              <table class="dot__tabla">
                <thead><tr><th>NP</th><th>Pieza</th><th>Cant.</th><th>Causante</th><th>Retirada: etiqueta</th><th>Ubicación</th></tr></thead>
                <tbody>
                  <tr v-for="p in piezas" :key="p.ot_cargo_id">
                    <td>{{ p.np_referencia }}</td><td>{{ p.descripcion_cargo }}</td><td>{{ p.cantidad }}</td>
                    <td><input type="checkbox" v-model="p.es_causante" /></td>
                    <td><input v-model="p.retirada_etiqueta" class="form-control" maxlength="80" /></td>
                    <td><input v-model="p.retirada_ubicacion" class="form-control" maxlength="80" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <p v-if="error" class="dot__error">{{ error }}</p>
          <div class="dot__pie">
            <button class="btn btn-success" :disabled="guardando || !puedeEditar">{{ guardando ? 'Guardando...' : 'Guardar' }}</button>
            <button type="button" class="btn btn-secondary" :disabled="!puedeImprimir" @click="imprimir('ingreso')">OT de ingreso (con dorso)</button>
            <button type="button" class="btn btn-secondary" :disabled="!puedeImprimir" @click="imprimir('cierre')">Orden de cierre</button>
            <button v-if="firmaActiva && puedeFirma" type="button" class="btn btn-secondary" @click="modalFirma = true">Firma del cliente</button>
            <button v-if="v.lleva_reclamo" type="button" class="btn btn-warning" :disabled="!puedeImprimir" @click="imprimir('garantia')">Anexo de garantía</button>
          </div>
        </form>

        <div class="dot__verificar">
          <label>Verificar copia impresa
            <input v-model="codigoQR" class="form-control" placeholder="Texto del QR, por ejemplo GIT|9660|cierre|1|a1b2c3d4e5f6" @keyup.enter="verificarCopia" />
          </label>
          <button type="button" class="btn btn-secondary" :disabled="!codigoQR.trim()" @click="verificarCopia">Verificar</button>
          <p v-if="resultadoQR" class="dot__res" :class="resultadoQR.valida && resultadoQR.vigente ? 'dot__res--ok' : 'dot__res--mal'">{{ textoResultadoQR }}</p>
        </div>

        <p v-if="v.impresiones.length" class="sub">Impresiones: <span v-for="(i, k) in v.impresiones.slice(0, 5)" :key="k">{{ i.tipo }} copia {{ i.copia_numero }} (rev. {{ i.revision }}, {{ i.usuario }}){{ k < Math.min(v.impresiones.length, 5) - 1 ? ' · ' : '' }}</span></p>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import ModalFirmaCliente from './ModalFirmaCliente.vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useDocumentosOT } from '../../composables/useDocumentosOT'
import { useAuthStore } from '../../stores/useAuthStore'
import { useConfigStore } from '../../stores/useConfigStore'
import { cuerpoGuardado, formularioDesde, filasDesdeTareas } from '../../utils/datosOT'
import { fechaPlazo } from '../../utils/plazosGarantia'

// Fase 2: datos extendidos de la OT, operaciones (SRT · UT · cargo), unidad, anexo de garantía y los documentos imprimibles.
const props = defineProps({ ot: { type: String, required: true } })
defineEmits(['close'])
const { fetchJSON } = useApi()
const toast = useToast()
const { imprimir: imprimirDoc } = useDocumentosOT()
const authStore = useAuthStore()
const configStore = useConfigStore()

const v = ref(null); const cargando = ref(true); const guardando = ref(false); const error = ref('')
const f = ref({}); const u = ref({}); const g = ref({}); const ops = ref([]); const piezas = ref([])
const qSrt = ref(''); const resultadosSrt = ref([])
const permisos = computed(() => authStore.usuario?.permisos || [])
const firmaActiva = ref(false)
const modalFirma = ref(false)
const puedeFirma = computed(() => permisos.value.includes('firma_solicitar'))
const puedeEditar = computed(() => permisos.value.includes('ot_editar') || permisos.value.includes('os_editar'))
const puedeImprimir = computed(() => !!v.value && !guardando.value)
const minutosPorUt = computed(() => Number(configStore.config?.minutos_por_ut) > 0 ? Number(configStore.config.minutos_por_ut) : 6)
const totalUt = computed(() => Math.round(ops.value.filter(o => !o.baja).reduce((s, o) => s + (Number(String(o.ut).replace(',', '.')) || 0), 0) * 100) / 100)

const cargar = async () => {
  try {
    v.value = await fetchJSON(`/cumplimiento/os/${encodeURIComponent(props.ot)}`)
    const x = formularioDesde(v.value)
    f.value = x.datos; u.value = x.unidad; g.value = x.garantia; ops.value = x.operaciones; piezas.value = x.piezas
    error.value = ''
  } catch (e) { error.value = errMsg(e) } finally { cargando.value = false }
}
const pendientesTareas = computed(() => (v.value?.tareas_srt || []).filter(t => !ops.value.some(o => !o.baja && o.actividad_id === t.actividad_id)))
const traerTareas = () => { ops.value.push(...filasDesdeTareas(pendientesTareas.value, !!v.value?.lleva_reclamo)); toast.info('Operaciones traídas. Revisalas y tocá Guardar.') }
const agregarOp = () => { ops.value.push({ requerimiento: '', diagnostico: '', srt: '', descripcion: '', ut: '', cargo: v.value?.lleva_reclamo ? 'G' : 'C' }) }
const quitarOp = (i) => {
  const o = ops.value[i]
  if (!o.id) { ops.value.splice(i, 1); return }
  const motivo = window.prompt('¿Por qué se da de baja esta operación?')
  if (motivo && motivo.trim().length >= 3) { o.baja = 1; o.baja_motivo = motivo.trim() }
}
let temporizador = null
const buscarSrt = () => {
  clearTimeout(temporizador)
  if (qSrt.value.trim().length < 2) { resultadosSrt.value = []; return }
  temporizador = setTimeout(async () => { try { resultadosSrt.value = (await fetchJSON(`/srt/buscar?q=${encodeURIComponent(qSrt.value.trim())}&limite=8`)) || [] } catch (_) { resultadosSrt.value = [] } }, 250)
}
const usarSrt = (s) => {
  const vacia = ops.value.find(o => !o.id && !o.srt && !o.descripcion)
  const fila = vacia || (agregarOp(), ops.value[ops.value.length - 1])
  fila.srt = s.codigo; fila.descripcion = s.descripcion; fila.ut = s.ut
  qSrt.value = ''; resultadosSrt.value = []
}
const guardar = async () => {
  error.value = ''; guardando.value = true
  try {
    v.value = await fetchJSON(`/cumplimiento/os/${encodeURIComponent(props.ot)}`, { method: 'PUT', body: JSON.stringify(cuerpoGuardado({ datos: f.value, unidad: u.value, garantia: g.value, operaciones: ops.value, piezas: piezas.value, lleva_reclamo: v.value.lleva_reclamo })) })
    const x = formularioDesde(v.value)
    f.value = x.datos; u.value = x.unidad; g.value = x.garantia; ops.value = x.operaciones; piezas.value = x.piezas
    toast.success('Datos de la OT guardados')
  } catch (e) { error.value = errMsg(e) } finally { guardando.value = false }
}
const codigoQR = ref('')
const resultadoQR = ref(null)
const textoResultadoQR = computed(() => {
  const r = resultadoQR.value
  if (!r) return ''
  if (!r.valida) return `Copia no válida: ${r.motivo}`
  return `Copia auténtica: ${r.tipo} de la OT ${r.ot}, copia ${r.copia}, revisión ${r.revision}, impresa ${fechaPlazo(String(r.impreso_en || '').slice(0, 10))} por ${r.impreso_por}.` +
    (r.vigente ? ' Es la versión actual.' : ` La OT cambió después: la revisión actual es la ${r.revision_actual}.`)
})
const verificarCopia = async () => {
  try { resultadoQR.value = await fetchJSON(`/cumplimiento/verificar?codigo=${encodeURIComponent(codigoQR.value.trim())}`) }
  catch (e) { resultadoQR.value = { valida: false, motivo: errMsg(e) } }
}
const imprimir = async (tipo) => { await imprimirDoc(props.ot, tipo); await cargar() }
onMounted(async () => { cargar(); try { firmaActiva.value = !!(await fetchJSON('/firmas/config')).activo } catch (_) { /* sin firma */ } })
</script>

<style scoped>
.ficha-ot { max-width: 980px; width: 96vw; max-height: 92vh; overflow-y: auto; }
.ficha-ot h3 { margin: 16px 0 6px; font-size: 1rem; }
.ficha-ot h3 small { font-weight: 400; color: var(--muted); font-size: .78rem; }
.dot__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px 12px; margin-bottom: 8px; }
.ficha-ot label { display: flex; flex-direction: column; gap: 3px; font-size: .82rem; font-weight: 600; }
.dot__check { flex-direction: row !important; align-items: center; gap: 6px !important; font-weight: 500 !important; }
.dot__ancho { margin: 6px 0; }
.dot__tabla { width: 100%; border-collapse: collapse; font-size: .82rem; }
.dot__tabla th { text-align: left; font-size: .72rem; color: var(--muted); padding: 3px 4px; }
.dot__tabla td { padding: 2px 3px; vertical-align: middle; }
.dot__ut { width: 64px; }
.dot__baja { opacity: .55; }
.dot__acciones { display: flex; gap: 10px; align-items: center; margin: 8px 0; flex-wrap: wrap; }
.dot__buscar { max-width: 340px; }
.dot__srt { list-style: none; margin: 0 0 6px; padding: 0; }
.dot__verificar { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; margin-top: 14px; }
.dot__verificar label { flex: 1; min-width: 260px; font-size: .8rem; }
.dot__res { width: 100%; margin: 4px 0 0; font-size: .85rem; }
.dot__res--ok { color: #4ade80; }
.dot__res--mal { color: #f87171; }
.dot__pie { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
.dot__aviso { background: rgba(250, 204, 21, .12); border-radius: 6px; padding: 8px 10px; font-size: .85rem; }
.dot__garantia { background: rgba(34, 197, 94, .12); border-radius: 6px; padding: 8px 10px; font-size: .85rem; margin: 8px 0; }
.dot__garantia--falta { background: rgba(248, 113, 113, .14); }
.dot__garantia ul { margin: 4px 0 0 18px; padding: 0; }
.dot__plazos { background: rgba(148, 163, 184, .12); border-radius: 6px; padding: 8px 12px; font-size: .85rem; margin: 6px 0; }
.dot__plazos p { margin: 2px 0; }
.dot__plazos ul { margin: 4px 0 0 18px; padding: 0; }
.dot__al--critica { color: #f87171; font-weight: 600; }
.dot__al--alta { color: #fb923c; font-weight: 600; }
.dot__error { color: #f87171; }
.sub { font-size: .8rem; color: var(--muted); }
</style>
