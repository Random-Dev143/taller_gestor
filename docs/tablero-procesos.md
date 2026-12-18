# Tablero de procesos

Del turno a la entrega, en una sola pantalla (menú **Taller → Tablero de procesos**). Es semi automático: **las tarjetas no se arrastran**;
la etapa sale de los datos y cambia sola cuando una persona hace algo (carga un repuesto, tilda un check, marca el diagnóstico,
comienza una tarea, controla la OT, carga la factura, entrega).

## Etapas
| Etapa | Cuándo entra la tarjeta |
|---|---|
| Turnos / N-3 / N-2 / N-1 / Turno hoy | Turno sin OT. Según los **días hábiles** que faltan (domingos y feriados no cuentan; el sábado según Configuración). |
| Repuestos · pre-pull | Hay repuestos cargados al turno que Repuestos todavía no confirmó (check "Sí"). |
| Diagnóstico | El turno "lleva diagnóstico" y, llegado el día, no se marcó como hecho. Si después del diagnóstico se cargan repuestos, vuelve a Repuestos. |
| En espera | Existe la OT, el pre-pull está confirmado y nadie empezó. |
| En proceso | Un mecánico comenzó una tarea. |
| Pausado | Aceptación de presupuesto, trabajos de terceros, espera de repuestos (las esperas de la OT) o pausa del mecánico. |
| A controlar | Todas las tareas terminadas, sin esperas ni repuestos pendientes. |
| A facturar | Controlada (o con factura pero con pendientes). |
| Listo para la entrega | Con N.º de factura y sin pendientes. **Entregar** la saca del tablero. |

Sale del tablero: turno cancelado o sin asistencia, OT anulada, OT entregada, turno vencido hace más de 3 días sin OT.
Las OT finalizadas antes de esta versión se consideran entregadas (el tablero arranca con lo que está en curso).

## Quién hace qué
* Turno: asesor (`turno_gestionar`); tilde **Lleva diagnóstico** (destildar en un servicio ligero).
* Cargar repuestos del turno (texto + cantidad): `turno_gestionar` o `repuesto_solicitar`. Con el correo activo se manda el pedido.
* Check de repuestos (Sí / No): `repuesto_confirmar`.
* Diagnóstico hecho y Entregar: `tablero_gestionar`. Ver: `tablero_ver`.
* N.º de factura y cuenta corriente (C/C) del cliente: `factura_cargar`.

## Auditoría
`tablero_movimientos` guarda cada paso de cada tarjeta: fecha y hora, etapa de → a, quién, si fue automático o manual y la causa.
La base rechaza modificar o borrar esas filas. Además, cada acción pasa por la bitácora general (Cumplimiento → Auditoría).

## Correo de pedido de repuestos
Configuración → *Pedido de repuestos por correo* (SMTP, destinatario, desactivable). La contraseña se guarda aparte y nunca sale por la API.
Hace falta `npm install` en `gitaller-backend` (dependencia nueva: nodemailer) antes de compilar el .exe.
