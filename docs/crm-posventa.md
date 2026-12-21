# CRM de posventa (0.1.14 y 0.1.15)

Todo vive en `gitaller-backend/modules/crm/` y se ve en **Posventa** (`/posventa`). Permisos: `crm_ver`, `crm_gestionar`, `crm_ver_todos`.

## Un solo motor de llamadas: `seguimientos`
Cada seguimiento es "llamar a alguien un día por un motivo". Tipos: `servicio`, `pdi`, `presupuesto`, `encuesta` (e `inactivo`, ver 0.1.15).
La generación es idempotente (`clave` única) y perezosa: se sincroniza al abrir la pantalla, como mucho una vez por minuto.
Si la unidad ya tiene turno u OT abierta, la llamada sale de la lista; si el turno se cae, vuelve.

## Próximo servicio
Último servicio = el más reciente entre la ficha de la unidad, una OT con tipo de servicio periódico (M0…M12 / pre-entrega), una OT con una operación SRT marcada "es servicio" y, en el historial, una tarea que diga servicio / mantenimiento / pre entrega / PDI.
Vence por lo primero que llegue: meses (por defecto 12), km o horas de motor (con el ritmo de uso que sale del historial de OT). La llamada se agenda 7 días antes (configurable).
Los intervalos son **por unidad** (ficha de la unidad → "Servicio de la unidad"), no por modelo.

## Pre-entrega / garantía
Una OT con tipo de servicio "Pre-entrega" deja `unidades.fecha_entrega`; la de "cargo fábrica" además `inicio_garantia`. Las unidades viejas se completan buscando "pre entrega" o "PDI" en el historial (`fecha_entrega_origen = 'historial'`).

## Encuestas y NPS
Toda OT controlada genera una encuesta para el día hábil siguiente (sin domingos ni feriados; el sábado según Configuración). NPS clásico = % promotores (9–10) − % detractores (1–6); objetivo configurable (85 por defecto). Es independiente de la planilla NPS del fabricante.

**Tres preguntas, una tarjeta cada una** (nota de 1 a 10; al elegirla pasa a la siguiente): recomendaría la marca, la unidad y el concesionario. Si una nota es de detractor (1 a 6) la tarjeta pide el comentario antes de seguir. **El NPS interno usa solo la nota del concesionario.** Los paneles de posventa y gerencia muestran marca, unidad y concesionario por separado (NPS y nota media) y el promedio de las tres. Las respuestas anteriores, de una sola nota, cuentan como concesionario y no entran en el desglose.

## Clientes inactivos (0.1.15)
Un cliente es inactivo si su última visita fue hace más de N meses (por defecto 12) y en el año anterior a esa última visita vino al menos M veces (por defecto 3). Los dos valores se configuran en Configuración → Posventa. Se mide por unidad de negocio: *taller* (cada OT es una visita) y *repuestos* (cada OT con repuestos facturados). Quien ya tiene turno u OT abierta no figura.
Pestaña **Clientes inactivos**: ordenados por lo que facturaban, con botón "Llamar" que crea el seguimiento `inactivo` (idempotente). Los que cruzan el umbral recién entran solos al calendario de llamadas (una vez por hora, tope 50 por corrida); si el cliente vuelve, la llamada se cierra con "Volvió a venir".

## Tableros (0.1.15)
`/tableros` (menú Análisis). **Gerencia general** (permiso `informe_financiero`): facturación contra mes anterior y mismo mes del año pasado, mix, ticket promedio, ocupación, servicios en plazo, NPS, retrabajos, turnos, presupuestos, garantía, clientes perdidos y posventa. **Repuestos** (`informe_financiero`, `repuesto_ver` o `repuesto_gestionar`): repuestos facturados, piezas más usadas, pedidos sin confirmar, demora de entrega, OT esperando repuestos y stock bajo.
En Inicio, quien tiene permisos de posventa ve llamadas del día, NPS de los últimos 30 días y reclamos abiertos.

## Contrato con dev-2
Migración `028_crm_seguimientos.js` (serie dev). Agrega `ordenes.tipo_servicio` y `ordenes.horas_motor` (dev-2 los lee, no los altera); el resto son tablas satélite con índices.

Migraciones 0.1.15: `029_crm_inactivos.js` (umbrales + índices) y `030_seguridad.js` (`login_intentos`, `seguridad_eventos`, `configuracion.backup_cifrado`). Siguen sin tocar tablas de dev-2.

## Encuestas: descartar y llamadas sin respuesta
* **Descartar:** botón *Descartar…* en la llamada de la encuesta. Se elige una de las causas del NPS automático (Anulada, Interna, Otra marca, Pre entrega, Saneamientos, Seguros, Empresa propia, Usados, Otros); el sistema sugiere la que corresponde según la OT. «Otros» exige detalle. La encuesta queda cerrada, con la causa en el historial, y **no cuenta para la cobertura**.
* **No atiende:** se vuelve a llamar el **próximo día hábil** (sin domingos ni feriados; sábado según Configuración). La **3.ª llamada es la última**: la encuesta se cierra como «No atendió (3 llamadas)».
* El resumen del NPS muestra cuántas se descartaron (por causa) y cuántos clientes no atendieron.
* **Otra marca:** si hay encuestas pendientes de OT marcadas como unidad de otra marca, la pestaña Llamadas muestra un aviso con **Descartarlas…** (con confirmación). Se descartan todas juntas con la causa «Otra marca».
