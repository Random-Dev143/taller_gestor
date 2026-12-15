# Definiciones y reglas de negocio confirmadas

Lo que figura como **confirmado** lo dijo el responsable del taller. Lo **interpretado** sale del manual
*Recorrido por la Garantía* (IVECO, Ed. 1, 10-24) y debe validarse con IVECO. Lo **abierto** espera respuesta.

## Glosario

| Término | Significado |
|---|---|
| OT / OS | Orden de trabajo / orden de servicio. El número lo asigna hoy Octosis y se carga a mano en GITaller. |
| Preorden | Número de preorden de Octosis. Se guarda como dato de referencia. |
| RG | Registro de garantía: el N.° de OT seguido de un 1, para identificarla en SAP. **El sistema no lo genera**: le alcanza con identificar las garantías por el tipo de servicio. |
| R | Marca manuscrita: la OT ya fue **reclamada**, es decir ingresada en el sistema de IVECO (MY B&ST). |
| VAN | Número interno de IVECO de la unidad. Dato de la unidad. |
| C. vendedor | Concesionario que vendió la unidad. Dato de la unidad, opcional. |
| HORAS | Horas de motor (HM). Muchas unidades hacen sus servicios por HM, no por km. |
| SRT | Código de mano de obra de 9 dígitos (p. ej. `2954 01 102`). |
| UT | Unidad de tiempo de referencia. **1 UT = 6 min** (10 UT = 1 h). |
| NP | Número de pieza. |
| PMP / campañas | Campañas de IVECO; se consultan a mano en el sistema de IVECO. |
| MY B&ST | Portal de IVECO donde se presenta el reclamo (hoy a mano; también admite lote). |
| DMS | Sistema de gestión del concesionario (hoy Octosis, homologado). |
| Etapa A / B | A: GITaller complementa a Octosis (cierre, tiempos, bitácora). B: GITaller emite también la OT de ingreso. |

## Reglas confirmadas

1. **Prioridad:** `ALTA` para todas las garantías y todos los retornos; `NORMAL` para el resto.
2. **Retorno:** casilla Sí/No que marca que la OT es un retorno de un trabajo anterior.
3. **Costo estimado:** es el presupuesto estimado. Puede decir `A presupuestar` o un monto.
4. **RG:** es el N.° de OT seguido de un 1 (OT 9934 → `99341`) y sirve solo para identificar las garantías en SAP.
   El sistema **no necesita generarlo ni configurarlo**: identifica las garantías por el tipo de servicio.
5. **CONTRATO** (escrito a mano en la OT): la OT se hizo bajo un contrato de mantenimiento. Se trata como una garantía
   solo para no perderla de vista; las de garantía llevan la palabra GARANTÍA.
6. **R:** se tilda cuando el reclamo ya se cargó en el sistema de IVECO. Pasa a ser un campo con fecha y usuario.
7. **VAN** y **C. vendedor** son datos de la unidad; **fecha de entrega (F/ENTREGA)** también (hoy no está cargada).
8. **Horas motor** se registra en la OT y se guarda como última lectura de la unidad.
9. **1 UT = 6 min.** La Orden de Cierre compara los minutos de referencia (UT × 6) con los tiempos reales por técnico.
10. **Numeración:** continúa la de Octosis; la carga es manual mientras convivan los dos sistemas. Las tareas internas
    siguen siendo una OT interna. El sistema valida que el número no esté repetido.
11. **Modificaciones:** la OT se puede modificar, pero cada cambio es una revisión con causa obligatoria y queda consultable.
    **Sellar** una OT lo hace el jefe de taller. **Modificar una OT sellada** requiere dos personas distintas: el jefe de taller junto
    con el asesor de servicio o un gerente. Qué roles cumplen cada papel se configura en el panel de permisos; la regla de las dos
    personas es fija. Causas predefinidas: Error de carga, Pedido del cliente, Trabajo adicional autorizado, Corrección de tiempos,
    Otra (detallar).
12. **Técnicos:** usuario y contraseña propios; cargan inicio, pausa y fin desde el celular o desde una PC con monitor táctil.
13. **Informática:** servidor propio en la red del taller; las copias van a otro equipo de la red y a un pendrive; **nunca a la nube**.
14. **Campañas PMP:** se consultan a mano. Se puede adjuntar el PDF al legajo de la OT; no es obligatorio.
15. **Alcance del rigor:** el nivel completo del manual aplica a las unidades en garantía; el resto lleva menos exigencia.
16. **Columna "Cargo"** (C = cliente, G = garantía, I = interno) en la tabla de operaciones; reemplaza a la columna C / Q de Octosis.
17. **Contrato de mantenimiento:** es una casilla que se puede tildar en cualquier tipo de servicio, no un tipo aparte.
18. **Servidor:** un PC con Windows en el taller, como funciona hoy. El taller **no usa la nube** para datos reales.

## Tipos de servicio (catálogo inicial, configurable)

La lista es la definitiva (no hay otros tipos). Tomados del filtro de Octosis, más los dos de chapa y pintura:

Pre-entregas Cargo IVECO · Pre-entregas Cargo Interno · Reparaciones en Garantía · Servicio M0 · Servicio M1 ·
Servicio M2 · Servicio M3 · Servicio M12 · Reparaciones Cargo Cliente · Garantías Propias Taller · Otros Cargo Interno ·
**Chapa y pintura cargo cliente** · **Chapa y pintura garantía**.

Propuesta de nivel (a confirmar): `estricto` → Reparaciones en Garantía, Chapa y pintura garantía, Pre-entregas Cargo IVECO;
`estandar` → servicios M, Reparaciones Cargo Cliente, Chapa y pintura cargo cliente, Garantías Propias Taller;
`interno` → Pre-entregas Cargo Interno, Otros Cargo Interno.

## Lo que exige el manual y el sistema debe cubrir (interpretado)

- Cada colaborador que carga datos usa **su propio usuario y contraseña**; la mano de obra del técnico la carga él mismo.
- Los cambios guardan **antes y después, quién, cuándo y por qué canal**; no se puede borrar información.
- Lo que respalda un reclamo debe generarse **en el momento de la reparación**; lo cargado después queda marcado.
- La OS lleva numeración progresiva, el reclamo del cliente registrado, constancia de la verificación de campañas, firma del
  cliente, y se cierra con la fecha de entrega.
- Para el reclamo se necesita la pieza causante (NP, reclamo, causa y corrección), los códigos de avería, de inconveniente y SRT,
  y autorización previa cuando corresponde.
- Las piezas retiradas se conservan y se envían o descartan dentro de plazos definidos.
- Los registros electrónicos como original solo se aceptan si el DMS está **homologado** por una empresa externa.

Los números de página y los plazos exactos se citan en cada prueba y en cada regla cuando se implementa, para poder contrastarlos.

## Puntos abiertos

1. Confirmar el **nivel de rigor** propuesto para cada tipo de servicio (en especial Pre-entregas Cargo IVECO).
2. Qué **cuenta de garantía** (A a Z del manual) corresponde a cada tipo de servicio de garantía.
3. **Vigencia de una habilitación** de modificación: se propone 30 minutos y un solo uso.
4. Cómo se llaman en el panel de permisos los roles que pueden ser primer y segundo aprobador (jefe de taller, asesor de servicio, gerente).
5. Método de HTTPS para los celulares (ver `PLAN.md`).
