# Varios tipos de servicio por OT, estadísticas de motivos y optimización

Versión 0.2.4 (parche abierto). Migraciones **041** y **042**.

## Varios tipos de servicio por OT
- Una OT puede tener varios tipos (p. ej. *Servicio M1 + Reparación cargo cliente*). Tabla `ot_tipos_servicio (ot, tipo, orden)`, PK `(ot, tipo)`, índice `(tipo, ot)`. No se toca `ordenes`.
- `ordenes.tipo_servicio` queda como **tipo principal** (el primero elegido) para no romper lo que ya lo lee. La migración copia lo ya cargado.
- API: `POST/PUT /api/ordenes` y `POST /api/turnos/:id/generar-ot` aceptan `tipos_servicio` (arreglo). El viejo `tipo_servicio` (texto) sigue funcionando. Un tipo inválido responde 400. `GET /api/ordenes/:ot` devuelve `tipos_servicio`.
- **Próximo service:** cualquier tipo periódico (Servicio M0–M12, pre-entrega) de la OT la cuenta como servicio, aunque tenga además una reparación. Código: `modules/crm/proximo-servicio.service.js`.
- Frontend: `SelectorTiposServicio.vue` (botones por categoría) en Nueva OT, Editar OT y Generar OT desde turno.

## Informes → Motivos y tareas (`GET /api/informes/mensual/motivos`)
Permiso `informe_operativo`. Parámetros `mes` o `desde/hasta` (máximo 10 años (3.660 días), 400 si se pasa; los períodos de más de un año se guardan 15 min en caché y el recorrido cede el turno al servidor cada 4.000 OT) y `fresco=1` para saltar el caché.
- Motivo principal por OT (retrabajo → garantía → tipo), por tipo (con horas y días promedio), combinaciones, servicio + reparación, con turno / mostrador, garantías, retrabajos.
- Tareas: por clase, por grupo y operación del catálogo (SRT), y tareas escritas a mano más repetidas.
- Modelos, kilometraje al ingreso, clientes y unidades que más vuelven, evolución de 6 meses.
- Calidad del dato: % de OT sin tipo cargado ("Sin clasificar").

Costo (`services/informes/motivos.js`): una lectura por OT del período + una por sus tipos, tareas agrupadas en SQL con LIMIT, agregación en memoria, caché de 2 minutos.

## Mediciones (base sintética: 30.000 OT, 105.000 tareas, 32 MB; PC de desarrollo)
| Qué | Antes | Ahora |
|---|---|---|
| Motivos y tareas, 1 mes | — | ~100 ms (caché: 0 ms) |
| Motivos y tareas, 12 meses | — | ~500 ms |
| Próximo servicio de **una** unidad | ~1.400 ms | ~25 ms (resultado idéntico) |
| `/api/sala` (se pide cada 30 s) | 9,6 MB, 430 ms | solo OT abiertas y cerradas de los últimos 2 días |
| `/api/crm/resumen` (cada 60 s por usuario) | recalculaba la flota cada minuto (2 s) | solo si hay cambios (ver más abajo) |

Otras mejoras aplicadas: índice `idx_turnos_ot` (`turnos.ot` no tenía índice y se consulta en muchos listados).

## Recalcular solo cuando hace falta y avisar cuando hay algo nuevo (migración 042)
- **Contadores por tema** en la tabla `cambios` (`ot`, `turnos`, `repuestos`, `servicios`, `crm`), mantenidos por **triggers de SQLite** sobre las tablas que influyen. Un trigger ve todo cambio (API, cron, importaciones), no solo los que pasan por una ruta. Costo medido: no se distingue en 20.000 altas.
- `GET /api/cambios` (cualquier usuario con sesión): devuelve los contadores (~100 bytes).
- **CRM / próximo servicio:** antes recalculaba toda la flota cada minuto (lo disparaba el menú). Ahora solo si cambió `servicios` o `turnos`, cambió el día, o pasaron 15 min (red de seguridad). En horas de mucho movimiento, como máximo un recálculo cada 30 s (si cambió algo en el medio queda programado uno diferido). `?forzar=1` sigue forzándolo.
- **Tablero:** ya se ponía al día tras cada cambio y cada 10 min, pero además recalculaba en cada lectura. Ahora la lectura reutiliza la última pasada si no cambió `ot`/`turnos`/`repuestos` ni el día (red de seguridad: 10 min). Además la sincronización lee solo las tarjetas abiertas (y, por clave, las cerradas que se reabren) en vez de todo el historial.
- **Pantallas** (`composables/useCambios.js`): un único consultor compartido (avisos en vivo por SSE, con respaldo de consulta cada 10 s) y avisa solo a quien le interesa el tema. Se pausa con la pestaña oculta y consulta enseguida al volver. Inicio, Menú, Vista general, Tablero de procesos, Repuestos y Mecánico dejaron de pedir por reloj. La sala de espera (pública) conserva su pedido cada 30 s, que ahora es liviano.
- Medido (base de 30.000 OT, ~200 abiertas): tablero 225 ms la primera vez y ~5 ms después; CRM 2 s solo ante un cambio y ~7 ms el resto. En el navegador: la pantalla del tablero hace 2 consultas mínimas cada ~24 s en vez del tablero y tres contadores por minuto, y refresca una vez cuando se crea una OT.

## Sobre el historial del tablero
`tablero_tarjetas` + `tablero_movimientos` no duplican datos de otras tablas: guardan **en qué etapa estuvo cada OT y cuándo** (los tiempos entre etapas), que no está en ningún otro lado. Es de solo agregado y crece ~10 filas por OT (≈1 KB). Con 10.000 OT al año son ~12 MB: no es un problema de espacio, lo era la lectura completa (corregida arriba).

## Avisos en vivo en lugar de consultar por reloj (SSE)
Una base SQLite es un archivo: **no puede avisarle a un navegador**, ni con triggers. Los triggers (042) solo suben contadores dentro de la base; quien avisa es el servidor.
- `GET /api/cambios/stream` (con sesión; el token va en el header `Authorization`, nunca en la URL): conexión de avisos en vivo (Server-Sent Events). Un **único chequeo compartido** (`services/cambios-stream.js`) lee los 5 contadores y, si alguno subió, lo manda a las pantallas abiertas. Tras cualquier escritura revisa enseguida; además hay un chequeo de respaldo cada 2 s (solo mientras haya alguna pantalla conectada) y un latido cada 25 s. Tope de 150 conexiones; si la sesión vence, el servidor cierra y el navegador vuelve a entrar.
- `GET /api/sala/stream` (público): la sala de espera recibe **solo el contador de OT** (ningún dato), con tope de 30 conexiones y 3 por IP.
- Cliente (`composables/useCambios.js`, `utils/sse.js`): usa `fetch` con streaming. Con el stream abierto no hay consultas por reloj; si no se puede abrir o se corta, vuelve a consultar cada 10 s y reintenta el stream espaciado (15 s, 30 s … hasta 5 min). Con la pestaña oculta cierra el stream; al volver consulta y reabre. La sala vuelve a 30 s si el stream no anda y queda con un respaldo de 5 min si anda.
- Medido en el navegador: con el stream abierto, 1 consulta en 25 s (antes 2–3); al crear una OT desde otro cliente las pantallas se actualizan en menos de 2,5 s; con el stream bloqueado, el respaldo consulta cada 10 s.

## Aplicado en esta versión (antes eran propuestas)
1. **Conexión de solo lectura** (`db/connection.js`: `allLectura`/`getLectura`) para todos los informes y estadísticas (`services/informes/*`). En modo WAL un informe pesado ya no frena a quien carga una OT. Se abre en el primer uso; si no se puede abrir, usa la principal.
2. **Unidades paginadas y buscadas en el servidor**: `GET /api/unidades?q=&pagina=&por_pagina=` pagina **por cliente** (un cliente no se parte entre páginas) y devuelve `{ total, pagina, por_pagina, unidades }`; `por_pagina=0` trae todo lo que coincide (se usa al exportar). Sin parámetros devuelve la lista completa como siempre. La Agenda ya no baja las ~6.000 unidades (2,8 MB): pide 30 clientes por página y espera 300 ms al tipear.
3. **PRAGMAs** al arrancar (`db/migrator.js`): `cache_size` 16 MB, `temp_store=MEMORY` y `synchronous=NORMAL` solo si el modo WAL quedó confirmado. **La base no se corrompe con NORMAL**; ante un corte de luz, en el peor caso se pierden los últimos segundos de cambios confirmados. Para volver al modo más estricto: cambiar `NORMAL` por `FULL` en esa línea.
4. **Mantenimiento fuera de horario** (`services/mantenimiento.js`, migración 044 `mantenimiento_log`): corre desde el cron solo con el taller cerrado según Configuración (apertura/cierre, sábados; domingos siempre cerrado) y a lo sumo una vez por día. Diario: `PRAGMA optimize`. Cada 7 días: `quick_check` (por la conexión de lectura) + `ANALYZE`. Cada 30 días: `VACUUM`, solo si hay ≥25 % y ≥20 MB de espacio libre. El checkpoint del WAL (cada 3 min) y el backup (almuerzo/cierre) ya existían. Se conservan las últimas 200 corridas.
5. **Diagnóstico** (Configuración → "Diagnóstico y mantenimiento", requiere `usuario_gestionar`; `GET /api/sistema/diagnostico`): tamaño de la base y del WAL, espacio libre, tablas más grandes (filas y tamaño, con `dbstat` si el SQLite lo trae), resultado del último mantenimiento, memoria del programa y **tiempos por petición** (cantidad, promedio, p95, máximo, tamaño, errores, las más lentas). Las medidas viven solo en memoria, sin querystrings ni datos; se pierden al reiniciar. Botones para ejecutar el mantenimiento a mano y reiniciar la medición.
6. **Claim obligatorio para la garantía**: los importes de garantía de una OT y las compras marcadas "es garantía" exigen que la OT tenga número de claim (los montos salen del claim). Una OT con importes o compras de garantía activas no puede sacarse de su claim. Las validaciones se hacen antes de guardar: no quedan guardados a medias.
7. **Tipo de servicio obligatorio** (Configuración → Órdenes de trabajo, por defecto SÍ): crear o editar una OT exige al menos un tipo. Los tests lo apagan en `globalSetup` (la mayoría crea OT sin tipo) y `tipo-servicio-obligatorio.test.js` lo prueba encendido.

## Propuestas pendientes (no aplicadas)
1. **Compresión** de respuestas (gzip) y caché largo para los archivos con hash de Vite (en una LAN el beneficio es menor).
2. **Retención**: no borrar nada que alimente estadísticas. `estados_historial` y `tiempos_actividad` son chicas y valiosas: se conservan (o, antes de purgar algo, se resumen en tablas mensuales). Lo único candidato son los registros operativos de bajo valor (`login_intentos`, eventos de seguridad con más de 90–180 días). La auditoría encadenada no se toca. Primero mirar los tamaños reales en Diagnóstico y decidir con datos.

## Barra lateral reorganizada y seguimiento de presupuestos (0.2.4)
**Barra lateral** (`components/layout/AppLayout.vue`): ordenada como recorrido del trabajo. Inicio (siempre visible) → **Recepción** (turnos, presupuestos, clientes y unidades) → **Taller** (en taller, tablero de procesos, vista general, finalizadas, tiempos SRT) → **Repuestos** (repuestos, check de repuestos) → **CRM** (llamadas, próximo servicio, PDI, presupuestos pendientes, encuestas por llamar, clientes inactivos, encuestas y NPS, reclamos, retrabajos, mi producción) → **Informes y tableros** (tableros, rendimiento, indicadores de procesos, informe del taller, turnos y presupuestos, motivos y tareas, CSI) → **Administración** (facturación; con cuentas corrientes, proveedores, caja y libros contables apagados, a construir con el módulo de repuestos) → **Sistema** (legajos, auditoría, usuarios, perfiles, configuración).
- Cada categoría se despliega con un clic y **arranca plegada**. La posición abierto/cerrado se guarda en el almacenamiento local, **por usuario** (`utils/menuPlegable.js`), así que sobrevive al cierre de sesión y al apagado de la PC. Una categoría plegada suma los avisos rojos de adentro y se marca con un punto si estás en una de sus pantallas.
- Los accesos directos del CRM abren la lista ya filtrada: el tipo de llamada vive en la dirección (`/posventa?tab=llamadas&tipo=presupuesto`), igual que la pestaña de Informes (`/informes?tab=csi`).
- **La app se muestra como completa**: los módulos que faltan (catálogo de repuestos, stock, compras y pedidos, cuentas corrientes, proveedores, caja, libros contables) aparecen apagados, con un reloj y el aviso «Próximamente», sin enlace. Los de repuestos solo se ven con el módulo de repuestos activo. Para ocultarlos: `MOSTRAR_PROXIMAMENTE = false` en `AppLayout.vue`.
- **CSI separado**: la planilla NPS salió del informe del taller y es su propia pestaña de Informes (permiso `informe_nps`). "Resumen mensual" pasó a llamarse "Informe del taller".

**Seguimiento de presupuestos**: hasta ahora solo generaban la llamada (a las 48 h, configurable) los presupuestos adjuntos al legajo de una OT o turno. Los del módulo **Presupuestos** (numerados, con o sin turno ni OT) no. Ahora, un presupuesto en estado *enviado* y sin respuesta genera la misma llamada en CRM a las N horas del envío (solo la última versión; si la unidad ya tiene turno u OT abierta no hace falta llamar), y se cierra solo cuando el presupuesto se aprueba, se rechaza, se anula o se envía una versión nueva.
