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
| A facturar | Controlada y sin factura ni cuenta corriente (**alerta roja**: sin factura no se entrega), o con factura pero con pendientes. |
| Listo para la entrega | Controlada y (con N.º de factura **o** cliente con cuenta corriente), sin pendientes. **Entregar** la saca del tablero. |

### Facturación (flujo vigente)

Mecánico termina todo → **controlar** → ¿cliente con cuenta corriente (C/C)?
* **Sí**: queda lista para entregar; se factura después (sigue en Facturación hasta que se cargue la factura).
* **No**: pasa a *A facturar* con alerta; **sin factura no se entrega**. Facturada → entregada.

* Los importes de una OT finalizada **ya no se editan** desde la edición de la OT (se ignoran en `PUT /api/ordenes/:ot`): solo desde Facturación.
* En la vista de taller (listas de OT) las OT controladas muestran **Facturar** y abren ahí mismo el modal (C/C, importes, factura, entrega). Ya no hay columna "Facturación / Falta cargar".
* Facturación (para quien no está en el taller) es una tabla simple: filas rojas = hay que facturar ya; el menú muestra un punto rojo con el número.
* Las OT sin controlar también figuran (azul, "Falta controlar"), para que no "desaparezcan".
* Endpoints: `GET /api/tablero/facturas` (ahora también `tablero_ver`), `GET /api/tablero/facturas/resumen`, `GET /api/tablero/facturas/:ot`, `POST /api/tablero/facturas/:ot/entregar`; `POST /api/tablero/facturas/:ot` y `PUT /api/tablero/clientes/:id/cuenta-corriente` siguen igual.

En el menú lateral (Taller) hay accesos directos a **Check de repuestos** y **Facturación**, que abren esas vistas del tablero.

Sale del tablero: turno cancelado o sin asistencia, OT anulada, OT entregada, turno vencido hace más de 3 días sin OT.
Las OT finalizadas antes de esta versión se consideran entregadas (el tablero arranca con lo que está en curso).

## Quién hace qué
* Turno: asesor (`turno_gestionar`); tilde **Lleva diagnóstico** (destildar en un servicio ligero).
* Cargar repuestos del turno (texto + cantidad): `turno_gestionar` o `repuesto_solicitar`. Con el correo activo se manda el pedido.
* Check de repuestos (Sí / No): `repuesto_confirmar`.
* Diagnóstico hecho y Entregar: `tablero_gestionar`. Ver: `tablero_ver`.
* N.º de factura y cuenta corriente (C/C) del cliente: `factura_cargar`.

## Indicadores
Pestaña **Indicadores** (menú Taller → *Indicadores de procesos*). Salen del historial del tablero, con período a elección (7, 30, 90 días o fechas) y exportación a Excel o PDF.
Tiempos por etapa (repuestos, diagnóstico, espera, proceso, control, facturación, entrega), pausas por motivo, del turno a la entrega (general y por tipo),
dónde se acumula el trabajo ahora, ingresos y entregas por semana, confirmación de repuestos, retrocesos y quién mueve el tablero.
Los tiempos son corridos (reloj) y cuentan solo las etapas ya terminadas en el período.
La **rueda** (botón *Indicadores*) activa o desactiva cada uno; es una preferencia por usuario y lo desactivado no se calcula.

## Auditoría
`tablero_movimientos` guarda cada paso de cada tarjeta: fecha y hora, etapa de → a, quién, si fue automático o manual y la causa.
La base rechaza modificar o borrar esas filas. Además, cada acción pasa por la bitácora general (Cumplimiento → Auditoría).

## Correo de pedido de repuestos
Configuración → *Pedido de repuestos por correo* (SMTP, destinatario, desactivable). La contraseña se guarda aparte y nunca sale por la API.
Hace falta `npm install` en `gitaller-backend` (dependencia nueva: nodemailer) antes de compilar el .exe.
