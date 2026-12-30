<template>
  <div class="shell" :class="{ 'shell--menu': menuAbierto }">
    <!-- ═══ Barra lateral ═══ -->
    <aside class="side" aria-label="Navegación principal">
      <div class="side__brand">
        <img v-if="configStore.config.logo_path" :src="configStore.getLogoUrl()" class="side__logo" alt="" />
        <span v-else class="side__mark" aria-hidden="true">G</span>
        <span class="side__name">{{ configStore.config.nombre_taller }}</span>
      </div>

      <router-link v-if="puede(['ot_crear'])" to="/nueva-ot" class="side__cta" @click="cerrarMenu">
        <AppIcon name="plus" /> Nueva OT
      </router-link>

      <nav class="side__nav">
        <template v-for="grupo in gruposVisibles" :key="grupo.id">
          <!-- Categoría plegable: arranca cerrada y recuerda cómo la dejó cada usuario -->
          <button v-if="grupo.titulo" type="button" class="side__group" :class="{ 'side__group--on': !abierto(grupo.id) && grupoActivo(grupo) }"
            :aria-expanded="abierto(grupo.id)" :aria-controls="`menu-${grupo.id}`" @click="alternar(grupo.id)">
            <AppIcon name="chevron-right" class="side__chev" :class="{ 'side__chev--open': abierto(grupo.id) }" />
            <span class="side__group-text">{{ grupo.titulo }}</span>
            <!-- Plegada: los avisos de adentro no se pierden, se suman en el título -->
            <span v-if="!abierto(grupo.id) && avisosDe(grupo)" class="side__badge" :title="`${avisosDe(grupo)} aviso(s) pendiente(s) en ${grupo.titulo}`">{{ avisosDe(grupo) }}</span>
            <span v-else-if="!abierto(grupo.id) && grupoActivo(grupo)" class="side__dot" title="Estás en esta sección" aria-hidden="true"></span>
          </button>
          <div v-show="!grupo.titulo || abierto(grupo.id)" :id="`menu-${grupo.id}`" class="side__items">
            <template v-for="it in grupo.items" :key="it.to || it.texto">
              <!-- Módulo que todavía no está: se muestra apagado, sin enlace y fuera del orden de tabulación -->
              <span v-if="it.proximamente" class="side__item side__item--off" aria-disabled="true" title="Próximamente">
                <AppIcon :name="it.icon" />
                <span class="side__text">{{ it.texto }}</span>
                <AppIcon name="clock" class="side__soon" />
              </span>
              <router-link v-else :to="it.to" class="side__item" :class="{ 'side__item--on': esActivo(it) }" @click="cerrarMenu">
                <AppIcon :name="it.icon" />
                <span class="side__text">{{ it.texto }}</span>
                <span v-if="avisoDe(it)" class="side__badge" :title="`${avisoDe(it)} ${TITULOS_AVISO[it.badge]}`">{{ avisoDe(it) }}</span>
              </router-link>
            </template>
          </div>
        </template>
      </nav>

      <div class="side__foot">
        <router-link v-if="puede(['tarea_ver_propias'])" to="/mecanico" class="side__mini" @click="cerrarMenu"><AppIcon name="wrench" /> Vista del mecánico</router-link>
        <router-link to="/sala" class="side__mini" target="_blank"><AppIcon name="tv" /> Sala de espera</router-link>
        <div class="side__user">
          <span class="side__avatar" aria-hidden="true">{{ iniciales }}</span>
          <span class="side__who">
            <strong>{{ authStore.usuario?.nombre_completo || authStore.usuario?.email }}</strong>
            <small>{{ authStore.usuario?.rol || '' }}</small>
          </span>
          <button type="button" class="side__icon-btn" @click="cerrarSesion" title="Cerrar sesión" aria-label="Cerrar sesión"><AppIcon name="logout" /></button>
        </div>
      </div>
    </aside>
    <div v-if="menuAbierto" class="shell__scrim" @click="cerrarMenu"></div>

    <!-- ═══ Contenido ═══ -->
    <div class="main">
      <header class="top">
        <button type="button" class="top__burger" @click="menuAbierto = true" aria-label="Abrir menú"><AppIcon name="menu" /></button>
        <h1 class="top__title">{{ $route.meta.title || '' }}</h1>

        <form class="top__search search" role="search" @submit.prevent="buscar">
          <AppIcon name="search" />
          <input ref="inputBusqueda" v-model="termino" type="text" class="form-control" placeholder="Buscar OT, patente o cliente  ( / )" aria-label="Buscar órdenes de trabajo" />
        </form>

        <button type="button" class="top__btn" @click="toggleTheme" :title="isDark ? 'Modo claro' : 'Modo oscuro'" :aria-label="isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'">
          <AppIcon :name="isDark ? 'sun' : 'moon'" />
        </button>
      </header>

      <div v-if="authStore.usuario && authStore.usuario.clave_por_defecto" class="aviso-clave" role="alert">
        <strong>El administrador todavía tiene la contraseña de fábrica.</strong> Cualquiera que conozca el sistema puede entrar con ella.
        <router-link to="/admin/configuracion">Cambiarla ahora</router-link>
      </div>
      <main class="content">
        <router-view :key="$route.path" />
      </main>
    </div>
  </div>
</template>

<script setup>
import { alCambiar } from '../../composables/useCambios'
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../../stores/useAuthStore'
import { useConfigStore } from '../../stores/useConfigStore'
import { useResumen } from '../../composables/useResumen'
import { useModulos } from '../../composables/useModulos'
import { claveDeUsuario, leerAbiertos, guardarAbiertos } from '../../utils/menuPlegable'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const configStore = useConfigStore()
const { confirmadosSinOt, turnosPorConfirmar, repuestosPendientes, posventaHoy, facturasUrgentes, refrescarResumen } = useResumen()
const { repuestosActivo, conConfirmacion, contabilidadActiva } = useModulos()

// Orden pensado como recorrido del trabajo: recibir al cliente → trabajar la unidad → pedir repuestos → llamar después → medir → administrar.
// Cada ítem se muestra solo si el usuario tiene alguno de los permisos indicados (el servidor igual los valida).
// `consulta` = parámetros de la dirección que identifican la pantalla (para marcarla como activa); `def` = valor cuando falta en la dirección.
const PERM_CRM = ['crm_ver', 'crm_gestionar']
// La app se muestra como si estuviera completa: los módulos que faltan aparecen apagados (con un reloj y el aviso "Próximamente"). Para ocultarlos, poner false.
const MOSTRAR_PROXIMAMENTE = true
const pronto = (icon, texto, modulo) => ({ proximamente: true, icon, texto, ...(modulo ? { modulo } : {}) })
const GRUPOS = [
  { id: 'inicio', titulo: '', items: [
    { to: '/', icon: 'home', texto: 'Inicio', exacto: true, permisos: ['ot_ver_lista', 'turno_ver', 'tarea_gestionar_todas', 'usuario_gestionar'] }
  ] },
  { id: 'recepcion', titulo: 'Recepción', items: [
    { to: '/turnos', icon: 'calendar', texto: 'Turnos', permisos: ['turno_ver', 'turno_gestionar'], badge: 'turnos' },
    { to: '/presupuestos', icon: 'file', texto: 'Presupuestos', permisos: ['turno_ver', 'turno_gestionar'] },
    { to: '/clientes', icon: 'user', texto: 'Clientes y unidades', permisos: ['ot_ver_lista'] }
  ] },
  { id: 'taller', titulo: 'Taller', items: [
    { to: '/ordenes', icon: 'wrench', texto: 'En taller', permisos: ['ot_ver_lista'] },
    { to: '/tablero-procesos', path: '/tablero-procesos', consulta: { vista: 'tablero' }, def: { vista: 'tablero' }, icon: 'target', texto: 'Tablero de procesos', permisos: ['tablero_ver', 'tablero_gestionar', 'factura_cargar'] },
    { to: '/equipo', icon: 'users', texto: 'Equipo ahora', permisos: ['tarea_gestionar_todas'] },
    { to: '/taller', icon: 'users', texto: 'Vista general', permisos: ['turno_ver', 'turno_gestionar'] },
    { to: '/finalizadas', icon: 'check', texto: 'Finalizadas', permisos: ['ot_ver_lista'] },
    { to: '/srt', icon: 'clock', texto: 'Tiempos SRT', permisos: ['srt_ver', 'srt_cargar', 'srt_gestionar'] }
  ] },
  { id: 'repuestos', titulo: 'Repuestos', items: [
    { to: '/repuestos', icon: 'box', texto: 'Repuestos', permisos: ['repuesto_ver', 'repuesto_gestionar', 'repuesto_confirmar', 'repuesto_cargar'], badge: 'repuestos', modulo: 'repuestos' },
    { to: '/tablero-procesos?vista=repuestos', path: '/tablero-procesos', consulta: { vista: 'repuestos' }, def: { vista: 'tablero' }, icon: 'box', texto: 'Check de repuestos', permisos: ['tablero_ver', 'tablero_gestionar', 'repuesto_confirmar'] },
    pronto('folder', 'Catálogo de repuestos', 'repuestos'),
    pronto('box', 'Stock', 'repuestos'),
    pronto('truck', 'Compras y pedidos', 'repuestos')
  ] },
  { id: 'crm', titulo: 'CRM', items: [
    { to: '/posventa?tab=llamadas', path: '/posventa', consulta: { tab: 'llamadas', tipo: '' }, def: { tab: 'llamadas', tipo: '' }, icon: 'phone', texto: 'Llamadas de posventa', permisos: PERM_CRM, badge: 'posventa' },
    { to: '/posventa?tab=llamadas&tipo=servicio', path: '/posventa', consulta: { tab: 'llamadas', tipo: 'servicio' }, def: { tab: 'llamadas', tipo: '' }, icon: 'wrench', texto: 'Próximo servicio', permisos: PERM_CRM },
    { to: '/posventa?tab=llamadas&tipo=pdi', path: '/posventa', consulta: { tab: 'llamadas', tipo: 'pdi' }, def: { tab: 'llamadas', tipo: '' }, icon: 'check', texto: 'PDI / primer servicio', permisos: PERM_CRM },
    { to: '/posventa?tab=llamadas&tipo=presupuesto', path: '/posventa', consulta: { tab: 'llamadas', tipo: 'presupuesto' }, def: { tab: 'llamadas', tipo: '' }, icon: 'file', texto: 'Presupuestos pendientes', permisos: PERM_CRM },
    { to: '/posventa?tab=llamadas&tipo=encuesta', path: '/posventa', consulta: { tab: 'llamadas', tipo: 'encuesta' }, def: { tab: 'llamadas', tipo: '' }, icon: 'clipboard', texto: 'Encuestas por llamar', permisos: PERM_CRM },
    { to: '/posventa?tab=inactivos', path: '/posventa', consulta: { tab: 'inactivos' }, def: { tab: 'llamadas' }, icon: 'user', texto: 'Clientes inactivos', permisos: PERM_CRM },
    { to: '/posventa?tab=nps', path: '/posventa', consulta: { tab: 'nps' }, def: { tab: 'llamadas' }, icon: 'trend', texto: 'Encuestas y NPS', permisos: PERM_CRM },
    { to: '/posventa?tab=reclamos', path: '/posventa', consulta: { tab: 'reclamos' }, def: { tab: 'llamadas' }, icon: 'alert', texto: 'Reclamos', permisos: PERM_CRM },
    { to: '/posventa?tab=retrabajos', path: '/posventa', consulta: { tab: 'retrabajos' }, def: { tab: 'llamadas' }, icon: 'wrench', texto: 'Retrabajos', permisos: PERM_CRM },
    { to: '/posventa?tab=produccion', path: '/posventa', consulta: { tab: 'produccion' }, def: { tab: 'llamadas' }, icon: 'bar-chart', texto: 'Mi producción', permisos: PERM_CRM }
  ] },
  { id: 'informes', titulo: 'Informes y tableros', items: [
    { to: '/tableros', icon: 'trend', texto: 'Tableros', permisos: ['informe_financiero', 'repuesto_ver', 'repuesto_gestionar'] },
    { to: '/rendimiento', icon: 'target', texto: 'Rendimiento', permisos: ['tarea_gestionar_todas'] },
    { to: '/tablero-procesos?vista=indicadores', path: '/tablero-procesos', consulta: { vista: 'indicadores' }, def: { vista: 'tablero' }, icon: 'trend', texto: 'Indicadores de procesos', permisos: ['tablero_ver', 'tablero_gestionar'] },
    { to: '/informes?tab=mensual', path: '/informes', consulta: { tab: 'mensual' }, def: { tab: 'mensual' }, icon: 'bar-chart', texto: 'Informe del taller', permisos: ['informe_financiero', 'informe_operativo', 'informe_taller'] },
    { to: '/informes?tab=facturacion', path: '/informes', consulta: { tab: 'facturacion' }, def: { tab: 'mensual' }, icon: 'trend', texto: 'Facturado y trabajo del mes', permisos: ['informe_financiero'] },
    { to: '/informes?tab=turnos', path: '/informes', consulta: { tab: 'turnos' }, def: { tab: 'mensual' }, icon: 'calendar', texto: 'Turnos y presupuestos', permisos: ['informe_financiero', 'informe_operativo'] },
    { to: '/informes?tab=motivos', path: '/informes', consulta: { tab: 'motivos' }, def: { tab: 'mensual' }, icon: 'clipboard', texto: 'Motivos y tareas', permisos: ['informe_operativo'] },
    { to: '/informes?tab=csi', path: '/informes', consulta: { tab: 'csi' }, def: { tab: 'mensual' }, icon: 'user', texto: 'CSI (satisfacción)', permisos: ['informe_nps'] }
  ] },
  { id: 'administracion', titulo: 'Administración', items: [
    { to: '/tablero-procesos?vista=facturas', path: '/tablero-procesos', consulta: { vista: 'facturas' }, def: { vista: 'tablero' }, icon: 'check', texto: 'Facturación', permisos: ['tablero_ver', 'factura_cargar'], badge: 'facturas' },
    { to: '/finanzas', modulo: 'contabilidad', icon: 'user', texto: 'Cuentas corrientes y comprobantes', permisos: ['finanzas_ver', 'finanzas_gestionar', 'finanzas_cobrar', 'finanzas_bloquear', 'finanzas_configurar'] },
    { to: '/compras', modulo: 'contabilidad', icon: 'truck', texto: 'Compras y proveedores', permisos: ['compras_gestionar', 'compras_pagar'] },
    { to: '/tesoreria', modulo: 'contabilidad', icon: 'save', texto: 'Tesorería (caja y bancos)', permisos: ['tesoreria_ver', 'tesoreria_gestionar'] },
    { to: '/contabilidad', modulo: 'contabilidad', icon: 'clipboard', texto: 'Contabilidad y libros', permisos: ['contabilidad_ver', 'contabilidad_gestionar'] }
  ] },
  { id: 'sistema', titulo: 'Sistema', items: [
    { to: '/equipo', icon: 'users', texto: 'Legajos del personal', permisos: ['ot_ver_lista'] },
    { to: '/auditoria', icon: 'shield', texto: 'Auditoría', permisos: ['auditoria_ver', 'auditoria_verificar', 'os_sellar', 'os_habilitar_a', 'os_habilitar_b'] },
    { to: '/admin/usuarios', icon: 'lock', texto: 'Usuarios y accesos', permisos: ['usuario_gestionar'] },
    { to: '/admin/perfiles', icon: 'shield', texto: 'Perfiles y permisos', permisos: ['usuario_gestionar'] },
    { to: '/admin/configuracion', icon: 'sliders', texto: 'Configuración', permisos: ['usuario_gestionar'] }
  ] }
]

const permisosUsuario = computed(() => authStore.usuario?.permisos || [])
const puede = (lista) => lista.some(p => permisosUsuario.value.includes(p))
// Una categoría aparece solo si el usuario tiene acceso a algo real en ella; los módulos apagados ("Pronto") la acompañan, no la abren.
const gruposVisibles = computed(() =>
  GRUPOS.map(g => {
    const reales = g.items.filter(i => !i.proximamente && puede(i.permisos) && (i.modulo !== 'repuestos' || repuestosActivo.value) && (i.modulo !== 'contabilidad' || contabilidadActiva.value))
    if (!reales.length) return { ...g, items: [] }
    const pronto = MOSTRAR_PROXIMAMENTE ? g.items.filter(i => i.proximamente && (i.modulo !== 'repuestos' || repuestosActivo.value)) : []
    return { ...g, items: g.items.filter(i => reales.includes(i) || pronto.includes(i)) }
  }).filter(g => g.items.length > 0))

// Una pantalla con parámetros (pestaña, tipo de llamada, vista) está activa si coinciden todos; los que faltan valen su valor por defecto.
const esActivo = (it) => it.path
  ? route.path === it.path && Object.entries(it.consulta).every(([k, v]) => String(route.query[k] ?? it.def?.[k] ?? '') === v)
  : it.exacto ? route.path === it.to : route.path === it.to || route.path.startsWith(it.to + '/')

// ─── Avisos (números rojos) ───
const TITULOS_AVISO = { repuestos: 'pedido(s) de repuestos esperando entrega', posventa: 'llamada(s) de posventa para hoy o atrasadas', turnos: 'turno(s) por confirmar (llamar al cliente) o confirmados esperando OT', facturas: 'OT para facturar ya (sin cuenta corriente: no se entregan sin factura)' }
const avisoDe = (it) => {
  if (it.badge === 'repuestos') return conConfirmacion.value && puede(['repuesto_confirmar']) ? (repuestosPendientes.value || 0) : 0
  if (it.badge === 'posventa') return posventaHoy.value || 0
  if (it.badge === 'facturas') return facturasUrgentes.value || 0
  if (it.badge === 'turnos') return (confirmadosSinOt.value || 0) + (turnosPorConfirmar.value || 0)
  return 0
}
const avisosDe = (g) => g.items.reduce((n, it) => n + avisoDe(it), 0)

// ─── Categorías plegables: todas cerradas al principio; la posición queda guardada por usuario ───
const abiertos = ref({})
const claveMenu = computed(() => claveDeUsuario(authStore.usuario))
const idsGrupos = GRUPOS.filter(g => g.titulo).map(g => g.id)
const abierto = (id) => !!abiertos.value[id]
const alternar = (id) => {
  abiertos.value = { ...abiertos.value, [id]: !abiertos.value[id] }
  guardarAbiertos(window.localStorage, claveMenu.value, abiertos.value)
}
const grupoActivo = (g) => g.items.some(it => !it.proximamente && esActivo(it))
watch(claveMenu, (k) => { abiertos.value = leerAbiertos(window.localStorage, k, idsGrupos) }, { immediate: true })

const iniciales = computed(() => {
  const n = authStore.usuario?.nombre_completo || authStore.usuario?.email || '?'
  return n.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('')
})

// ─── Menú en pantallas chicas ───
const menuAbierto = ref(false)
const cerrarMenu = () => { menuAbierto.value = false }

// ─── Tema ───
const isDark = ref(false)
const toggleTheme = () => {
  isDark.value = !isDark.value
  document.documentElement.classList.toggle('dark-theme', isDark.value)
  localStorage.setItem('theme', isDark.value ? 'dark' : 'light')
}

// ─── Búsqueda global: lleva a la lista de OT con el texto ya cargado ───
const termino = ref('')
const inputBusqueda = ref(null)
const buscar = () => {
  const q = termino.value.trim()
  if (!q) return
  router.push({ path: '/ordenes', query: { q } })
  inputBusqueda.value?.blur()
}
const atajo = (e) => {
  const escribiendo = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
  if (e.key === '/' && !escribiendo && !e.ctrlKey && !e.metaKey) { e.preventDefault(); inputBusqueda.value?.focus() }
}

const cerrarSesion = async () => {
  await authStore.logout()
  router.push({ name: 'login' })
}

let pararCambios = null
onMounted(() => {
  isDark.value = document.documentElement.classList.contains('dark-theme')
  refrescarResumen()
  // Los contadores del menú se actualizan cuando hay algo nuevo (no cada minuto).
  pararCambios = alCambiar(['turnos', 'repuestos', 'crm', 'servicios'], refrescarResumen)
  document.addEventListener('keydown', atajo)
})
onBeforeUnmount(() => { if (pararCambios) pararCambios(); document.removeEventListener('keydown', atajo) })
</script>

<style scoped>
.shell { display: grid; grid-template-columns: 244px minmax(0, 1fr); min-height: 100vh; }

/* ── Barra lateral (grafito en ambos temas) ── */
.side {
  position: sticky; top: 0; height: 100vh; z-index: 200;
  display: flex; flex-direction: column; gap: 4px; padding: 14px 12px;
  background: var(--ink); color: var(--ink-text); border-right: 1px solid var(--ink-border); overflow-y: auto;
}
.side__brand { display: flex; align-items: center; gap: 10px; padding: 4px 8px 12px; min-width: 0; }
.side__logo { max-height: 30px; max-width: 150px; border-radius: 4px; }
.side__mark { width: 30px; height: 30px; flex-shrink: 0; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; background: var(--primary); color: var(--on-primary); font-weight: 800; }
.side__name { font-weight: 650; font-size: 0.98rem; letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.side__cta {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  margin: 0 4px 10px; min-height: 38px; border-radius: 8px; text-decoration: none;
  background: var(--primary); color: var(--on-primary); font-weight: 650; font-size: 0.9rem;
}
.side__cta:hover { background: var(--primary-dark); }

.side__nav { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.side__group {
  display: flex; align-items: center; gap: 6px; width: 100%; margin: 10px 0 2px; padding: 7px 10px; border: 0; border-radius: 8px; background: transparent; cursor: pointer;
  font: inherit; font-size: 0.68rem; font-weight: 650; letter-spacing: 0.09em; text-transform: uppercase; color: var(--ink-soft); text-align: left;
}
.side__group:hover { background: var(--ink-hover); color: var(--ink-text); }
.side__group:focus-visible { outline: 2px solid var(--primary-text); outline-offset: 1px; }
.side__group--on { color: var(--ink-text); }
.side__group-text { flex: 1; }
.side__chev { font-size: 0.95rem; transition: transform 0.15s; }
.side__chev--open { transform: rotate(90deg); }
.side__dot { width: 7px; height: 7px; border-radius: 50%; background: var(--primary-text); }
.side__items { display: flex; flex-direction: column; gap: 2px; }
.side__item--off { opacity: 0.45; cursor: default; }
.side__item--off:hover { background: transparent; color: var(--ink-soft); }
.side__soon { font-size: 0.95rem; flex-shrink: 0; }
.side__item {
  position: relative; display: flex; align-items: center; gap: 11px;
  min-height: 38px; padding: 0 10px; border-radius: 8px; text-decoration: none;
  color: var(--ink-soft); font-size: 0.9rem; font-weight: 500;
  transition: background-color 0.12s, color 0.12s;
}
.side__item .icon { font-size: 1.15rem; }
.side__item:hover { background: var(--ink-hover); color: var(--ink-text); }
.side__item--on { background: rgba(255, 255, 255, 0.1); color: var(--ink-text); font-weight: 600; }
.side__item--on::before { content: ''; position: absolute; left: -12px; top: 8px; bottom: 8px; width: 3px; border-radius: 0 3px 3px 0; background: var(--primary-text); }
.side__item:focus-visible, .side__cta:focus-visible, .side__mini:focus-visible { outline: 2px solid var(--primary-text); outline-offset: 1px; }
.side__text { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.side__badge { min-width: 20px; padding: 0 6px; border-radius: 10px; background: #e5484d; color: #fff; font-size: 0.72rem; font-weight: 700; line-height: 20px; text-align: center; }

.side__foot { display: flex; flex-direction: column; gap: 2px; padding-top: 10px; border-top: 1px solid var(--ink-border); }
.side__mini { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px; color: var(--ink-soft); font-size: 0.82rem; text-decoration: none; }
.side__mini:hover { background: var(--ink-hover); color: var(--ink-text); }
.side__user { display: flex; align-items: center; gap: 10px; padding: 10px 6px 2px; }
.side__avatar { width: 32px; height: 32px; flex-shrink: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: var(--ink-hover); color: var(--ink-text); font-size: 0.78rem; font-weight: 700; }
.side__who { display: grid; min-width: 0; flex: 1; line-height: 1.25; }
.side__who strong { font-size: 0.84rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.side__who small { color: var(--ink-soft); font-size: 0.74rem; }
.side__icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border: none; border-radius: 8px; background: transparent; color: var(--ink-soft); cursor: pointer; font-size: 1.1rem; }
.side__icon-btn:hover { background: var(--ink-hover); color: var(--ink-text); }

/* ── Columna principal ── */
.main { min-width: 0; display: flex; flex-direction: column; }
.top {
  position: sticky; top: 0; z-index: 100; height: var(--topbar-h);
  display: flex; align-items: center; gap: 14px; padding: 0 var(--gutter);
  background: var(--surface); border-bottom: 1px solid var(--border-soft);
}
.top__title { margin: 0; font-size: 1.05rem; font-weight: 650; white-space: nowrap; }
.top__search { margin-left: auto; flex: 0 1 380px; min-width: 160px; }
.top__btn, .top__burger { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border: none; border-radius: 8px; background: transparent; color: var(--text-soft); cursor: pointer; font-size: 1.15rem; }
.top__btn:hover, .top__burger:hover { background: var(--hover-row); color: var(--text); }
.top__burger { display: none; }
.aviso-clave { background: #b91c1c; color: #fff; padding: 8px var(--gutter); font-size: .9rem; display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.aviso-clave a { color: #fff; text-decoration: underline; font-weight: 600; }
.content { padding: 24px var(--gutter) 56px; max-width: 1480px; width: 100%; margin: 0 auto; }

/* ── Pantallas chicas: la barra lateral pasa a ser un panel deslizable ── */
@media (max-width: 900px) {
  .shell { grid-template-columns: minmax(0, 1fr); }
  .side { position: fixed; left: 0; top: 0; width: 264px; transform: translateX(-100%); transition: transform 0.2s; box-shadow: var(--shadow-md); }
  .shell--menu .side { transform: translateX(0); }
  .shell__scrim { position: fixed; inset: 0; z-index: 150; background: var(--overlay); }
  .top__burger { display: inline-flex; }
  .top__title { display: none; }
  .top__search { flex: 1 1 auto; margin-left: 0; }
}
@media (prefers-reduced-motion: reduce) { .side, .side__chev { transition: none; } }
</style>
