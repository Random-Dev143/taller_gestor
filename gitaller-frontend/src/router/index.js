import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/useAuthStore'

// Quien tenga alguno de estos permisos usa el layout de oficina; el resto (solo mecánico) va a su tablero.
const STAFF = ['ot_ver_lista', 'turno_ver', 'tarea_gestionar_todas', 'usuario_gestionar']

const routes = [
  {
    path: '/setup',
    name: 'setup',
    component: () => import('../views/SetupView.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
    meta: { requiresAuth: false }
  },
  {
    // Todo el personal de oficina (asesor, jefe de taller, administración) comparte este
    // layout con barra lateral. Cada pantalla se muestra según los permisos del usuario.
    path: '/',
    component: () => import('../components/layout/AppLayout.vue'),
    meta: { requiresAuth: true },
    children: [
      { path: '', name: 'home', component: () => import('../views/InicioView.vue'),
        meta: { title: 'Inicio', anyPermission: STAFF } },
      { path: 'ordenes', name: 'ordenes', component: () => import('../views/OrdenesView.vue'), props: { modo: 'activas' },
        meta: { title: 'Órdenes en taller', anyPermission: ['ot_ver_lista'] } },
      { path: 'finalizadas', name: 'finalizadas', component: () => import('../views/OrdenesView.vue'), props: { modo: 'finalizadas' },
        meta: { title: 'Órdenes finalizadas', anyPermission: ['ot_ver_lista'] } },
      { path: 'nueva-ot', name: 'nueva-ot', component: () => import('../views/NuevaOTView.vue'),
        meta: { title: 'Nueva orden de trabajo', anyPermission: ['ot_crear'] } },
      { path: 'repuestos', name: 'repuestos', component: () => import('../views/RepuestosView.vue'),
        meta: { title: 'Repuestos', anyPermission: ['repuesto_ver', 'repuesto_gestionar', 'repuesto_confirmar', 'repuesto_cargar'] } },
      { path: 'finanzas', name: 'finanzas', component: () => import('../views/FinanzasView.vue'),
        meta: { title: 'Facturación y cuentas corrientes', anyPermission: ['finanzas_ver', 'finanzas_gestionar', 'finanzas_cobrar', 'finanzas_bloquear', 'finanzas_configurar'] } },
      { path: 'compras', name: 'compras', component: () => import('../views/ComprasView.vue'),
        meta: { title: 'Compras y cuentas a pagar', anyPermission: ['compras_gestionar', 'compras_pagar'] } },
      { path: 'tesoreria', name: 'tesoreria', component: () => import('../views/TesoreriaView.vue'),
        meta: { title: 'Tesorería', anyPermission: ['tesoreria_ver', 'tesoreria_gestionar'] } },
      { path: 'contabilidad', name: 'contabilidad', component: () => import('../views/ContabilidadView.vue'),
        meta: { title: 'Contabilidad', anyPermission: ['contabilidad_ver', 'contabilidad_gestionar'] } },
      { path: 'srt', name: 'srt', component: () => import('../views/SrtView.vue'),
        meta: { title: 'Catálogo SRT', anyPermission: ['srt_ver', 'srt_cargar', 'srt_gestionar'] } },
      { path: 'tablero-procesos', name: 'tablero-procesos', component: () => import('../views/TableroProcesosView.vue'),
        meta: { title: 'Tablero de procesos', anyPermission: ['tablero_ver', 'tablero_gestionar', 'factura_cargar'] } },
      { path: 'equipo', name: 'equipo-taller', component: () => import('../views/JefeTallerView.vue'),
        meta: { title: 'Equipo del taller', anyPermission: ['tarea_gestionar_todas'] } },
      { path: 'taller', name: 'taller-general', component: () => import('../views/TallerGeneralView.vue'),
        meta: { title: 'Vista general del taller', anyPermission: ['turno_ver', 'turno_gestionar'] } },
      { path: 'posventa', name: 'posventa', component: () => import('../views/CrmView.vue'),
        meta: { title: 'Posventa', anyPermission: ['crm_ver', 'crm_gestionar'] } },
      { path: 'tableros', name: 'tableros', component: () => import('../views/TablerosView.vue'),
        meta: { title: 'Tableros', anyPermission: ['informe_financiero', 'repuesto_ver', 'repuesto_gestionar'] } },
      { path: 'turnos', name: 'turnos', component: () => import('../views/TurnosView.vue'),
        meta: { title: 'Turnos', anyPermission: ['turno_ver', 'turno_gestionar'] } },
      { path: 'presupuestos', name: 'presupuestos', component: () => import('../views/PresupuestosView.vue'),
        meta: { title: 'Presupuestos', anyPermission: ['turno_ver', 'turno_gestionar'] } },
      { path: 'clientes', name: 'clientes', component: () => import('../components/asesor/AgendaClientes.vue'),
        meta: { title: 'Clientes y unidades', anyPermission: ['ot_ver_lista'] } },
      { path: 'unidades/:patente', name: 'legajo-unidad', component: () => import('../views/LegajoUnidadView.vue'),
        meta: { title: 'Legajo de la unidad', anyPermission: ['agenda_ver', 'agenda_gestionar', 'turno_ver', 'turno_gestionar', 'ot_ver_detalle'] } },
      { path: 'informes', name: 'informes', component: () => import('../views/InformesView.vue'),
        meta: { title: 'Informes', anyPermission: ['informe_financiero', 'informe_operativo', 'informe_taller', 'informe_nps'] } },
      { path: 'rendimiento', name: 'rendimiento', component: () => import('../components/jefe/TableroRendimiento.vue'),
        meta: { title: 'Rendimiento del taller', anyPermission: ['tarea_gestionar_todas'] } },
      { path: 'equipo', name: 'equipo', component: () => import('../components/asesor/AdminLegajos.vue'),
        meta: { title: 'Legajos del personal', anyPermission: ['ot_ver_lista'] } },
      { path: 'admin/usuarios', name: 'admin-usuarios', component: () => import('../components/asesor/AdminUsuarios.vue'),
        meta: { title: 'Usuarios y accesos', anyPermission: ['usuario_gestionar'] } },
      { path: 'admin/perfiles', name: 'admin-perfiles', component: () => import('../components/asesor/AdminRoles.vue'),
        meta: { title: 'Perfiles y permisos', anyPermission: ['usuario_gestionar'] } },
      { path: 'auditoria', name: 'auditoria', component: () => import('../views/AuditoriaView.vue'),
        meta: { title: 'Auditoría y cumplimiento', anyPermission: ['auditoria_ver', 'auditoria_verificar', 'os_sellar', 'os_habilitar_a', 'os_habilitar_b'] } },
      { path: 'admin/configuracion', name: 'admin-configuracion', component: () => import('../components/asesor/AdminConfiguracion.vue'),
        meta: { title: 'Configuración', anyPermission: ['usuario_gestionar'] } }
    ]
  },
  // Direcciones de las versiones anteriores (marcadores y accesos directos que ya existan)
  { path: '/asesor', redirect: '/ordenes' },
  { path: '/jefe', redirect: '/ordenes' },
  { path: '/admin', redirect: '/admin/configuracion' },
  {
    path: '/mecanico',
    name: 'mecanico',
    // Evalúa si hay un tablero seleccionado en memoria, si no, va al buscador
    redirect: () => (localStorage.getItem('legajoMecanico') ? '/mecanico/tareas' : '/mecanico/login')
  },
  {
    path: '/mecanico/login',
    name: 'mecanico-login',
    component: () => import('../views/LoginMecanico.vue'),
    meta: { requiresAuth: true, requiredPermission: 'tarea_ver_propias' }
  },
  {
    path: '/mecanico/tareas',
    name: 'mecanico-tareas',
    component: () => import('../views/MecanicoView.vue'),
    meta: { requiresAuth: true, requiredPermission: 'tarea_ver_propias' }
  },
  {
    // Pantalla táctil donde firma el cliente: pantalla completa, sin menú ni bloqueo por inactividad.
    path: '/firmar',
    name: 'firmar',
    component: () => import('../views/FirmaPantallaView.vue'),
    meta: { requiresAuth: true, requiredPermission: 'firma_pantalla' }
  },
  {
    path: '/sala',
    name: 'sala',
    component: () => import('../views/SalaEsperaView.vue'),
    // Usualmente la sala de espera es pública para abrirla en las pantallas/TVs del taller
    meta: { requiresAuth: false } 
  },
  {
    // Ruta comodín: Si tipean cualquier URL inexistente, los mandamos al inicio
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes
})

// --- GUARDIA DE NAVEGACIÓN GLOBAL ---
router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore();
  
  // 1. Validar que el estado de sesión esté cargado en la memoria de Pinia
  if (!authStore.isReady) {
      await authStore.checkSession();
  }

  // 2. Control principal: ¿La ruta exige estar dentro del sistema?
  if (to.meta.requiresAuth) {
      if (!authStore.isAuthenticated) {
          return next({ name: 'login' });
      }

      // 3. Control granular: ¿la ruta exige algún permiso (o uno de varios)?
      const permisosUsuario = authStore.usuario?.permisos || [];
      const exigidos = to.meta.anyPermission || (to.meta.requiredPermission ? [to.meta.requiredPermission] : null);
      if (exigidos && !exigidos.some(p => permisosUsuario.includes(p))) {
          console.warn(`Acceso bloqueado. Permiso faltante: ${exigidos.join(' / ')}`);
          // Quien solo tiene permisos de mecánico no tiene "Inicio": va directo a su tablero.
          const soloMecanico = !STAFF.some(p => permisosUsuario.includes(p)) && permisosUsuario.includes('tarea_ver_propias');
          if (soloMecanico) return next({ path: '/mecanico' });
          if (to.name === 'home') { await authStore.logout(); return next({ name: 'login' }); }
          return next({ name: 'home' });
      }
  }

  // Identidad desde la sesión (Fase 1): un usuario vinculado a un legajo entra siempre como ese legajo.
  if (to.path.startsWith('/mecanico') && authStore.isAuthenticated) {
      const u = authStore.usuario;
      if (u?.legajo && !(u.permisos || []).includes('tarea_gestionar_todas')) {
          if (localStorage.getItem('legajoMecanico') !== String(u.legajo)) localStorage.setItem('legajoMecanico', String(u.legajo));
          if (to.name === 'mecanico-login') return next({ name: 'mecanico-tareas' });
      }
  }

  // --- CONTROL DE CONFIGURACIÓN INICIAL (TAURI) ---
  const isTauri = window.__TAURI_INTERNALS__ !== undefined;
  const appModo = localStorage.getItem('app_modo');

  if (isTauri && !appModo && to.name !== 'setup') {
      return next({ name: 'setup' });
  }
  // Si pasa todos los filtros, o la ruta es pública, avanza
  next();
});

export default router
