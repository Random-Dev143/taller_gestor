const crypto = require('crypto');
const { run, get } = require('./connection');

async function inicializarConfiguracionPorDefecto() {
    const conf = await get(`SELECT id FROM configuracion WHERE id = 1`);
    if (!conf) await run(`INSERT INTO configuracion (id) VALUES (1)`);
}

async function inicializarTallerInterno() {
    try {
        // 1. Obtener el nombre del taller desde la configuración
        const config = await get(`SELECT nombre_taller FROM configuracion WHERE id = 1`);
        const nombreTaller = (config && config.nombre_taller) ? config.nombre_taller.toUpperCase() : 'TALLER INTERNO';

        // 2. Asegurar Cliente dinámico
        let cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [nombreTaller]);
        if (!cli) {
            await run(`INSERT INTO clientes (nombre) VALUES (?)`, [nombreTaller]);
            cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [nombreTaller]);
        }

        // 3. Asegurar Unidad Interna
        let uni = await get(`SELECT id FROM unidades WHERE patente = 'INT000'`);
        if (!uni) {
            await run(`INSERT INTO unidades (patente, cliente_id, unidad) VALUES ('INT000', ?, 'TALLER INTERNO')`, [cli.id]);
        }

        // 4. Asegurar OT 0000
        let ot = await get(`SELECT ot FROM ordenes WHERE ot = '0000'`);
        if (!ot) {
            let asesor = await get(`SELECT legajo FROM legajos WHERE rol = 'asesor' LIMIT 1`);
            let legajo_asesor = asesor ? asesor.legajo : 'ADMIN';
            if (!asesor) await run(`INSERT OR IGNORE INTO legajos (legajo, nombre, rol) VALUES ('ADMIN', 'Sistema', 'asesor')`);

            await run(`INSERT INTO ordenes (ot, patente, asesor_legajo, fecha_apertura, estado_actual)
                       VALUES ('0000', 'INT000', ?, CURRENT_TIMESTAMP, 'En Proceso')`, [legajo_asesor]);
            console.log('✅ OT 0000 (Trabajos Internos) inicializada correctamente.');
        }
    } catch (error) {
        console.error('❌ Error inicializando OT Interna:', error.message);
    }
}

async function inicializarRolesYPermisos() {
    const permisosBase = [
        // Órdenes de Trabajo
        { clave: 'ot_ver_lista', modulo: 'Órdenes de Trabajo', desc: 'Acceder a la tabla general de OTs.' },
        { clave: 'ot_ver_detalle', modulo: 'Órdenes de Trabajo', desc: 'Ingresar a una OT específica para visualizar su interior.' },
        { clave: 'ot_crear', modulo: 'Órdenes de Trabajo', desc: 'Dar de alta nuevas OTs en el sistema.' },
        { clave: 'ot_editar', modulo: 'Órdenes de Trabajo', desc: 'Modificar la cabecera de la OT y montos.' },
        { clave: 'ot_cambiar_estado', modulo: 'Órdenes de Trabajo', desc: 'Forzar manualmente el estado de la orden.' },
        { clave: 'ot_controlar', modulo: 'Órdenes de Trabajo', desc: 'Ejecutar el Control de Calidad Final.' },
        { clave: 'ot_anular', modulo: 'Órdenes de Trabajo', desc: 'Anular (y reactivar) órdenes de trabajo.' },
        { clave: 'ot_autorizar_descuento', modulo: 'Órdenes de Trabajo', desc: 'Aprobar o rechazar bonificaciones/descuentos cargados sobre una OT.' },
        // Tareas y Tiempos
        { clave: 'tarea_ver_propias', modulo: 'Tareas Operativas', desc: 'Ver exclusivamente las tareas asignadas a uno mismo.' },
        { clave: 'tarea_operar', modulo: 'Tareas Operativas', desc: 'Iniciar, pausar y finalizar tareas.' },
        { clave: 'tarea_gestionar_todas', modulo: 'Tareas Operativas', desc: 'Crear, asignar y eliminar cualquier tarea.' },
        { clave: 'tiempo_editar_manual', modulo: 'Tareas Operativas', desc: 'Corregir las horas de inicio y fin de una actividad.' },
        // Agenda
        { clave: 'agenda_ver', modulo: 'Agenda', desc: 'Consultar listado de clientes y vehículos.' },
        { clave: 'agenda_gestionar', modulo: 'Agenda', desc: 'Crear y editar clientes y vehículos.' },
        { clave: 'agenda_importar', modulo: 'Agenda', desc: 'Importar clientes y unidades desde planillas Excel y aprobar los cambios.' },
        // Informes
        { clave: 'informe_financiero', modulo: 'Informes', desc: 'Acceso a métricas de dinero y facturación.' },
        { clave: 'informe_operativo', modulo: 'Informes', desc: 'Acceso a métricas de RRHH y eficacia.' },
        { clave: 'informe_taller', modulo: 'Informes', desc: 'Acceso a volumetría y cuellos de botella.' },
        { clave: 'informe_nps', modulo: 'Informes', desc: 'Generar la planilla quincenal de NPS (datos de contacto de clientes).' },
        // Personal
        { clave: 'legajo_ver', modulo: 'Personal', desc: 'Ver el listado del personal registrado.' },
        { clave: 'legajo_gestionar', modulo: 'Personal', desc: 'Crear altas/bajas de mecánicos y subir firmas.' },
        { clave: 'ausencia_justificar', modulo: 'Personal', desc: 'Cargar excepciones (Francos, Vacaciones).' },
        // Administración
        { clave: 'usuario_gestionar', modulo: 'Administración', desc: 'Aprobar solicitudes de cuentas y vincular legajos.' },
        { clave: 'rol_gestionar', modulo: 'Administración', desc: 'Crear nuevos perfiles y asignar permisos.' },
        { clave: 'turno_ver', modulo: 'Turnos', desc: 'Ver la agenda de turnos y la capacidad del taller.' },
        { clave: 'turno_gestionar', modulo: 'Turnos', desc: 'Programar, reprogramar, cancelar y confirmar turnos; generar la OT desde un turno.' },
        { clave: 'ot_documento_subir', modulo: 'Órdenes de Trabajo', desc: 'Subir presupuestos y PDFs al legajo digital de una OT y registrar su estado y monto.' },
        { clave: 'ot_foto_subir', modulo: 'Órdenes de Trabajo', desc: 'Sacar y subir fotos al legajo de una OT (pensado para los mecánicos, desde el celular) y verlas. No da acceso a presupuestos ni a otros documentos.' },
        { clave: 'ot_documento_borrar', modulo: 'Órdenes de Trabajo', desc: 'Dar de baja un documento del legajo digital (queda registrado quién y por qué).' },
        { clave: 'repuesto_ver', modulo: 'Repuestos', desc: 'Ver el catálogo de repuestos y el stock disponible.' },
        { clave: 'repuesto_gestionar', modulo: 'Repuestos', desc: 'Crear/editar piezas del catálogo, ingresar mercadería y ajustar el inventario.' },
        { clave: 'repuesto_cargar', modulo: 'Repuestos', desc: 'Dar de alta una pieza en el catálogo desde el buscador cuando todavía no está (el catálogo se arma de a poco).' },
        { clave: 'repuesto_solicitar', modulo: 'Repuestos', desc: 'Pedir repuestos para una OT (asesor de servicio / jefe de taller). No descuenta stock hasta que repuestos confirma.' },
        { clave: 'repuesto_confirmar', modulo: 'Repuestos', desc: 'Entregar o rechazar los pedidos de repuestos de las OT (descuenta el stock) y anular entregas.' },
        // CRM de posventa
        { clave: 'crm_ver', modulo: 'CRM', desc: 'Ver el calendario de llamadas, el NPS, los reclamos y los retrabajos.' },
        { clave: 'crm_gestionar', modulo: 'CRM', desc: 'Registrar llamadas, cargar encuestas, reclamos y completar los retrabajos.' },
        { clave: 'crm_ver_todos', modulo: 'CRM', desc: 'Ver la producción de otros asesores (turnos, presupuestos, llamadas) y elegir de quién.' },
        // Cumplimiento (Fase 1: identidad y auditoría)
        { clave: 'auditoria_ver', modulo: 'Cumplimiento', desc: 'Ver la bitácora de cambios y el historial de cada orden de trabajo.' },
        { clave: 'auditoria_verificar', modulo: 'Cumplimiento', desc: 'Verificar que la bitácora no fue alterada y descargar las anclas diarias.' },
        { clave: 'os_sellar', modulo: 'Cumplimiento', desc: 'Sellar una orden de trabajo (jefe de taller): después de sellada solo se modifica con una habilitación.' },
        { clave: 'os_habilitar_a', modulo: 'Cumplimiento', desc: 'Aprobar la habilitación de modificar una OT sellada, como jefe de taller (primera persona).' },
        { clave: 'os_habilitar_b', modulo: 'Cumplimiento', desc: 'Aprobar la habilitación de modificar una OT sellada, como asesor de servicio o gerente (segunda persona).' },
        // Tablero de procesos
        { clave: 'tablero_ver', modulo: 'Tablero de procesos', desc: 'Ver el tablero de procesos (del turno a la entrega) y sus vistas de repuestos y facturas.' },
        { clave: 'tablero_gestionar', modulo: 'Tablero de procesos', desc: 'Marcar el diagnóstico como hecho y entregar las unidades que están listas.' },
        { clave: 'factura_cargar', modulo: 'Tablero de procesos', desc: 'Cargar el número de factura de una OT controlada y marcar si el cliente es cuenta corriente.' },
        // Finanzas y facturación
        { clave: 'finanzas_ver', modulo: 'Finanzas', desc: 'Ver comprobantes, cobranzas, cuentas corrientes y deudores.' },
        { clave: 'mostrador_vender', modulo: 'Finanzas', desc: 'Vender repuestos por mostrador (sin OT) y anular esas ventas.' },
        { clave: 'finanzas_gestionar', modulo: 'Finanzas', desc: 'Crear y emitir comprobantes (facturas, notas, comprobantes X) y anularlos.' },
        { clave: 'finanzas_cobrar', modulo: 'Finanzas', desc: 'Registrar cobranzas (recibos) y anularlas.' },
        { clave: 'finanzas_bloquear', modulo: 'Finanzas', desc: 'Bloquear o desbloquear clientes por deuda, y atender a un cliente bloqueado.' },
        { clave: 'finanzas_configurar', modulo: 'Finanzas', desc: 'Cambiar la configuración de Facturación y Finanzas (emisor, puntos de venta, IVA, plazos, ARCA).' },
        { clave: 'compras_gestionar', modulo: 'Finanzas', desc: 'Cargar y anular comprobantes de compra (proveedores) y registrar pagos.' },
        { clave: 'compras_pagar', modulo: 'Finanzas', desc: 'Registrar órdenes de pago a proveedores y anularlas.' },
        { clave: 'tesoreria_ver', modulo: 'Finanzas', desc: 'Ver cajas, bancos, movimientos, arqueos, extractos y cheques.' },
        { clave: 'tesoreria_gestionar', modulo: 'Finanzas', desc: 'Registrar movimientos de caja y banco, arqueos, conciliar extractos y manejar cheques.' },
        { clave: 'contabilidad_ver', modulo: 'Contabilidad', desc: 'Ver el plan de cuentas, el libro diario, el mayor, el balance, el Libro IVA y el cierre mensual.' },
        { clave: 'contabilidad_gestionar', modulo: 'Contabilidad', desc: 'Editar el plan de cuentas, cargar asientos manuales y cerrar o reabrir períodos.' },
        // Firma del cliente
        { clave: 'firma_solicitar', modulo: 'Firma del cliente', desc: 'Pedir la firma del cliente en la pantalla de firma y ver su estado en la OT.' },
        { clave: 'firma_pantalla', modulo: 'Firma del cliente', desc: 'Usar la pantalla de firma (equipo del mostrador o tablet donde firma el cliente).' },
        { clave: 'firma_omitir', modulo: 'Firma del cliente', desc: 'Registrar que una OT sigue sin la firma del cliente, con el motivo.' },
        // SRT (tiempos de reparación)
        { clave: 'srt_ver', modulo: 'SRT', desc: 'Buscar operaciones SRT por código o palabra clave.' },
        { clave: 'srt_cargar', modulo: 'SRT', desc: 'Dar de alta una operación SRT desde el buscador cuando todavía no está en el catálogo.' },
        { clave: 'srt_gestionar', modulo: 'SRT', desc: 'Editar y desactivar operaciones SRT e importarlas en bloque.' }
    ];

    try {
        // 1. Inyectar todos los permisos asegurando que existan
        for (const p of permisosBase) {
            await run(`INSERT OR IGNORE INTO permisos (clave, modulo, descripcion) VALUES (?, ?, ?)`, [p.clave, p.modulo, p.desc]);
        }

        // 2. Asegurar que exista el Rol "Administrador" (es_sistema = 1)
        let adminRol = await get(`SELECT id FROM roles WHERE nombre = 'Administrador'`);
        if (!adminRol) {
            const nuevoId = crypto.randomUUID();
            await run(`INSERT INTO roles (id, nombre, es_sistema) VALUES (?, 'Administrador', 1)`, [nuevoId]);
            adminRol = { id: nuevoId };
        }

        // 3. Asignar TODOS los permisos al rol Administrador
        for (const p of permisosBase) {
            await run(`INSERT OR IGNORE INTO rol_permisos (rol_id, permiso_clave) VALUES (?, ?)`, [adminRol.id, p.clave]);
        }

        // 4. Migrar el usuario Admin por defecto para que use este nuevo rol
        await run(`UPDATE usuarios SET rol_id = ? WHERE rol = 'admin' OR email = 'admin@ivemar.com'`, [adminRol.id]);

        console.log('🛡️ Permisos y roles base inicializados correctamente.');
    } catch (error) {
        console.error('❌ Error inicializando permisos:', error.message);
    }
}

async function ejecutarSeed() {
    await inicializarConfiguracionPorDefecto();
    await inicializarTallerInterno();
    await inicializarRolesYPermisos();
}

module.exports = { ejecutarSeed, inicializarTallerInterno, inicializarRolesYPermisos, inicializarConfiguracionPorDefecto };
