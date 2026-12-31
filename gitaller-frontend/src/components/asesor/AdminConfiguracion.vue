<template>
  <div class="config">
    <!-- 1. Datos del taller -->
    <section class="card config-block">
      <header class="config-block__head">
        <h3>Datos del taller</h3>
        <p>Se muestran en la pantalla de inicio, en los informes y en los PDF. Se guardan junto con los horarios, con el botón de la sección siguiente.</p>
      </header>
      <form @submit.prevent="guardarConfig" id="form-config">
        <div class="form-grid">
          <div class="form-group span-full">
            <label>Nombre del taller / empresa</label>
            <input type="text" v-model="form.nombre_taller" required />
          </div>
          <div class="form-group span-full">
            <label>Eslogan o descripción corta</label>
            <input type="text" v-model="form.slogan" placeholder="Ej: Concesionario oficial" />
          </div>
          <div class="form-group span-full">
            <label>Dirección</label>
            <input type="text" v-model="form.direccion" placeholder="Ej: Av. Principal 123, Ciudad" />
          </div>
          <div class="form-group">
            <label>CUIT / RUT</label>
            <input type="text" v-model="form.cuit" placeholder="Ej: 30-12345678-9" />
          </div>
          <div class="form-group">
            <label>Teléfono(s)</label>
            <input type="text" v-model="form.telefono" placeholder="Ej: 0800-123-4567" />
          </div>
          <div class="form-group">
            <label>Correo de contacto</label>
            <input type="email" v-model="form.email" placeholder="Ej: info@mitaller.com" />
          </div>
        </div>
      </form>
    </section>

    <!-- 2. Horarios y servidor -->
    <section class="card config-block">
      <header class="config-block__head">
        <h3>Horarios y servidor</h3>
        <p>Los horarios definen la pausa y el cierre automático de tareas, y la capacidad diaria de los turnos.</p>
      </header>
      <div class="form-grid">
        <div class="form-group">
          <label>Apertura (hora, 0-23)</label>
          <input type="number" form="form-config" v-model="form.hora_apertura" min="0" max="23" required />
        </div>
        <div class="form-group">
          <label>Cierre (hora, 0-23)</label>
          <input type="number" form="form-config" v-model="form.hora_cierre" min="0" max="23" required />
        </div>
        <div class="form-group span-full">
          <label class="check"><input type="checkbox" form="form-config" v-model="form.trabaja_corrido" /> El taller trabaja de corrido (sin pausa de almuerzo)</label>
        </div>
        <template v-if="!form.trabaja_corrido">
          <div class="form-group">
            <label>Inicio de almuerzo (hora)</label>
            <input type="number" form="form-config" v-model="form.hora_almuerzo_inicio" min="0" max="23" />
          </div>
          <div class="form-group">
            <label>Fin de almuerzo (hora)</label>
            <input type="number" form="form-config" v-model="form.hora_almuerzo_fin" min="0" max="23" />
          </div>
        </template>
        <div class="form-group span-full">
          <label class="check"><input type="checkbox" form="form-config" v-model="form.trabaja_sabados" /> El taller abre los sábados</label>
          <small class="hint">Se asume media jornada, sin corte de almuerzo.</small>
        </div>
        <template v-if="form.trabaja_sabados">
          <div class="form-group">
            <label>Sábado: apertura (hora)</label>
            <input type="number" form="form-config" v-model="form.sabado_hora_apertura" min="0" max="23" />
          </div>
          <div class="form-group">
            <label>Sábado: cierre (hora)</label>
            <input type="number" form="form-config" v-model="form.sabado_hora_cierre" min="0" max="23" />
          </div>
        </template>
        <div class="form-group">
          <label>Horas productivas por persona y día</label>
          <input type="number" form="form-config" v-model="form.horas_productivas_dia" min="1" max="24" step="0.5" required />
          <small class="hint">Mecánicos y jefe de taller. Es la base de la capacidad que se ve al dar turnos (8 por defecto).</small>
        </div>
        <div class="form-group">
          <label>Puerto del servidor</label>
          <input type="number" form="form-config" v-model="form.puerto_servidor" required />
          <small class="hint hint--warn"><AppIcon name="alert" /> Si lo modificás, hay que reiniciar el servidor.</small>
        </div>
      </div>
      <div class="config-block__actions">
        <button type="submit" form="form-config" class="btn" :disabled="guardando">
          {{ reiniciandoBackend ? 'Reiniciando servidor...' : (guardando ? 'Guardando...' : 'Guardar datos y horarios') }}
        </button>
      </div>
    </section>

    <!-- 3. Informe NPS -->
    <section class="card config-block">
      <header class="config-block__head">
        <h3>Informe NPS (planilla quincenal)</h3>
        <p>Cada 1 y 16 el sistema genera la planilla del período anterior y la <strong>guarda</strong> en esta carpeta. No se envía a nadie.</p>
      </header>
      <form @submit.prevent="guardarInformes">
        <div class="form-grid">
          <div class="form-group span-full">
            <label>Carpeta donde se guardan los informes</label>
            <div class="folder-row">
              <input type="text" v-model="informes.carpeta_informes" placeholder="Ej: C:\Informes\NPS" />
              <button type="button" class="btn btn-sm btn-secondary" @click="elegirCarpeta">Examinar...</button>
            </div>
            <small class="hint">La ruta debe existir en la PC donde corre el servidor. Si no existe, se crea.</small>
          </div>
          <div class="form-group"><label>Código de concesionario</label><input type="text" v-model="informes.nps_concesionario" required /></div>
          <div class="form-group"><label>Código de sede</label><input type="text" v-model="informes.nps_sede" required /></div>
          <div class="form-group span-full">
            <label class="check"><input type="checkbox" v-model="informes.informe_auto_activo" /> Generar el informe automáticamente cada quincena</label>
          </div>
        </div>
        <div class="config-block__actions">
          <button type="submit" class="btn" :disabled="guardandoInformes">{{ guardandoInformes ? 'Guardando...' : 'Guardar ajustes del informe' }}</button>
        </div>
      </form>
    </section>

    <!-- 4. Documentos del legajo digital -->
    <section class="card config-block">
      <header class="config-block__head">
        <h3>Documentos de las OT (legajo digital)</h3>
        <p>Acá se guardan los PDF (presupuestos y otros) que se suben al legajo de cada OT, en una subcarpeta por OT. Incluí esta carpeta en tu copia de seguridad: la base de datos solo guarda la ruta de cada archivo.</p>
      </header>
      <form @submit.prevent="guardarDocumentos">
        <div class="form-grid">
          <div class="form-group span-full">
            <label>Carpeta donde se guardan los documentos</label>
            <div class="folder-row">
              <input type="text" v-model="documentos.carpeta_documentos" placeholder="Ej: D:\Taller\Documentos" />
              <button type="button" class="btn btn-sm btn-secondary" @click="elegirCarpetaDocumentos">Examinar...</button>
            </div>
            <small class="hint">La ruta debe existir en la PC donde corre el servidor. Si no existe, se crea.</small>
          </div>
        </div>
        <div class="config-block__actions">
          <button type="submit" class="btn" :disabled="guardandoDocumentos">{{ guardandoDocumentos ? 'Guardando...' : 'Guardar carpeta de documentos' }}</button>
        </div>
      </form>
    </section>

    <!-- 4b. Módulos y tiempos -->
    <ConfigCorreoRepuestos />
    <ConfigRecordatorios />
    <ConfigFirmaCliente />
    <ConfigPlazosGarantia />

    <section class="card config-block">
      <header class="config-block__head">
        <h3>Módulos y tiempos</h3>
        <p>El taller funciona con o sin el módulo de repuestos. Podés encenderlo de a poco: primero registrar qué piezas se usaron y, cuando puedan cargar el stock, activar su control.</p>
      </header>
      <form @submit.prevent="guardarModulos">
        <div class="form-grid">
          <div class="form-group">
            <label>Minutos que vale 1 UT</label>
            <input type="number" min="0.1" max="120" step="0.1" v-model="modulos.minutos_por_ut" required />
            <small class="hint">Del SRT: 1 UT = {{ modulos.minutos_por_ut || 6 }} minutos (por defecto 6). Los tiempos de las tareas se calculan con este valor.</small>
          </div>
          <div class="form-group span-full">
            <label>Módulo de repuestos</label>
            <div class="radio-col">
              <label><input type="radio" v-model="modulos.repuestos_modo" value="apagado" /> <strong>Apagado</strong> — no se muestra nada de repuestos.</label>
              <label><input type="radio" v-model="modulos.repuestos_modo" value="directo" /> <strong>Registro directo</strong> — el asesor o el jefe de taller registra la pieza usada y queda cargada en la OT.</label>
              <label><input type="radio" v-model="modulos.repuestos_modo" value="con_confirmacion" /> <strong>Con confirmación de repuestos</strong> — el asesor pide y repuestos confirma lo entregado.</label>
            </div>
          </div>
          <div v-if="modulos.repuestos_modo !== 'apagado'" class="form-group span-full">
            <label class="check-line"><input type="checkbox" v-model="modulos.repuestos_control_stock" /> Controlar stock (lotes, kardex y descuento de existencias)</label>
            <small class="hint">Dejalo apagado mientras no se pueda cargar el stock: el catálogo se arma de a poco con las piezas que se usan y no se pide ni se descuenta nada del inventario.</small>
          </div>
        </div>
        <h4 class="subtitulo">Contabilidad</h4>
        <div class="form-group">
          <label class="check-line"><input type="checkbox" v-model="modulos.contabilidad_activa" /> Usar cuentas corrientes, compras, tesorería y libros</label>
          <small class="hint">Apagado: se ocultan esos cuatro módulos y al facturar no se arman comprobantes ni cuentas corrientes. La factura, su fecha y su monto siguen cargándose y alimentan Informes → «Facturado y trabajo del mes».</small>
        </div>
        <h4 class="subtitulo">Órdenes de trabajo</h4>
        <div class="form-group">
          <label class="check-line"><input type="checkbox" v-model="modulos.tipo_servicio_obligatorio" /> Exigir al menos un tipo de servicio al crear o editar una OT</label>
          <small class="hint">Es lo que permite saber por qué vienen las unidades (estadísticas de Informes) y contar el próximo service. Recomendado: encendido.</small>
        </div>
        <h4 class="subtitulo">Marca y servicios en plazo</h4>
        <div class="form-grid">
          <div class="form-group">
            <label>Marca principal del taller (opcional)</label>
            <input type="text" maxlength="60" v-model="modulos.marca_nombre" placeholder="Vacío: no se nombra ninguna marca" />
            <small class="hint">Si la dejás vacía, el sistema no nombra ninguna marca ni pregunta si la unidad es "de otra marca". Si la cargás, aparece en esas preguntas y en los informes.</small>
          </div>
          <div class="form-group">
            <label>Nombre de la métrica</label>
            <input type="text" maxlength="60" v-model="modulos.eficiencia_nombre" placeholder="Servicios en plazo" />
            <small class="hint">Cómo se llama en los informes el porcentaje de servicios terminados a tiempo.</small>
          </div>
          <div class="form-group">
            <label>Plazo para terminar (horas)</label>
            <input type="number" min="1" max="720" step="1" v-model="modulos.eficiencia_horas" required />
            <small class="hint">Reloj corrido, desde que el mecánico comienza la tarea. Por defecto 24.</small>
          </div>
          <div class="form-group">
            <label>Meta (%)</label>
            <input type="number" min="1" max="100" step="1" v-model="modulos.eficiencia_meta_pct" required />
            <small class="hint">Por defecto 100 %.</small>
          </div>
          <div class="form-group span-full">
            <label>Clases de servicio que cuentan para la métrica</label>
            <div class="radio-col">
              <label v-for="c in CLASES_SERVICIO" :key="c.valor"><input type="checkbox" :value="c.valor" v-model="modulos.eficiencia_clases" /> {{ c.texto }}</label>
            </div>
            <small class="hint">La clase se elige por tarea al crearla y se guarda en el SRT. Por defecto solo cuentan los Ligeros.</small>
          </div>
        </div>
        <h4 class="subtitulo">Posventa (llamadas y encuestas)</h4>
        <div class="form-grid">
          <div class="form-group">
            <label>Llamar con anticipación (días)</label>
            <input type="number" min="1" max="60" step="1" v-model="modulos.crm_anticipo_dias" required />
            <small class="hint">Cuántos días antes del vencimiento del servicio se agenda la llamada. Por defecto 7.</small>
          </div>
          <div class="form-group">
            <label>Intervalo de servicio por defecto (meses)</label>
            <input type="number" min="1" max="60" step="1" v-model="modulos.crm_intervalo_meses" required />
            <small class="hint">Se usa cuando la unidad no tiene su propio intervalo en la ficha. Por defecto 12.</small>
          </div>
          <div class="form-group">
            <label>Seguimiento de presupuestos (horas)</label>
            <input type="number" min="1" max="720" step="1" v-model="modulos.crm_presupuesto_horas" required />
            <small class="hint">Tiempo hasta llamar por un presupuesto sin turno ni respuesta. Por defecto 48.</small>
          </div>
          <div class="form-group">
            <label>Objetivo de NPS (%)</label>
            <input type="number" min="1" max="100" step="1" v-model="modulos.nps_objetivo" required />
            <small class="hint">NPS clásico: % de promotores (9–10) menos % de detractores (1–6). Por defecto 85.</small>
          </div>
          <div class="form-group">
            <label>Cliente inactivo: meses sin venir</label>
            <input type="number" min="1" max="120" step="1" v-model="modulos.crm_inactivo_meses" required />
            <small class="hint">Pasado este tiempo sin visitas, el cliente pasa a la lista de "Clientes inactivos". Por defecto 12.</small>
          </div>
          <div class="form-group">
            <label>Cliente inactivo: visitas previas</label>
            <input type="number" min="1" max="100" step="1" v-model="modulos.crm_inactivo_visitas" required />
            <small class="hint">Cuántas veces tenía que haber venido en el año anterior a su última visita. Por defecto 3.</small>
          </div>
        </div>
        <div class="config-block__actions">
          <button type="submit" class="btn" :disabled="guardandoModulos">{{ guardandoModulos ? 'Guardando...' : 'Guardar módulos y tiempos' }}</button>
        </div>
      </form>
    </section>

    <!-- Actualizaciones -->
    <ConfigActualizaciones />

    <!-- Seguridad -->
    <section class="card config-block">
      <header class="config-block__head">
        <h3>Seguridad</h3>
        <p>Protección de las copias de seguridad y de los accesos. Más detalle en docs/seguridad.md.</p>
      </header>
      <div v-if="seguridad">
        <p v-if="seguridad.admin_con_clave_por_defecto" class="aviso-seg">⚠ El usuario administrador todavía tiene la contraseña de fábrica. Cambiala en "Usuarios y accesos".</p>
        <div class="form-group span-full">
          <label class="check-line"><input type="checkbox" v-model="seguridad.backup_cifrado" @change="guardarSeguridad" :disabled="guardandoSeguridad" /> Cifrar las copias de seguridad automáticas</label>
          <small class="hint">Las copias se guardan cifradas (AES-256). <strong>Sin la clave no se pueden abrir</strong>: guardá una copia de la clave fuera de esta computadora (pendrive o gestor de contraseñas), o las copias no sirven si se rompe el disco.</small>
        </div>
        <div v-if="seguridad.backup_cifrado" class="form-group span-full">
          <button type="button" class="btn btn-sm btn-secondary" @click="verClave">{{ clave ? 'Ocultar la clave' : 'Mostrar la clave de las copias' }}</button>
          <code v-if="clave" class="clave-seg">{{ clave }}</code>
          <small class="hint">Sólo se muestra desde la computadora donde corre GITaller.</small>
        </div>
        <p class="hint">Después de {{ seguridad.bloqueo.max_fallos }} intentos fallidos, la cuenta se bloquea {{ seguridad.bloqueo.minutos }} minutos. Las contraseñas nuevas piden al menos {{ seguridad.password_minimo }} caracteres.</p>
      </div>
    </section>

    <!-- Diagnóstico y mantenimiento de la base -->
    <AdminDiagnostico v-can="'usuario_gestionar'" />
    <AdminRegistroBackend v-can="'usuario_gestionar'" />
    <AdminEstadoBase v-can="'usuario_gestionar'" />

    <!-- 5. Logotipo -->
    <section class="card config-block">
      <header class="config-block__head">
        <h3>Logotipo</h3>
        <p>Se muestra en la barra superior y en la pantalla de ingreso. Recomendado: PNG con fondo transparente.</p>
      </header>
      <div class="logo-row">
        <div class="logo-preview">
          <img v-if="configStore.config.logo_path" :src="configStore.getLogoUrl()" alt="Logotipo actual" />
          <span v-else>Sin logo</span>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" @click="subirLogo">Examinar y subir logo</button>
      </div>
    </section>
  </div>
</template>

<script setup>
import ConfigCorreoRepuestos from './ConfigCorreoRepuestos.vue'
import ConfigRecordatorios from './ConfigRecordatorios.vue'
import ConfigFirmaCliente from './ConfigFirmaCliente.vue'
import ConfigPlazosGarantia from './ConfigPlazosGarantia.vue'
import ConfigActualizaciones from './ConfigActualizaciones.vue'
import AdminDiagnostico from './AdminDiagnostico.vue'
import AdminRegistroBackend from './AdminRegistroBackend.vue'
import AdminEstadoBase from './AdminEstadoBase.vue'
import { CLASES_SERVICIO } from '../../utils/clasesServicio.js'
import { ref, onMounted, watch } from 'vue'
import { useApi } from '../../composables/useApi'
import { useToast, errMsg } from '../../composables/useToast'
import { useConfigStore } from '../../stores/useConfigStore'
import { initRuntimePort } from '../../runtimePort'

const { fetchJSON, API_BASE, getToken } = useApi()
const toast = useToast()
const configStore = useConfigStore()

const guardando = ref(false)
const reiniciandoBackend = ref(false)
const puertoOriginal = ref(5881)
const form = ref({
  nombre_taller: '', hora_apertura: 8, hora_cierre: 18, 
  hora_almuerzo_inicio: 13, hora_almuerzo_fin: 14, trabaja_corrido: false,
  puerto_servidor: 5881,
  slogan: '', direccion: '', cuit: '', telefono: '', email: '',
  trabaja_sabados: true, sabado_hora_apertura: 8, sabado_hora_cierre: 13,
  horas_productivas_dia: 8
})

onMounted(async () => {
  // Obligamos a la vista a esperar la respuesta del backend
  await configStore.cargarConfig(); 
  
  const c = configStore.config;
  form.value = {
    nombre_taller: c.nombre_taller,
    hora_apertura: c.hora_apertura,
    hora_cierre: c.hora_cierre,
    hora_almuerzo_inicio: c.hora_almuerzo_inicio,
    hora_almuerzo_fin: c.hora_almuerzo_fin,
    trabaja_corrido: c.trabaja_corrido === 1,
    puerto_servidor: c.puerto_servidor || 5881,
    slogan: c.slogan || '',         
    direccion: c.direccion || '',   
    cuit: c.cuit || '',             
    telefono: c.telefono || '',     
    email: c.email || '',
    trabaja_sabados: c.trabaja_sabados === undefined ? true : c.trabaja_sabados === 1,
    horas_productivas_dia: c.horas_productivas_dia || 8,
    sabado_hora_apertura: c.sabado_hora_apertura ?? 8,
    sabado_hora_cierre: c.sabado_hora_cierre ?? 13
  }
  puertoOriginal.value = form.value.puerto_servidor
  cargarInformes()
  cargarDocumentos()
  cargarModulos()
  cargarSeguridad()
})

// ─── Informe NPS ───
const guardandoInformes = ref(false)
const informes = ref({ carpeta_informes: '', nps_concesionario: '7', nps_sede: '20', informe_auto_activo: true })

const cargarInformes = async () => {
  try { informes.value = await fetchJSON('/configuracion/informes') } catch (err) { toast.error(errMsg(err)) }
}

const elegirCarpeta = async () => {
  const isTauri = typeof window !== 'undefined' && window.__TAURI_INTERNALS__ !== undefined
  if (!isTauri) { toast.info('Escriba la ruta de la carpeta en el campo de texto.'); return }
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const carpeta = await open({ directory: true, multiple: false })
    if (carpeta) informes.value.carpeta_informes = carpeta
  } catch (err) { toast.error(errMsg(err)) }
}

// ─── Módulos y tiempos (UT, repuestos) ───
const guardandoModulos = ref(false)
const modulos = ref({ minutos_por_ut: 6, repuestos_modo: 'apagado', repuestos_control_stock: false, marca_nombre: '', eficiencia_nombre: '', eficiencia_horas: 24, eficiencia_meta_pct: 100, eficiencia_clases: ['ligero'], crm_anticipo_dias: 7, crm_intervalo_meses: 12, crm_presupuesto_horas: 48, nps_objetivo: 85, crm_inactivo_meses: 12, crm_inactivo_visitas: 3, tipo_servicio_obligatorio: true, contabilidad_activa: true })
const cargarModulos = async () => {
  try { modulos.value = await fetchJSON('/configuracion/modulos') } catch (err) { toast.error(errMsg(err)) }
}
const guardarModulos = async () => {
  guardandoModulos.value = true
  try {
    const m = modulos.value
    await fetchJSON('/configuracion/modulos', { method: 'PUT', body: JSON.stringify({ minutos_por_ut: Number(m.minutos_por_ut), repuestos_modo: m.repuestos_modo, repuestos_control_stock: !!m.repuestos_control_stock,
      marca_nombre: m.marca_nombre || '', eficiencia_nombre: m.eficiencia_nombre || '', eficiencia_horas: Number(m.eficiencia_horas), eficiencia_meta_pct: Number(m.eficiencia_meta_pct), eficiencia_clases: m.eficiencia_clases,
      crm_anticipo_dias: Number(m.crm_anticipo_dias), crm_intervalo_meses: Number(m.crm_intervalo_meses), crm_presupuesto_horas: Number(m.crm_presupuesto_horas), nps_objetivo: Number(m.nps_objetivo), crm_inactivo_meses: Number(m.crm_inactivo_meses), crm_inactivo_visitas: Number(m.crm_inactivo_visitas), tipo_servicio_obligatorio: !!m.tipo_servicio_obligatorio, contabilidad_activa: !!m.contabilidad_activa }) })
    await configStore.cargarConfig()
    toast.success('Módulos y tiempos guardados')
  } catch (err) { toast.error(errMsg(err)) }
  finally { guardandoModulos.value = false }
}

// ─── Seguridad ───
const seguridad = ref(null), guardandoSeguridad = ref(false), clave = ref('')
const cargarSeguridad = async () => {
  try { seguridad.value = await fetchJSON('/seguridad') } catch (err) { toast.error(errMsg(err)) }
}
const guardarSeguridad = async () => {
  guardandoSeguridad.value = true
  try {
    await fetchJSON('/seguridad', { method: 'PUT', body: JSON.stringify({ backup_cifrado: !!seguridad.value.backup_cifrado }) })
    toast.success(seguridad.value.backup_cifrado ? 'Las próximas copias se guardan cifradas' : 'Las próximas copias se guardan sin cifrar')
    clave.value = ''
    await cargarSeguridad()
  } catch (err) { toast.error(errMsg(err)); await cargarSeguridad() }
  finally { guardandoSeguridad.value = false }
}
const verClave = async () => {
  if (clave.value) { clave.value = ''; return }
  try { clave.value = (await fetchJSON('/seguridad/clave-backup')).clave } catch (err) { toast.error(errMsg(err)) }
}

// ─── Carpeta de documentos del legajo digital ───
const guardandoDocumentos = ref(false)
const documentos = ref({ carpeta_documentos: '' })

const cargarDocumentos = async () => {
  try { documentos.value = await fetchJSON('/configuracion/documentos') } catch (err) { toast.error(errMsg(err)) }
}

const elegirCarpetaDocumentos = async () => {
  const isTauri = typeof window !== 'undefined' && window.__TAURI_INTERNALS__ !== undefined
  if (!isTauri) { toast.info('Escriba la ruta de la carpeta en el campo de texto.'); return }
  try {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const carpeta = await open({ directory: true, multiple: false })
    if (carpeta) documentos.value.carpeta_documentos = carpeta
  } catch (err) { toast.error(errMsg(err)) }
}

const guardarDocumentos = async () => {
  guardandoDocumentos.value = true
  try {
    await fetchJSON('/configuracion/documentos', { method: 'PUT', body: JSON.stringify(documentos.value) })
    toast.success('Carpeta de documentos guardada')
  } catch (err) { toast.error(errMsg(err)) }
  finally { guardandoDocumentos.value = false }
}

const guardarInformes = async () => {
  guardandoInformes.value = true
  try {
    await fetchJSON('/configuracion/informes', { method: 'PUT', body: JSON.stringify(informes.value) })
    toast.success('Ajustes del informe guardados')
  } catch (err) { toast.error(errMsg(err)) }
  finally { guardandoInformes.value = false }
}

const guardarConfig = async () => {
  guardando.value = true
  const cambioPuerto = Number(form.value.puerto_servidor) !== Number(puertoOriginal.value)

  try {
    await fetchJSON('/configuracion', { method: 'PUT', body: JSON.stringify(form.value) })
    toast.success('Configuración guardada')
    await configStore.cargarConfig() // Recarga global

    // El backend solo lee `puerto_servidor` UNA VEZ, al arrancar. Guardar
    // el valor nuevo en la base no alcanza para que empiece a escuchar
    // ahí: hace falta reiniciar el proceso. En la app de escritorio
    // (Tauri) lo hacemos automáticamente acá; por navegador de red no hay
    // forma de reiniciar el sidecar remotamente.
    const isTauri = typeof window !== 'undefined' && window.__TAURI_INTERNALS__ !== undefined
    if (cambioPuerto && isTauri) {
      reiniciandoBackend.value = true
      toast.info('Puerto cambiado: reiniciando el servidor...')

      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('stop_server')
      // Margen para que el proceso viejo libere el socket antes de
      // levantar uno nuevo, evitando una carrera de EADDRINUSE.
      await new Promise(r => setTimeout(r, 800))
      await invoke('start_server')

      // Le damos tiempo al backend nuevo a migrar/sembrar y bindear el
      // puerto nuevo antes de volver a leer runtime-port.json.
      await new Promise(r => setTimeout(r, 3000))
      await initRuntimePort()

      toast.success('Servidor reiniciado en el nuevo puerto. Recargando la app...')
      setTimeout(() => window.location.reload(), 800)
    } else if (cambioPuerto && !isTauri) {
      toast.info('El puerto se guardó, pero hace falta reiniciar el servidor manualmente en la PC del taller para que tome efecto.', 8000)
    }
  } catch (err) { toast.error(errMsg(err)) }
  finally {
    guardando.value = false
    reiniciandoBackend.value = false
  }
}

const subirLogo = () => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png'
  input.onchange = async () => {
    const file = input.files[0]
    if (!file) return
    const formData = new FormData()
    formData.append('logo', file)
    try {
      const response = await fetch(`${API_BASE}/configuracion/logo`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${getToken()}` },
      body: formData
    })
      
      const data = await response.json() // Parseamos la respuesta para ver el error real si lo hay
      if (!response.ok) throw new Error(data.error || 'Error al subir logo')
      
      toast.success('Logotipo actualizado')
      await configStore.cargarConfig()
    } catch (err) { 
      toast.error(err.message) 
    }
  }
  input.click()
}
</script>


<style scoped>
.config { display: grid; gap: 16px; max-width: 920px; margin: 0 auto; }
.config .card { margin-bottom: 0; }
.radio-col { display: grid; gap: 8px; }
.radio-col label, .check-line { display: flex; gap: 8px; align-items: flex-start; font-weight: 400; }
.radio-col input, .check-line input { width: auto; margin-top: 3px; }
.config-block__head { margin-bottom: 16px; }
.config-block__head h3 { margin: 0 0 4px; }
.config-block__head p { margin: 0; font-size: 0.86rem; color: var(--text-soft); }
.subtitulo { margin: 18px 0 8px; font-size: .95rem; }
.config-block__actions { display: flex; justify-content: flex-end; margin-top: 4px; }
.check { display: flex; align-items: center; gap: 9px; font-size: 0.92rem; font-weight: 500; color: var(--text); cursor: pointer; }
.hint { color: var(--muted); font-size: 0.8rem; }
.hint--warn { display: flex; align-items: center; gap: 5px; color: var(--warning); }
.folder-row { display: flex; gap: 8px; }
.folder-row input { flex: 1; }
.logo-row { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; }
.logo-preview {
  width: 160px; height: 80px; display: flex; align-items: center; justify-content: center;
  border: 1px dashed var(--border); border-radius: var(--radius); background: var(--surface-sub);
  color: var(--muted); font-size: 0.82rem;
}
.logo-preview img { max-width: 100%; max-height: 100%; }
.aviso-seg { background: #fef3c7; color: #78350f; padding: 8px 12px; border-left: 3px solid #b45309; font-size: .88rem; }
.clave-seg { display: block; margin: 8px 0; padding: 8px; background: var(--surface-2, #f1f5f9); word-break: break-all; user-select: all; }
</style>
