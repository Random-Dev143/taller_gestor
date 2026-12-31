<template>
  <div class="shell" :class="{ 'shell--menu': menuAbierto }">
    <!-- ═══ Barra lateral ═══ -->
    <aside class="side" aria-label="Navegación principal">
      <div class="side__brand">
        <img v-if="configStore.config.logo_path" :src="configStore.getLogoUrl()" class="side__logo" alt="" />
        <span v-else class="side__mark" aria-hidden="true">G</span>
        <span class="side__name">{{ configStore.config.nombre_taller }}</span>
        <button type="button" class="side__lupa" :class="{ 'side__lupa--on': buscando }" title="Buscar una pantalla (Ctrl+K)" aria-label="Buscar una pantalla" :aria-expanded="buscando" @click="buscando ? cerrarBuscador() : abrirBuscador()"><AppIcon name="search" /></button>
      </div>
      <div v-if="buscando" class="side__buscar" role="search">
        <input ref="campoBuscar" v-model="consulta" type="text" class="side__buscar-in" placeholder="Buscar: csi, nps, factura, turnos…" aria-label="Buscar una pantalla" autocomplete="off" @keydown="teclaBuscador" />
        <ul v-if="consulta.trim()" class="side__resultados" role="listbox">
          <li v-for="(it, i) in resultados" :key="'r' + claveItem(it)" role="option" :aria-selected="i === resultadoSel">
            <a href="#" class="side__res" :class="{ 'side__res--sel': i === resultadoSel }" @click.prevent="irA(it)" @mousemove="resultadoSel = i">
              <AppIcon :name="it.icon" />
              <span class="side__res-txt"><strong>{{ it.texto }}</strong><small>{{ it.grupo || 'Inicio' }}</small></span>
            </a>
          </li>
          <li v-if="!resultados.length" class="side__res-vacio">No hay pantallas con «{{ consulta.trim() }}».</li>
        </ul>
        <p v-else class="side__favhint">Escribí una o varias palabras. Busca en el nombre de cada pantalla y en lo que contiene.</p>
      </div>

      <router-link v-if="puede(['ot_crear'])" to="/nueva-ot" class="side__cta" @click="cerrarMenu">
        <AppIcon name="plus" /> Nueva OT
      </router-link>

      <nav class="side__nav">
        <!-- Favoritos: las pantallas que marcó este usuario con la estrella (se guardan en el servidor, lo siguen a cualquier PC) -->
        <div class="side__fav" aria-label="Favoritos">
          <div class="side__favtit"><AppIcon name="star" class="side__favicon" /> Favoritos</div>
          <div v-for="it in favItems" :key="'fav' + claveItem(it)" class="side__row">
            <router-link :to="it.to" class="side__item" :class="{ 'side__item--on': esActivo(it) }" @click="cerrarMenu">
              <AppIcon :name="it.icon" />
              <span class="side__text">{{ it.texto }}</span>
              <span v-if="avisoDe(it)" class="side__badge" :title="`${avisoDe(it)} ${TITULOS_AVISO[it.badge]}`">{{ avisoDe(it) }}</span>
            </router-link>
            <button type="button" class="side__star side__star--on" :aria-label="`Quitar ${it.texto} de favoritos`" title="Quitar de favoritos" @click="alternarFav(it)"><AppIcon name="star" /></button>
          </div>
          <p v-if="!favItems.length" class="side__favhint">Tocá la estrella ☆ junto a una pantalla para dejarla acá.</p>
        </div>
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
              <div v-else class="side__row">
                <router-link :to="it.to" class="side__item" :class="{ 'side__item--on': esActivo(it) }" @click="cerrarMenu">
                  <AppIcon :name="it.icon" />
                  <span class="side__text">{{ it.texto }}</span>
                  <span v-if="avisoDe(it)" class="side__badge" :title="`${avisoDe(it)} ${TITULOS_AVISO[it.badge]}`">{{ avisoDe(it) }}</span>
                </router-link>
                <button type="button" class="side__star" :class="{ 'side__star--on': esFav(it) }" :aria-pressed="esFav(it)"
                  :aria-label="esFav(it) ? `Quitar ${it.texto} de favoritos` : `Agregar ${it.texto} a favoritos`" :title="esFav(it) ? 'Quitar de favoritos' : 'Agregar a favoritos'" @click="alternarFav(it)"><AppIcon name="star" /></button>
              </div>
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
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { buscarPantallas } from '../../utils/buscadorMenu'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../../stores/useAuthStore'
import { useConfigStore } from '../../stores/useConfigStore'
import { useResumen } from '../../composables/useResumen'
import { useModulos } from '../../composables/useModulos'
import { claveDeUsuario, leerAbiertos, guardarAbiertos } from '../../utils/menuPlegable'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'

const { fetchJSON } = useApi()
const toast = useToast()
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

// Palabras clave de lo que contiene cada pantalla (para el buscador de la lupa). Se busca sin tildes ni mayúsculas.
const PALABRAS = {
  'Inicio': 'panel resumen inicio pendientes del día avisos',
  'Turnos': 'agenda calendario cita reserva confirmar llamado cliente recordatorio capacidad feriados reprogramar no asistió cancelar sin confirmar',
  'Presupuestos': 'cotización presupuesto aprobado pendiente rechazado monto pdf ampliación revisión',
  'Clientes y unidades': 'clientes unidades patente vehículo camión chasis vin legajo de la unidad contacto teléfono titular domicilio cuit correo mail',
  'En taller': 'órdenes de trabajo ot activas tareas mecánico asignar control de calidad nueva ot legajo digital documentos firma del cliente datos y documentos garantía anexo regenerar historial',
  'Tablero de procesos': 'kanban etapas procesos entrega factura repuestos pendientes listo para la entrega tablero',
  'Equipo ahora': 'mecánicos quién trabaja libre tareas jefe de taller equipo en vivo ausencias',
  'Vista general': 'general taller turnos del día capacidad ocupación',
  'Finalizadas': 'terminadas cerradas finalizadas historial órdenes cerradas entregadas garantías',
  'Tiempos SRT': 'srt ut unidades de tiempo operaciones códigos catálogo mano de obra manual tiempos de reparación',
  'Repuestos': 'pedidos repuestos piezas np proveedor recepción devoluciones stock inventario ubicación faltante garantía',
  'Check de repuestos': 'check controles repuestos disponibilidad tablero pedidos',
  'Llamadas de posventa': 'llamadas posventa seguimiento crm clientes llamar hoy atrasadas',
  'Próximo servicio': 'servicio mantenimiento vencimiento km próximo service intervalo',
  'PDI / primer servicio': 'pdi pre entrega primer servicio garantía unidad nueva',
  'Presupuestos pendientes': 'presupuestos sin respuesta llamar cliente aprobación',
  'Encuestas por llamar': 'encuesta satisfacción nps csi llamar post servicio',
  'Clientes inactivos': 'inactivos sin venir reactivación meses cliente perdido',
  'Encuestas y NPS': 'nps csi encuesta satisfacción recomendación promotores detractores nota objetivo',
  'Reclamos': 'reclamos quejas compromiso resolución',
  'Retrabajos': 'retrabajo reparación repetida volvió garantía de trabajo',
  'Mi producción': 'producción asesor llamadas hechas metas individual',
  'Tableros': 'tableros repuestos finanzas kpi indicadores demoras compras',
  'Rendimiento': 'rendimiento eficiencia productividad mecánicos horas ut',
  'Indicadores de procesos': 'indicadores procesos tiempos de entrega demoras etapas kpi',
  'Informe del taller': 'informe mensual taller aperturas cierres horas facturación operativo',
  'Facturado y trabajo del mes': 'facturado facturación mes ventas ingresos mano de obra repuestos',
  'Turnos y presupuestos': 'informe turnos presupuestos conversión aprobados asistencia',
  'Motivos y tareas': 'motivos tareas informe operativo clasificación',
  'CSI (satisfacción)': 'csi nps satisfacción encuestas puntaje concesionario planilla',
  'Facturación': 'facturas cargar factura entrega cuenta corriente pendientes de facturar',
  'Cuentas corrientes y comprobantes': 'cuentas corrientes cobranzas recibos facturas notas de crédito comprobantes deudores bloqueo cliente mostrador iva',
  'Compras y proveedores': 'compras proveedores pagos órdenes de pago comprobantes de compra cuentas a pagar',
  'Tesorería (caja y bancos)': 'tesorería caja bancos cheques arqueo conciliación extracto movimientos',
  'Contabilidad y libros': 'contabilidad asientos plan de cuentas libro diario mayor balance libro iva cierre mensual',
  'Legajos del personal': 'legajos personal empleados mecánicos asesores jefes firma ausencias',
  'Auditoría': 'auditoría bitácora cambios sello habilitación cumplimiento verificación copias qr seguridad registro',
  'Usuarios y accesos': 'usuarios accesos contraseña roles permisos bloqueo login pantalla de firma',
  'Perfiles y permisos': 'perfiles roles permisos acceso',
  'Configuración': 'configuración ajustes taller logo carpeta documentos legajo digital correo smtp recordatorios firma del cliente pantalla táctil plazos garantía feriados backup copia de seguridad respaldo servidor red horarios módulos sala de espera marca pantallas'
}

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

// ─── Favoritos del usuario ───
// Se identifican por dirección + texto (hay dos pantallas distintas con la misma dirección). Se guardan en el servidor por usuario;
// una copia en el navegador evita que parpadee mientras carga.
const MAX_FAVORITOS = 12
const claveItem = (it) => `${it.to}#${it.texto}`
const claveFav = computed(() => (claveMenu.value ? claveMenu.value.replace('gitaller.menu.', 'gitaller.favoritos.') : null))
const favoritos = ref([])
const itemsReales = computed(() => gruposVisibles.value.flatMap(g => g.items.filter(i => !i.proximamente)))
const favItems = computed(() => favoritos.value.map(k => itemsReales.value.find(i => claveItem(i) === k)).filter(Boolean))
const esFav = (it) => favoritos.value.includes(claveItem(it))
const guardarFav = async (lista, anterior) => {
  try { if (claveFav.value) window.localStorage.setItem(claveFav.value, JSON.stringify(lista)) } catch { /* sin almacenamiento local */ }
  try { await fetchJSON('/preferencias/favoritos', { method: 'PUT', body: JSON.stringify({ favoritos: lista }) }) }
  catch (e) { favoritos.value = anterior; toast.error(errMsg(e)) }
}
const alternarFav = (it) => {
  const k = claveItem(it), anterior = favoritos.value
  if (anterior.includes(k)) favoritos.value = anterior.filter(x => x !== k)
  else if (anterior.length >= MAX_FAVORITOS) { toast.error(`Podés tener hasta ${MAX_FAVORITOS} favoritos. Quitá alguno primero.`); return }
  else favoritos.value = [...anterior, k]
  guardarFav(favoritos.value, anterior)
}
const cargarFav = async () => {
  if (!claveFav.value) return
  try { const c = JSON.parse(window.localStorage.getItem(claveFav.value) || '[]'); if (Array.isArray(c)) favoritos.value = c } catch { /* sin copia local */ }
  try { const r = await fetchJSON('/preferencias'); favoritos.value = Array.isArray(r.favoritos) ? r.favoritos : [] } catch { /* se queda con la copia local */ }
}
watch(claveFav, cargarFav, { immediate: true })

// ─── Buscador de pantallas (lupa) ───
const buscando = ref(false)
const consulta = ref('')
const campoBuscar = ref(null)
const resultadoSel = ref(0)
const itemsBuscables = computed(() => gruposVisibles.value.flatMap(g => g.items.filter(i => !i.proximamente).map(i => ({ ...i, grupo: g.titulo, palabras: PALABRAS[i.texto] || '' }))))
const resultados = computed(() => buscarPantallas(itemsBuscables.value, consulta.value))
watch(consulta, () => { resultadoSel.value = 0 })
const abrirBuscador = async () => { buscando.value = true; await nextTick(); campoBuscar.value && campoBuscar.value.focus() }
const cerrarBuscador = () => { buscando.value = false; consulta.value = '' }
const irA = (it) => { if (!it) return; router.push(it.to); cerrarBuscador(); cerrarMenu() }
const teclaBuscador = (e) => {
  if (e.key === 'Escape') { cerrarBuscador(); return }
  if (e.key === 'ArrowDown') { e.preventDefault(); resultadoSel.value = Math.min(resultadoSel.value + 1, resultados.value.length - 1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); resultadoSel.value = Math.max(resultadoSel.value - 1, 0) }
  else if (e.key === 'Enter') { e.preventDefault(); irA(resultados.value[resultadoSel.value]) }
}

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
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); abrirBuscador(); return }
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
/* Favoritos y estrella de cada pantalla */
.side__fav { padding: 2px 0 6px; margin-bottom: 4px; border-bottom: 1px solid var(--ink-border); display: flex; flex-direction: column; gap: 2px; }
.side__favtit { display: flex; align-items: center; gap: 6px; padding: 4px 10px; font-size: 0.68rem; font-weight: 650; letter-spacing: 0.09em; text-transform: uppercase; color: var(--ink-soft); }
.side__favicon { font-size: 0.9rem; color: #f5b83d; }
.side__lupa { margin-left: auto; width: 30px; height: 30px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 8px; background: transparent; color: var(--ink-soft); cursor: pointer; }
.side__lupa:hover, .side__lupa--on { background: var(--ink-hover); color: var(--ink-text); }
.side__buscar { margin: 0 4px 10px; }
.side__buscar-in { width: 100%; box-sizing: border-box; min-height: 36px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--ink-border); background: var(--ink-hover); color: var(--ink-text); font: inherit; font-size: 0.88rem; }
.side__buscar-in:focus { outline: 2px solid var(--primary-text); outline-offset: 1px; }
.side__resultados { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 50vh; overflow-y: auto; }
.side__res { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 8px; color: var(--ink-soft); text-decoration: none; }
.side__res--sel, .side__res:hover { background: var(--ink-hover); color: var(--ink-text); }
.side__res-txt { display: grid; line-height: 1.25; min-width: 0; }
.side__res-txt strong { font-size: 0.88rem; font-weight: 600; }
.side__res-txt small { font-size: 0.72rem; color: var(--ink-soft); }
.side__res-vacio { padding: 8px 10px; font-size: 0.82rem; color: var(--ink-soft); }
.side__favhint { margin: 2px 10px 4px; font-size: 0.76rem; line-height: 1.35; color: var(--ink-soft); }
.side__row { position: relative; }
.side__row .side__item { padding-right: 34px; }
.side__star { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 6px; background: transparent; color: var(--ink-soft); cursor: pointer; opacity: 0; transition: opacity 0.12s; }
.side__star .icon { font-size: 1.05rem; }
.side__row:hover .side__star, .side__star:focus-visible, .side__star--on { opacity: 1; }
.side__star--on { color: #f5b83d; }
.side__star--on .icon path { fill: currentColor; }
.side__star:hover { background: var(--ink-hover); color: #f5b83d; }
@media (hover: none) { .side__star { opacity: 0.55; } .side__star--on { opacity: 1; } }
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
