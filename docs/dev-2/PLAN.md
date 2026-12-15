# Plan por fases

Cada fase se entrega por separado, con sus pruebas, y se puede usar sin esperar a la siguiente. Nada se activa
hasta que se enciende el modo de cumplimiento (ver `CONTRATO.md` §9). No hay fecha límite: se prioriza hacerlo bien.

**Meta de largo plazo:** reemplazar a Octosis y ofrecer GITaller a la red IVECO después de, como mínimo, 6 meses de
uso sin errores y una auditoría. **Hoy estamos en la Etapa A**: GITaller complementa a Octosis.

## Fase 0 · Preparación
- Se abre `dev-2` desde `dev`.
- El PC con Windows que hace de servidor queda preparado: backend como servicio, HTTPS, copias (ver «Infraestructura»).
- Entorno de pruebas con una **copia de la base real** (nunca se prueba sobre producción).

**Listo cuando:** la rama existe, el servidor de pruebas corre, hay una copia verificada y restaurada al menos una vez.

## Fase R · Repuestos en `dev` (no es parte de `dev-2`)
La rama `repuestos` está varias versiones atrás de `dev` y tiene un error que impide ingresar stock (ver `REPUESTOS.md`).
Se incorpora **portándola** a `dev` actual, como un parche normal de `dev`, antes de la Fase 5:
- Catálogo, ingresos con lotes y kardex, y cargo de piezas a la OT con descuento de stock (FIFO), adaptados a la estructura actual.
- Corrección del error de la restricción y migración para quien ya hubiera corrido la 013 vieja.
- Anulación de un cargo mediante un **contra-asiento** (nunca borrado), y quien carga queda identificado (sin el "ADMIN" por defecto).
- Pantallas rehechas con el diseño actual. Tests propios (la rama no tiene).

**Antes de arrancar hay que decidir** qué pasa con `monto_repuestos` de la OT, que hoy se escribe a mano y, con los cargos, pasaría a calcularse.

## Fase 1 · Identidad y auditoría (la base de todo)
- Usuario y contraseña propios para cada técnico; el servidor toma la identidad de la sesión, **no** del legajo que manda la pantalla.
- Acceso desde el celular (pantalla adaptada, HTTPS en la red local) y modo **kiosco táctil** con bloqueo por inactividad.
- Bitácora de solo agregado con cadena de hashes, anclas diarias y verificación.
- Modelo de revisiones con **causa obligatoria** (la OT se puede modificar, con rastro). Sellado por el jefe de taller y **habilitación de
  modificación con dos personas distintas** (jefe de taller + asesor de servicio o gerente), de un solo uso y con vencimiento.
- **Bajas lógicas** en lugar de borrados físicos de tareas, tiempos, legajos y unidades.
- Vista de historial: lista de cambios por OT con antes y después.

**Listo cuando:** ningún dato auditable se puede borrar ni cambiar sin dejar rastro; un técnico no puede cargar tiempos a nombre de otro;
la verificación de la cadena detecta una alteración inducida en una copia de prueba.

## Fase 2 · OT extendida y Orden de Cierre (Etapa A)
- Datos extendidos de la OT: tipo de servicio, prioridad automática, retorno, contrato, preorden, reclamo del cliente, constancia de
  campañas, horas motor, costo estimado, hora prometida y reprogramada.
- Líneas de operación con SRT y UT; piezas con NP; datos de unidad (VAN, vendedor, fecha de entrega, fin de garantía).
- **Orden de Cierre** imprimible en A4: tiempos de taller por técnico contra la referencia (1 UT = 6 min), piezas, control de calidad,
  entrega, historial de revisiones, sello y QR.
- Registro de cada impresión (copia n.°, usuario, hash).

**Listo cuando:** una OT real se cierra, se imprime la Orden de Cierre y todos sus datos coinciden con los registros de los técnicos.

## Fase 3 · Garantías
- Bloque de garantía: cuenta, códigos, autorización previa (con alertas por umbral), pieza causante, marca R con fecha y usuario.
- **Ficha de reclamo** ordenada como se carga en MY B&ST, para acelerar la carga manual.
- Alertas de plazos y del legajo digital (checklist de respaldo).
- Anexo de garantía imprimible.

**Listo cuando:** una garantía real se carga en MY B&ST copiando desde la ficha, sin buscar datos en otro lado.

## Fase 4 · OT de ingreso impresa (Etapa B)
- GITaller imprime la OT de ingreso (original para firma + dorso) para los tipos de servicio que se acuerden, empezando por garantías.
- Numeración validada contra la de Octosis para que no haya dos OT con el mismo número.
- Firma en tinta; la firma digital queda para la Fase 6.

**Antes de arrancar:** decidir con IVECO/auditoría qué sistema es "el original" de cada tipo de OT durante la convivencia.

## Fase 5 · Piezas retiradas y repuestos
- El NP de la OT sale de los cargos del módulo de repuestos (`ot_cargos`); `dev-2` agrega solo la marca de pieza causante y los datos de
  la pieza retirada (`garantia_piezas`).
- Sala de garantía: ubicación, etiqueta y plazos de las piezas retiradas (conservación, envío, descarte).
- Trazabilidad de la pieza causante desde la OT hasta el envío.

## Fase 6 · Firma digital y aplicación móvil
- Tableta o dispositivo de firma: la firma se guarda con fecha, hora, hash y usuario.
- APK que se conecta al servidor de la red y muestra **solo la vista del usuario conectado**.

## Fase 7 · Salida de Octosis y homologación
- Período de convivencia con ambos sistemas (mínimo 6 meses sin errores) y auditoría simulada previa.
- Homologación formal como DMS por una empresa externa especializada. Tiene costo y calendario propios.
- Decisión, aparte y bien planificada, sobre **facturación electrónica y cuentas corrientes** (hoy fuera de alcance).

## Funciones de `dev` (no son cumplimiento) que se apoyan en estos datos
- **Planificador de servicios:** con el historial de km u horas motor de cada unidad, estima cuándo toca cada servicio y arma una
  lista de turnos para ofrecer a los clientes. Necesita fecha de entrega, horas motor y la tabla de intervalos por modelo.
- Cálculo automático del estado de garantía de la unidad a partir de la fecha de entrega.

## Infraestructura (decisiones propuestas)

| Tema | Propuesta |
|---|---|
| Servidor | El **PC con Windows** que ya funciona como servidor, prendido siempre y con **UPS**. El backend corre como **servicio de Windows** (no depende de que la ventana de la app esté abierta) y Windows Update no debe reiniciarlo en horario de trabajo. |
| Acceso | Teléfonos y PC táctil por el Wi-Fi o la red del taller. Conviene una red separada de la de las oficinas. |
| HTTPS | Necesario para celulares. Propuesta por defecto: Caddy para Windows con autoridad certificadora local, y su certificado raíz instalado en cada teléfono. Alternativa: dominio propio con certificado emitido por DNS (el servidor **no** queda expuesto a Internet). |
| Ubuntu en Google Cloud | Solo para pruebas con **datos de ejemplo**. Nunca datos reales: el taller no usa la nube. |
| Copias | Cada noche a otra PC de la red (tarea programada) y una vez por semana al pendrive de 32 GB, **cifradas**. Nunca a la nube. |
| Pruebas de restauración | Una por mes: se restaura una copia en otro equipo y se verifica la cadena de hashes. |
| Anclas | El hash de cierre de cada día se guarda en el pendrive y en la otra PC. Sirve para demostrar que la bitácora no se reescribió. |
| Reloj | El servidor sincroniza la hora (NTP). **La hora válida es la del servidor**, nunca la del teléfono. |
| Contraseñas | Con hash (bcrypt), bloqueo por intentos fallidos, cierre de sesión por inactividad en el kiosco. |

## Riesgos y cómo se manejan

| Riesgo | Manejo |
|---|---|
| Alcance de "reemplazar todo" | Se hace por módulos; facturación y cuentas corrientes se planifican aparte. |
| Doble carga con Octosis (errores de tipeo del N.° de OT) | Validación de formato y de duplicados; reporte de diferencias entre ambos sistemas. |
| Dos versiones de la misma OT | Etapa A: Octosis emite la de ingreso, GITaller el cierre. Etapa B solo para tipos acordados. |
| Manual ambiguo | Cada requisito interpretado se marca como tal y se consulta con IVECO antes de construir encima. |
| Adopción por los técnicos | Kiosco táctil y celular simples; capacitación corta; primero un grupo piloto. |
| Rama `repuestos` desactualizada | Se porta a `dev` actual (Fase R) en lugar de fusionarla. |
| Titularidad del software | Si el desarrollo se hizo dentro del concesionario, conviene aclarar por escrito quién es el titular antes de venderlo. |
| "6 meses sin errores" | Definir por escrito qué es un error crítico y llevar un registro de incidentes. |

## Decisiones pendientes
1. Qué pasa con `monto_repuestos` cuando se incorporen los cargos de repuestos (Fase R).
2. Nivel de rigor por tipo de servicio y cuenta de garantía de cada uno.
3. Método de HTTPS (por defecto, Caddy con autoridad local).
4. Vigencia de una habilitación de modificación y nombres de los roles aprobadores en el panel de permisos.
5. Política de contraseñas y de bloqueo del kiosco.
