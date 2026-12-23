<template>
  <div class="uc">
    <!-- ═══ Depósitos ═══ -->
    <section class="card">
      <h2 class="uc__h">Depósitos</h2>
      <p class="sub">Los lugares físicos donde se guardan repuestos (depósito principal, mostrador, otra sucursal…). Si hay uno solo, no aparece en las etiquetas de ubicación.</p>
      <ul class="uc__lista">
        <li v-for="d in est.depositos" :key="d.id" :class="{ 'uc__off': !d.activo }">
          <input :value="d.nombre" class="form-control" @change="guardarDeposito(d, { nombre: $event.target.value })" />
          <span class="sub">{{ d.ubicaciones }} ubicaciones</span>
          <label><input type="checkbox" :checked="!!d.activo" @change="guardarDeposito(d, { activo: $event.target.checked })" /> Activo</label>
        </li>
      </ul>
      <div class="uc__alta"><input v-model="depNuevo" class="form-control" placeholder="Nuevo depósito" @keydown.enter.prevent="agregarDeposito" /><button class="btn btn-outline btn-sm" :disabled="!depNuevo.trim()" @click="agregarDeposito">Agregar depósito</button></div>
    </section>

    <!-- ═══ Niveles ═══ -->
    <section class="card">
      <h2 class="uc__h">Cómo se arma una ubicación</h2>
      <p class="sub">Cada nivel es una parte de la dirección. Ejemplo con Fila (letra), Estante (número) y Posición (número): <strong>A-3-2</strong>. El orden de la lista es el orden en la etiqueta. Se pueden agregar niveles propios (pasillo, módulo, cajón…). Un nivel que ya no se usa se desactiva, no se borra.</p>
      <ul class="uc__lista">
        <li v-for="(n, i) in est.niveles" :key="n.id" :class="{ 'uc__off': !n.activo }">
          <span class="uc__orden"><button class="btn btn-ghost btn-sm" :disabled="i === 0" title="Subir" @click="mover(i, -1)">↑</button><button class="btn btn-ghost btn-sm" :disabled="i === est.niveles.length - 1" title="Bajar" @click="mover(i, 1)">↓</button></span>
          <input :value="n.nombre" class="form-control" @change="guardarNivel(n, { nombre: $event.target.value })" />
          <select :value="n.formato" class="form-control uc__fmt" @change="guardarNivel(n, { formato: $event.target.value })"><option value="letra">Letra (A, B…)</option><option value="numero">Número (1, 2…)</option><option value="texto">Texto libre</option></select>
          <label><input type="checkbox" :checked="!!n.activo" @change="guardarNivel(n, { activo: $event.target.checked })" /> Activo</label>
        </li>
      </ul>
      <div class="uc__alta">
        <input v-model="nivelNuevo.nombre" class="form-control" placeholder="Nuevo nivel (ej. Pasillo)" @keydown.enter.prevent="agregarNivel" />
        <select v-model="nivelNuevo.formato" class="form-control uc__fmt"><option value="letra">Letra</option><option value="numero">Número</option><option value="texto">Texto libre</option></select>
        <button class="btn btn-outline btn-sm" :disabled="!nivelNuevo.nombre.trim()" @click="agregarNivel">Agregar nivel</button>
      </div>
    </section>

    <!-- ═══ Ubicaciones ═══ -->
    <section class="card">
      <h2 class="uc__h">Ubicaciones</h2>
      <div class="uc__gen">
        <strong>Crear muchas de una vez</strong>
        <p class="sub">Escribí rangos: «A-F» para letras, «1-8» para números, o una lista «1,3,5». Se crean todas las combinaciones (las que ya existen se saltean).</p>
        <div class="uc__rangos">
          <label>Depósito
            <select v-model="gen.deposito_id" class="form-control"><option v-for="d in depositosActivos" :key="d.id" :value="d.id">{{ d.nombre }}</option></select>
          </label>
          <label v-for="n in nivelesActivos" :key="n.id">{{ n.nombre }} <input v-model="gen.rangos[n.id]" class="form-control" :placeholder="n.formato === 'letra' ? 'A-F' : n.formato === 'numero' ? '1-8' : 'a, b'" /></label>
          <button class="btn btn-primary btn-sm" :disabled="generando" @click="generar">Crear ubicaciones</button>
        </div>
        <p v-if="vista" class="sub">Vista previa: {{ vista }}</p>
      </div>

      <div class="uc__barra">
        <div class="search uc__buscar"><AppIcon name="search" /><input v-model="filtro" class="form-control" placeholder="Buscar ubicación (ej. A-3)…" @input="alFiltrar" /></div>
        <select v-model="depFiltro" class="form-control uc__dep" @change="cargarUbicaciones"><option value="">Todos los depósitos</option><option v-for="d in est.depositos" :key="d.id" :value="d.id">{{ d.nombre }}</option></select>
        <label class="uc__inact"><input type="checkbox" v-model="inactivas" @change="cargarUbicaciones" /> Ver inactivas</label>
        <button class="btn btn-outline btn-sm" :disabled="!ubicaciones.length" @click="imprimir(ubicaciones)">Etiquetas de las {{ ubicaciones.length }} listadas</button>
      </div>
      <p v-if="!ubicaciones.length" class="empty-state">No hay ubicaciones. Creálas con los rangos de arriba.</p>
      <div v-else class="table-wrapper uc__tabla">
        <table>
          <thead><tr><th>Ubicación</th><th>Depósito</th><th class="num">Piezas</th><th></th></tr></thead>
          <tbody>
            <tr v-for="u in ubicaciones" :key="u.id" :class="{ 'uc__off': !u.activa }">
              <td><strong>{{ u.etiqueta }}</strong></td><td class="sub">{{ u.deposito }}</td><td class="num">{{ u.piezas }}</td>
              <td class="uc__acc">
                <button class="btn btn-ghost btn-sm" @click="imprimir([u])">Etiqueta</button>
                <button v-if="u.activa" class="btn btn-ghost btn-sm" :disabled="u.piezas > 0" :title="u.piezas ? 'Tiene piezas: movelas antes' : 'Desactivar'" @click="desactivar(u, false)">Desactivar</button>
                <button v-else class="btn btn-ghost btn-sm" @click="desactivar(u, true)">Reactivar</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- ═══ Formato de etiquetas ═══ -->
    <section class="card">
      <h2 class="uc__h">Formato de etiquetas</h2>
      <p class="sub">Vale para todas las PCs. El código de barras es Code 128: lo lee cualquier lector. En la etiqueta de cada pieza va el NP, así las piezas ya cargadas se escanean sin cambiar nada.</p>
      <div class="uc__fmtgrid">
        <div>
          <div class="uc__rangos">
            <label>Ancho (mm) <input v-model.number="cfg.ancho_mm" type="number" min="20" max="210" class="form-control" /></label>
            <label>Alto (mm) <input v-model.number="cfg.alto_mm" type="number" min="10" max="297" class="form-control" /></label>
            <label>Resolución de la impresora
              <select v-model.number="cfg.dpi" class="form-control"><option :value="203">203 dpi (la más común)</option><option :value="300">300 dpi</option><option :value="600">600 dpi</option></select>
            </label>
            <label>Salida
              <select v-model="cfg.salida" class="form-control"><option value="pdf">PDF (cualquier impresora con driver)</option><option value="zpl">ZPL (Zebra y compatibles)</option></select>
            </label>
            <label>Copias por defecto <input v-model.number="cfg.copias" type="number" min="1" max="99" class="form-control" /></label>
          </div>
          <div class="uc__campos">
            <label><input type="checkbox" v-model="cfg.campos.np" /> NP</label>
            <label><input type="checkbox" v-model="cfg.campos.descripcion" /> Descripción</label>
            <label><input type="checkbox" v-model="cfg.campos.ubicacion" /> Ubicación</label>
            <label><input type="checkbox" v-model="cfg.campos.marca" /> Marca</label>
            <label><input type="checkbox" v-model="cfg.campos.precio" /> Precio de venta</label>
          </div>
          <button class="btn btn-success" :disabled="guardandoCfg" @click="guardarFormato">Guardar formato</button>
          <p class="sub">Con una térmica: elegí «PDF» si instalaste su driver de Windows (se imprime desde el visor de PDF con el papel del tamaño de la etiqueta), o «ZPL» para guardar el archivo y mandarlo directo a la impresora.</p>
        </div>
        <div class="uc__prev" v-html="svgPrueba"></div>
      </div>
      <button class="btn btn-ghost btn-sm" @click="imprimirPrueba">Imprimir una etiqueta de prueba</button>
    </section>

    <EtiquetasModal v-if="etiq" :items="etiq" titulo="Etiquetas de ubicación" @close="etiq = null" />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useEtiquetas } from '../../composables/useEtiquetas'
import { itemDeUbicacion, svgEtiqueta, unirConfig, itemDePieza } from '../../utils/etiquetas'
import EtiquetasModal from './EtiquetasModal.vue'

const { fetchJSON } = useApi()
const toast = useToast()
const { config, cargarConfig, guardarConfig } = useEtiquetas()

const est = ref({ depositos: [], niveles: [] })
const depNuevo = ref(''); const nivelNuevo = reactive({ nombre: '', formato: 'texto' })
const gen = reactive({ deposito_id: null, rangos: {} }); const generando = ref(false)
const ubicaciones = ref([]); const filtro = ref(''); const depFiltro = ref(''); const inactivas = ref(false)
const cfg = ref(unirConfig(config.value)); const guardandoCfg = ref(false); const etiq = ref(null)
let timer = null

const depositosActivos = computed(() => est.value.depositos.filter((d) => d.activo))
const nivelesActivos = computed(() => est.value.niveles.filter((n) => n.activo))

// Vista previa de lo que se va a generar (cantidad), sin tocar el servidor.
const vista = computed(() => {
  let total = 1; let alguno = false
  for (const n of nivelesActivos.value) {
    const t = String(gen.rangos[n.id] ?? '').trim()
    if (!t) continue
    alguno = true
    let c = 0
    for (const p of t.split(',').map((x) => x.trim()).filter(Boolean)) {
      const m = /^(\w{1,4})\s*[-–]\s*(\w{1,4})$/.exec(p)
      if (m && /^\d+$/.test(m[1]) && /^\d+$/.test(m[2])) c += Math.max(0, Number(m[2]) - Number(m[1]) + 1)
      else if (m && /^[A-Za-z]$/.test(m[1]) && /^[A-Za-z]$/.test(m[2])) c += Math.max(0, m[2].toUpperCase().charCodeAt(0) - m[1].toUpperCase().charCodeAt(0) + 1)
      else c += 1
    }
    total *= Math.max(c, 1)
  }
  return alguno ? `${total} ubicaciones` : ''
})

const svgPrueba = computed(() => svgEtiqueta(itemDePieza({ np: '5801-123.456', descripcion: 'Filtro de aceite motor', marca: 'Marca', ubicacion_fisica: 'A-3-2', precio_venta_actual: 12500 }), cfg.value))

const cargarEstructura = async () => { est.value = await fetchJSON('/repuestos/estructura'); if (!gen.deposito_id) gen.deposito_id = depositosActivos.value[0]?.id ?? null }
const cargarUbicaciones = async () => {
  try { ubicaciones.value = await fetchJSON(`/repuestos/ubicaciones?limite=2000&q=${encodeURIComponent(filtro.value.trim())}${depFiltro.value ? '&deposito_id=' + depFiltro.value : ''}${inactivas.value ? '&incluir_inactivas=1' : ''}`) } catch (e) { toast.error(errMsg(e)) }
}
const alFiltrar = () => { clearTimeout(timer); timer = setTimeout(cargarUbicaciones, 250) }
const llamar = async (fn, ok) => { try { await fn(); if (ok) toast.success(ok) } catch (e) { toast.error(errMsg(e)); await cargarEstructura() } }

const agregarDeposito = () => llamar(async () => { est.value = await fetchJSON('/repuestos/depositos', { method: 'POST', body: JSON.stringify({ nombre: depNuevo.value }) }); depNuevo.value = '' }, 'Depósito agregado.')
const guardarDeposito = (d, cambios) => llamar(async () => { est.value = await fetchJSON(`/repuestos/depositos/${d.id}`, { method: 'PUT', body: JSON.stringify(cambios) }); await cargarUbicaciones() })
const agregarNivel = () => llamar(async () => { est.value = await fetchJSON('/repuestos/niveles', { method: 'POST', body: JSON.stringify({ nombre: nivelNuevo.nombre, formato: nivelNuevo.formato }) }); nivelNuevo.nombre = '' }, 'Nivel agregado.')
const guardarNivel = (n, cambios) => llamar(async () => { est.value = await fetchJSON(`/repuestos/niveles/${n.id}`, { method: 'PUT', body: JSON.stringify(cambios) }); await cargarUbicaciones() })
const mover = (i, d) => {
  const ids = est.value.niveles.map((n) => n.id); const j = i + d
  if (j < 0 || j >= ids.length) return
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  return llamar(async () => { est.value = await fetchJSON('/repuestos/niveles/orden', { method: 'PUT', body: JSON.stringify({ ids }) }); await cargarUbicaciones() })
}
const generar = async () => {
  generando.value = true
  try {
    const r = await fetchJSON('/repuestos/ubicaciones/generar', { method: 'POST', body: JSON.stringify({ deposito_id: gen.deposito_id, rangos: gen.rangos }) })
    toast.success(`${r.creadas} ubicaciones creadas${r.existentes ? ` (${r.existentes} ya existían)` : ''}.`)
    await Promise.all([cargarEstructura(), cargarUbicaciones()])
  } catch (e) { toast.error(errMsg(e)) } finally { generando.value = false }
}
const desactivar = (u, activa) => llamar(async () => { await fetchJSON(`/repuestos/ubicaciones/${u.id}`, { method: 'PUT', body: JSON.stringify({ activa }) }); await Promise.all([cargarEstructura(), cargarUbicaciones()]) })
const imprimir = (lista) => { etiq.value = lista.map((u) => itemDeUbicacion({ ...u, deposito: depositosActivos.value.length > 1 ? u.deposito : '' })) }
const imprimirPrueba = () => { etiq.value = [itemDePieza({ np: '5801-123.456', descripcion: 'Filtro de aceite motor', marca: 'Marca', ubicacion_fisica: 'A-3-2', precio_venta_actual: 12500 })] }
const guardarFormato = async () => {
  guardandoCfg.value = true
  try { cfg.value = unirConfig(await guardarConfig(cfg.value)); toast.success('Formato de etiquetas guardado.') } catch (e) { toast.error(errMsg(e)) } finally { guardandoCfg.value = false }
}

onMounted(async () => {
  try { await Promise.all([cargarEstructura(), cargarUbicaciones()]); cfg.value = unirConfig(JSON.parse(JSON.stringify(await cargarConfig(true)))) } catch (e) { toast.error(errMsg(e)) }
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.uc { display: grid; gap: 16px; }
.uc__h { margin: 0 0 4px; font-size: 1.05rem; }
.sub { font-size: .82rem; color: var(--muted); margin: 2px 0 8px; }
.uc__lista { list-style: none; padding: 0; margin: 8px 0; display: grid; gap: 6px; }
.uc__lista li { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.uc__lista .form-control { flex: 1 1 200px; max-width: 280px; }
.uc__fmt { flex: 0 0 170px !important; }
.uc__orden { display: inline-flex; }
.uc__off { opacity: .55; }
.uc__alta { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.uc__alta .form-control { flex: 1 1 220px; max-width: 320px; }
.uc__gen { padding: 12px; border: 1px dashed var(--border, #ccc); border-radius: 10px; margin-bottom: 12px; }
.uc__rangos { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; }
.uc__rangos label { display: grid; gap: 2px; font-size: .8rem; flex: 1 1 120px; }
.uc__barra { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; }
.uc__buscar { flex: 1 1 220px; }
.uc__dep { flex: 0 0 200px; }
.uc__inact { font-size: .85rem; }
.uc__tabla { max-height: 40vh; overflow: auto; }
.uc__acc { text-align: right; white-space: nowrap; }
.uc__fmtgrid { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 16px; align-items: start; margin-bottom: 8px; }
@media (max-width: 800px) { .uc__fmtgrid { grid-template-columns: 1fr; } }
.uc__campos { display: flex; gap: 14px; flex-wrap: wrap; margin: 10px 0; font-size: .9rem; }
.uc__prev { border: 1px solid var(--border, #ccc); border-radius: 8px; padding: 10px; background: #fff; max-width: 360px; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
</style>
