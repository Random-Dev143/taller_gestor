<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-content modal-large et">
      <button class="close-btn" @click="$emit('close')">&times;</button>
      <h2>{{ titulo }}</h2>
      <div class="et__cuerpo">
        <div class="et__lista">
          <div class="table-wrapper">
            <table>
              <thead><tr><th>Etiqueta</th><th class="num">Copias</th><th></th></tr></thead>
              <tbody>
                <tr v-for="(it, i) in lista" :key="i" :class="{ 'et__sel': i === sel }" @click="sel = i">
                  <td><strong>{{ it.tipo === 'ubicacion' ? it.etiqueta : it.np }}</strong><div class="sub">{{ it.tipo === 'ubicacion' ? 'Ubicación' : it.descripcion }}</div></td>
                  <td class="num"><input v-model.number="it.copias" type="number" min="1" max="999" class="form-control et__copias" @click.stop /></td>
                  <td><button class="btn btn-ghost btn-sm" title="Quitar" @click.stop="quitar(i)">✕</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="sub">{{ total }} etiqueta{{ total === 1 ? '' : 's' }} en total.</p>
        </div>
        <div class="et__prev">
          <div class="et__hoja" v-html="svg"></div>
          <p v-if="aviso" class="et__aviso">{{ aviso }}</p>
          <div class="et__fmt">
            <label>Ancho (mm) <input v-model.number="cfg.ancho_mm" type="number" min="20" max="210" class="form-control" /></label>
            <label>Alto (mm) <input v-model.number="cfg.alto_mm" type="number" min="10" max="297" class="form-control" /></label>
            <label>Resolución <select v-model.number="cfg.dpi" class="form-control"><option :value="203">203 dpi</option><option :value="300">300 dpi</option><option :value="600">600 dpi</option></select></label>
          </div>
          <div class="et__campos">
            <label><input type="checkbox" v-model="cfg.campos.descripcion" /> Descripción</label>
            <label><input type="checkbox" v-model="cfg.campos.ubicacion" /> Ubicación</label>
            <label><input type="checkbox" v-model="cfg.campos.marca" /> Marca</label>
            <label><input type="checkbox" v-model="cfg.campos.precio" /> Precio</label>
          </div>
          <p class="sub">Los cambios de acá valen para esta impresión. Para dejarlos fijos: Ubicaciones y etiquetas → Formato.</p>
        </div>
      </div>
      <div class="et__acc">
        <button class="btn btn-primary" :disabled="!total" @click="imprimirYa(cfg.salida === 'zpl' ? 'zpl' : 'pdf')">{{ cfg.salida === 'zpl' ? 'Guardar archivo ZPL' : 'Imprimir' }}</button>
        <button v-if="cfg.salida !== 'zpl'" class="btn btn-outline" :disabled="!total" @click="imprimirYa('pdf-descargar')">Guardar PDF</button>
        <button v-if="cfg.salida !== 'zpl'" class="btn btn-ghost" :disabled="!total" @click="imprimirYa('zpl')">Archivo ZPL</button>
        <button v-else class="btn btn-ghost" :disabled="!total" @click="imprimirYa('pdf')">Ver en PDF</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useEtiquetas } from '../../composables/useEtiquetas'
import { svgEtiqueta, disenarEtiqueta, unirConfig } from '../../utils/etiquetas'

// Vista previa e impresión de etiquetas. `items` = [{ tipo: 'pieza' | 'ubicacion', ..., copias }] (ver utils/etiquetas.js).
const props = defineProps({ items: { type: Array, required: true }, titulo: { type: String, default: 'Imprimir etiquetas' } })
defineEmits(['close'])
const { config, cargarConfig, imprimir } = useEtiquetas()

const lista = ref(props.items.map((i) => ({ ...i, copias: i.copias || 1 })))
const sel = ref(0)
const cfg = ref(unirConfig(config.value))
onMounted(async () => { cfg.value = unirConfig(JSON.parse(JSON.stringify(await cargarConfig()))) })

const total = computed(() => lista.value.reduce((s, i) => s + Math.max(1, Math.round(Number(i.copias) || 1)), 0))
const actual = computed(() => lista.value[Math.min(sel.value, lista.value.length - 1)])
const svg = computed(() => (actual.value ? svgEtiqueta(actual.value, cfg.value) : ''))
const aviso = computed(() => {
  if (!actual.value) return ''
  const d = disenarEtiqueta(actual.value, cfg.value)
  if (!d.codigo) return 'El código de esta pieza no se puede convertir en código de barras (tiene caracteres especiales).'
  if (d.desborda) return 'La etiqueta es muy chica para tanta información: sacá algún campo o agrandala.'
  if (!d.densidad_ok) return 'El código es largo para este tamaño: las barras quedan muy finas y puede costar leerlas. Probá una etiqueta más ancha.'
  return ''
})
watch(lista, () => { if (sel.value >= lista.value.length) sel.value = Math.max(0, lista.value.length - 1) }, { deep: true })
const quitar = (i) => lista.value.splice(i, 1)
const imprimirYa = (salida) => imprimir(lista.value, cfg.value, salida)
</script>

<style scoped>
.et__cuerpo { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 16px; }
@media (max-width: 800px) { .et__cuerpo { grid-template-columns: 1fr; } }
.et__lista { max-height: 52vh; overflow: auto; }
.et__sel { background: var(--chip-bg); }
.et__copias { width: 72px; text-align: right; }
.et__hoja { border: 1px solid var(--border, #ccc); border-radius: 8px; padding: 10px; background: #fff; max-width: 360px; }
.et__aviso { color: var(--status-warn-text, #a15c00); font-size: .85rem; margin: 8px 0; }
.et__fmt { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
.et__fmt label { display: grid; gap: 2px; font-size: .8rem; flex: 1 1 90px; }
.et__campos { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 8px; font-size: .88rem; }
.et__acc { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 0; }
.num { text-align: right; }
</style>
