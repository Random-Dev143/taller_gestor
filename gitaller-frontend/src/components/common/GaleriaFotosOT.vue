<template>
  <section class="galeria">
    <header class="galeria__cab">
      <h3>Fotos <small v-if="fotos.length">({{ fotos.length }})</small></h3>
      <div v-if="puedeSubir" class="galeria__acciones">
        <button type="button" class="btn btn-success btn-sm" :disabled="subiendo" @click="$refs.camara.click()">📷 Sacar foto</button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="subiendo" @click="$refs.archivos.click()">Elegir de la galería</button>
        <!-- capture abre la cámara en el celular; en la PC se comporta como un selector de archivos -->
        <input ref="camara" type="file" accept="image/*" capture="environment" hidden @change="alElegir" />
        <input ref="archivos" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden @change="alElegir" />
      </div>
    </header>
    <input v-if="puedeSubir" v-model="nota" type="text" class="galeria__nota" maxlength="300" placeholder="Descripción de las fotos (opcional, ej: daño en paragolpes)" />
    <p v-if="subiendo" class="galeria__estado">Subiendo {{ hechas + 1 }} de {{ total }}…</p>
    <p v-if="cargando" class="galeria__vacio">Cargando fotos…</p>
    <p v-else-if="!fotos.length" class="galeria__vacio">Todavía no hay fotos en esta OT.</p>
    <ul v-else class="galeria__grilla">
      <li v-for="f in fotos" :key="f.id">
        <button type="button" class="galeria__foto" :title="f.nota || f.nombre_original" @click="abrir(f)">
          <img v-if="miniaturas[f.id]" :src="miniaturas[f.id]" :alt="f.nota || 'Foto de la OT'" loading="lazy" />
          <span v-else class="galeria__cargando">…</span>
        </button>
        <span v-if="f.nota" class="galeria__pie">{{ f.nota }}</span>
      </li>
    </ul>

    <div v-if="visor" class="visor" role="dialog" aria-label="Foto" @click.self="cerrar">
      <button type="button" class="visor__cerrar" aria-label="Cerrar" @click="cerrar">&times;</button>
      <img :src="visor.url" :alt="visor.f.nota || 'Foto de la OT'" />
      <p class="visor__pie">{{ visor.f.nota }}<span v-if="visor.f.nota"> · </span>{{ cuando(visor.f.subido_en) }} · {{ visor.f.subido_por }}</p>
    </div>
  </section>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { reducirImagen } from '../../utils/imagen'
import { parseUtc } from '../../utils/fechas'

// Galería de fotos del legajo de una OT: se ven las miniaturas, se abren en grande y (con permiso) se suben desde la cámara.
const props = defineProps({ ot: { type: String, required: true }, puedeSubir: { type: Boolean, default: false } })
const { fetchJSON, API_BASE, getToken } = useApi()
const toast = useToast()

const fotos = ref([])
const miniaturas = ref({})
const cargando = ref(true)
const subiendo = ref(false)
const hechas = ref(0)
const total = ref(0)
const nota = ref('')
const visor = ref(null)

const cuando = (v) => { const d = parseUtc(v); return d ? d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' }) : '' }

// La imagen se pide con el token (un <img src> directo no lleva la sesión) y se muestra desde un blob.
const traerBlob = async (id) => {
  const res = await fetch(`${API_BASE}/ot-documentos/item/${id}/archivo`, { headers: { Authorization: `Bearer ${getToken()}` } })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo abrir la foto')
  return URL.createObjectURL(await res.blob())
}

const cargar = async () => {
  cargando.value = true
  try {
    const docs = await fetchJSON(`/ot-documentos/${encodeURIComponent(props.ot)}`)
    fotos.value = docs.filter(d => d.tipo === 'foto' && !d.borrado_en)
    for (const f of fotos.value) {
      if (miniaturas.value[f.id]) continue
      traerBlob(f.id).then(u => { miniaturas.value = { ...miniaturas.value, [f.id]: u } }).catch(() => {})
    }
  } catch (err) { toast.error(errMsg(err)) }
  finally { cargando.value = false }
}

const alElegir = async (ev) => {
  const lista = Array.from(ev.target.files || [])
  ev.target.value = ''
  if (!lista.length) return
  subiendo.value = true; hechas.value = 0; total.value = lista.length
  let fallidas = 0
  for (const archivo of lista) {
    try {
      const blob = await reducirImagen(archivo)
      const fd = new FormData()
      fd.append('tipo', 'foto')
      if (nota.value.trim()) fd.append('nota', nota.value.trim())
      fd.append('archivo', blob, archivo.name || 'foto.jpg')
      // fetchJSON fuerza Content-Type JSON; para multipart el navegador debe poner el suyo.
      const res = await fetch(`${API_BASE}/ot-documentos/${encodeURIComponent(props.ot)}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo subir la foto')
    } catch (err) { fallidas++; toast.error(`${archivo.name || 'Foto'}: ${errMsg(err)}`) }
    hechas.value++
  }
  subiendo.value = false
  if (lista.length - fallidas > 0) { toast.success(lista.length - fallidas === 1 ? 'Foto subida al legajo' : `${lista.length - fallidas} fotos subidas al legajo`); nota.value = '' }
  await cargar()
}

const abrir = async (f) => {
  try { visor.value = { f, url: await traerBlob(f.id), propia: true } } catch (err) { toast.error(errMsg(err)) }
}
const cerrar = () => { if (visor.value?.propia) URL.revokeObjectURL(visor.value.url); visor.value = null }

onMounted(cargar)
watch(() => props.ot, () => { miniaturas.value = {}; cargar() })
onBeforeUnmount(() => {
  Object.values(miniaturas.value).forEach(u => URL.revokeObjectURL(u))
  cerrar()
})
</script>

<style scoped>
.galeria { margin: 14px 0; }
.galeria__cab { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.galeria__cab h3 { margin: 0; }
.galeria__acciones { display: flex; gap: 8px; flex-wrap: wrap; }
.galeria__acciones .btn { min-height: 44px; }
.galeria__nota { width: 100%; margin-top: 8px; }
.galeria__estado { color: var(--primary-text); font-weight: 600; margin: 8px 0 0; }
.galeria__vacio { color: var(--text-soft); font-style: italic; margin: 8px 0 0; }
.galeria__grilla { list-style: none; margin: 10px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; }
.galeria__foto { display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: var(--surface-2, #eee); cursor: pointer; }
.galeria__foto img { width: 100%; height: 100%; object-fit: cover; display: block; }
.galeria__cargando { color: var(--text-soft); }
.galeria__pie { display: block; font-size: 0.74rem; color: var(--text-soft); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.visor { position: fixed; inset: 0; z-index: 2000; background: rgba(0, 0, 0, 0.88); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 16px; }
.visor img { max-width: 100%; max-height: 82vh; object-fit: contain; border-radius: 6px; }
.visor__pie { color: #ddd; font-size: 0.85rem; margin: 10px 0 0; text-align: center; }
.visor__cerrar { position: absolute; top: 10px; right: 14px; font-size: 2rem; line-height: 1; color: #fff; background: none; border: 0; cursor: pointer; min-width: 44px; min-height: 44px; }
</style>
