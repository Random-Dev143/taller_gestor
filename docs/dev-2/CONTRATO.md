# Contrato de trabajo en paralelo (`dev` / `dev-2`)

Versión 0.1 · Se edita en un commit propio (`Contrato: …`) y se avisa. Nada de lo que está acá
cambia "de hecho": si hace falta salirse de una regla, primero se cambia esta regla.

## 1. Ramas

| Rama | Uso | Quién la toca |
|---|---|---|
| `dev` | Producción y funciones del día a día | Vos |
| `dev-2` | Cumplimiento (auditoría, OS, garantía, impresión) | Parches míos |
| `repuestos` | Módulo de repuestos (ya existe) | Vos; se fusiona en `dev` antes de la Fase 5 |

Reglas:
- `dev-2` se actualiza con **merge** de `dev` (nunca rebase) al comenzar cada fase y antes de cada entrega.
- **Las versiones (los 7 archivos de versión) solo se suben en `dev`.** `dev-2` no las toca, así no hay
  conflictos permanentes. Un parche de `dev-2` no trae cambio de versión.
- Cada entrega es un `.patch` verificado con `git apply --check --whitespace=error`, con tests propios,
  y la suite completa del backend en verde (salvo el test intermitente ya conocido de `garantias-panel`).

## 2. Migraciones

El migrador (`db/migrator.js`) registra cada migración por nombre de archivo y aplica las pendientes
en orden. Por eso los números no necesitan ser contiguos.

| Serie | Dueño |
|---|---|
| 001–021 | Existentes. No se editan. La **013** está libre a propósito: es el número que usa la rama `repuestos` (ver `REPUESTOS.md`). |
| 022–199 | `dev` |
| 200–299 | `dev-2` |

Reglas para `dev-2`:
1. **Independientes**: una migración 2xx puede depender de lo anterior a la 022, nunca de una 022+ ni de otra serie.
2. **Idempotentes**: `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE TRIGGER IF NOT EXISTS`.
3. **Solo crean objetos nuevos. Ninguna migración de `dev-2` hace `ALTER` ni `DROP` sobre tablas existentes.**
   Si hace falta un dato nuevo de una entidad existente (OT, unidad, legajo), va en una **tabla satélite**
   con la misma clave (ver §6).
4. Las tablas de `dev-2` se identifican por prefijo: `os_*`, `unidades_datos`,
   `tipos_servicio`, `garantia_*`, `bitacora*`, `documentos_impresos`, `cumplimiento_*`.

Tablas existentes que `dev-2` **lee pero no modifica**: `ordenes`, `actividades`, `actividad_mecanicos`,
`tiempos_actividad`, `estados_historial`, `aportes`, `explicaciones`, `asignaciones`, `clientes`,
`unidades`, `legajos`, `usuarios`, `roles`, `permisos`, `rol_permisos`, `turnos`, `turno_eventos`, `ot_documentos`,
`configuracion`, `excepciones_mecanicos`, `feriados`, `garantias_reclamos`.
Cuando el módulo de repuestos se incorpore a `dev` también se leen `catalogo_repuestos`, `inventario_lotes`,
`movimientos_stock` y `ot_cargos`.

## 3. Carpetas reservadas

| Capa | Carpeta de `dev-2` | `dev` no la toca |
|---|---|---|
| Backend | `gitaller-backend/modules/auditoria/`, `modules/os/`, `modules/garantia/` | ✔ |
| Backend | `gitaller-backend/db/seeds/cumplimiento.js` | ✔ |
| Backend | `gitaller-backend/db/migrations/2NN_*.js` | ✔ |
| Frontend | `gitaller-frontend/src/modulos/cumplimiento/` | ✔ |
| Pruebas | `gitaller-backend/tests/cumplimiento/` | ✔ |
| Documentos | `docs/dev-2/` | ✔ |

Lo que **`dev-2` no toca**: turnos, capacidad, informes, sala de espera, panel de inicio, rendimiento,
configuración de horarios. Si una de esas pantallas necesita mostrar un dato de cumplimiento, se pide
por la interfaz de §5 y lo agrega quien sea dueño del archivo.

## 4. Puntos de enganche (la lista cerrada)

Son los únicos archivos de `dev` donde `dev-2` puede modificar código. Cada cambio se acota a lo indicado.

| Archivo | Cambio permitido | Fase |
|---|---|---|
| `gitaller-backend/server.js` | 1 línea: montar `/api/cumplimiento` | 1 |
| `gitaller-backend/db/seed.js` | 1 línea: `require('./seeds/cumplimiento')` | 1 |
| `gitaller-frontend/src/router/index.js` | 1 línea: sumar las rutas de `src/modulos/cumplimiento` | 1 |
| `gitaller-frontend/src/components/layout/AppLayout.vue` | Un grupo de menú "Cumplimiento" (visible por permiso) | 1 |
| `modules/ordenes/ordenes.service.js` | Llamar a `auditoria.registrar(...)` en las funciones que modifican una OT | 1 |
| `modules/actividades/*` | Auditar los cambios y **reemplazar el borrado físico de tareas y tiempos por baja lógica** | 1 |
| `routes/legajos.js`, `routes/unidades.js` | Auditar altas, cambios y bajas (baja lógica en lugar de `DELETE`) | 1 |
| `middlewares/auth.js` y `MecanicoView` | La identidad del técnico sale **del usuario autenticado**, no del legajo que manda la pantalla | 1 |

Los cambios de comportamiento (baja lógica, identidad del técnico) se avisan antes de aplicarse y se
prueban con tests que demuestran que lo anterior sigue funcionando.

## 5. API

Prefijo único: **`/api/cumplimiento/*`**. Autenticación igual que el resto (`requireAuth([...permisos])`).
Errores como hasta ahora: `{ "error": "mensaje" }` con el código HTTP que corresponda.

### Fase 1 · Auditoría e identidad
| Método y ruta | Descripción |
|---|---|
| `GET /auditoria/bitacora` | Filtros: `entidad`, `id`, `usuario`, `desde`, `hasta`, página. Devuelve antes/después, quién, cuándo, causa, canal. |
| `GET /auditoria/verificar` | Recorre la cadena de hashes y devuelve el primer eslabón roto (si lo hay). |
| `GET /auditoria/anclas` | Hash de cierre de cada día, para guardarlo fuera del equipo. |
| `GET /os/:ot/revisiones` · `GET /os/:ot/revisiones/:n` | Historial de la OT como una lista de "commits" y el detalle (diff) de cada uno. |
| `POST /usuarios-tecnicos` · `PUT /usuarios-tecnicos/:legajo` | Alta y gestión de usuarios y contraseñas de técnicos (reusa `usuarios` + `legajo`). |

### Fase 2 · OT y Orden de Cierre
| Método y ruta | Descripción |
|---|---|
| `GET` / `PUT /os/:ot` | Datos extendidos de la OT (tipo de servicio, prioridad, retorno, contrato, preorden, reclamo del cliente, PMP, horas motor, costo estimado, hora prometida…). `PUT` exige `causa`. |
| `GET` / `POST` / `PUT /os/:ot/operaciones` | Líneas Requerimiento / Diagnóstico / Operación (SRT, UT, cargo). La baja es lógica. |
| `POST /os/:ot/sellar` | Lo hace el jefe de taller (`os_sellar`): marca la revisión vigente como sellada (cierre). |
| `POST /os/:ot/habilitaciones` | Pide habilitar la modificación de una OT sellada o reclamada (con causa). |
| `POST /os/:ot/habilitaciones/:id/aprobar` | Aprobación individual, **con la contraseña de quien aprueba**. La habilitación se abre cuando hay dos aprobaciones de **personas distintas**. |
| `POST /os/:ot/habilitaciones/:id/rechazar` · `GET /os/:ot/habilitaciones` | Rechazo y consulta. |

Las piezas de una OT **no** tienen carga propia en `dev-2`: se cargan con el módulo de repuestos (`/api/ordenes/:ot/cargos`)
y `dev-2` solo les agrega datos de garantía (ver `garantia_piezas`).
| `GET /os/:ot/imprimir/:tipo` | `ingreso` · `dorso` · `cierre` · `garantia`. Devuelve el PDF y registra la impresión. |
| `GET` / `PUT /unidades-datos/:patente` | VAN, concesionario vendedor, fecha de entrega, fin de garantía, año/tipo. |
| `GET /tipos-servicio` | Catálogo configurable. |

### Fase 3 · Garantías
| Método y ruta | Descripción |
|---|---|
| `GET` / `PUT /garantia/:ot` | Cuenta, códigos, autorización previa, reclamada (R), plazos. |
| `GET` / `PUT /garantia/:ot/piezas` | Marca de pieza causante y datos de la pieza retirada (etiqueta, ubicación, plazos) sobre cada cargo de la OT. |
| `GET /garantia/:ot/ficha-reclamo` | Ficha ordenada como se carga en MY B&ST. |
| `GET /garantia/alertas` | Vencimientos próximos y autorizaciones previas faltantes. |

Cada ruta nueva nace con su prueba. Las rutas de una fase no se publican hasta que la fase se entrega.

### Permisos nuevos

`os_ver` · `os_editar` · `os_sellar` · `os_habilitar_a` · `os_habilitar_b` · `os_modificar_sellada` · `os_imprimir` ·
`auditoria_ver` · `auditoria_verificar` · `garantia_gestionar` · `garantia_reclamar`.
Se asignan a los roles desde el panel de permisos. Por defecto: sellar → jefe de taller; `os_habilitar_a` → jefe de taller;
`os_habilitar_b` → asesor de servicio y gerente. **La regla de dos personas distintas no se configura** (ver §7).

## 6. Modelo de datos (tablas satélite, versión inicial)

Claves en **negrita**. Los nombres definitivos se fijan en cada migración y se reflejan acá.

- `tipos_servicio` — **codigo**, nombre, nivel (`estricto` · `estandar` · `interno`), prioridad_por_defecto, activo, orden.
- `os_datos` — **ot** (→ `ordenes`), tipo_servicio, prioridad, retorno, ot_origen_retorno, contrato_mantenimiento,
  preorden, hora_prometida, hora_reprogramada, reclamo_cliente, pmp_verificado, pmp_referencia, horas_motor,
  costo_estimado_modo (`a_presupuestar` · `monto`), costo_estimado_monto, reclamado, reclamado_en,
  reclamado_por, revision_actual, sellada, sellada_en.
- `os_operaciones` — **id**, ot, orden, requerimiento, diagnostico, srt (9 dígitos), ut, descripcion, cargo, baja (con motivo).
- `garantia_piezas` — **ot_cargo_id** (→ `ot_cargos`), es_causante, retirada_etiqueta, retirada_ubicacion, retirada_fecha, estado_pieza, baja.
- `os_habilitaciones` — **id**, ot, revision_base, causa, solicitante, aprobador_1, aprobado_1_en, aprobador_2, aprobado_2_en, estado
  (`pendiente` · `habilitada` · `usada` · `vencida` · `rechazada`), vence_en, revision_resultante.
- `os_revisiones` — **id**, ot, numero, snapshot (JSON), diff (JSON), causa, usuario, canal, creado_en, sellada, posterior_a_cierre,
  posterior_a_reclamo, hash_prev, hash.
- `bitacora` — **id**, entidad, entidad_id, accion, antes, despues, causa, usuario, canal, creado_en, hash_prev, hash.
- `bitacora_anclas` — **fecha**, ultimo_id, hash.
- `documentos_impresos` — **id**, ot, tipo, revision, copia_numero, hash_pdf, usuario, creado_en.
- `unidades_datos` — **patente**, van, concesionario_vendedor, fecha_entrega, fin_garantia, anio, tipo.
- `garantia_datos` — **ot**, cuenta, codigo_averia, codigo_inconveniente, autorizacion_nro, autorizacion_monto,
  autorizacion_estado, pieza_causante_np, causa, correccion, fecha_falla, fecha_reparacion, pieza_ubicacion, plazos.
- `cumplimiento_config` — **clave**, valor (incluye `modo_cumplimiento`).

`garantias_reclamos` (migración 018, de `dev`) sigue siendo el seguimiento de **pago** (fecha de reclamo,
monto solicitado y pagado, proforma). `dev-2` la lee; no la duplica. Su "número de garantía" (= N.° de OT) se mantiene: el sufijo del RG sirve solo para identificarlas en SAP y no se implementa.

## 7. Auditoría: modelo de "commits"

Idea central, tomada de tu propuesta: **toda modificación es una revisión nueva con su causa**, como un commit con `-m`.

1. Las OT **se pueden modificar** (la gente se equivoca). Lo que no se puede es modificar **sin dejar rastro**.
2. Cada cambio guarda: qué campos cambiaron (antes y después), quién, cuándo (UTC), por qué canal
   (web, celular, kiosco, sistema) y la **causa** (obligatoria, con un mínimo de caracteres y una lista de causas habituales).
3. La revisión 1 es el alta. Cerrar la OT la **sella** (lo hace el jefe de taller) y crea una revisión sellada; lo que se imprima cita "Rev. N + hash".
4. **Regla de dos personas.** Modificar una OT sellada (o ya reclamada) exige una **habilitación con dos aprobaciones de personas
   distintas**: el jefe de taller y, además, el asesor de servicio o un gerente. Cada una se hace con la contraseña de quien aprueba;
   no vale que una misma persona cumpla los dos roles. Qué roles pueden ser primer y segundo aprobador se configura en el panel de
   permisos; que sean dos personas distintas **no** se configura. La habilitación es de **un solo uso** y vence (por defecto, 30 minutos).
5. La modificación habilitada crea la revisión N+1 con la causa, guarda **quiénes autorizaron** y queda marcada **"posterior al cierre"**.
   Si la OT figura como reclamada (R), queda marcada **"posterior al reclamo"** y se muestra en rojo en pantalla e impresiones.
   Mientras la OT está abierta (sin sellar), editar solo exige la causa.
   Causas predefinidas: *Error de carga · Pedido del cliente · Trabajo adicional autorizado · Corrección de tiempos · Otra (detallar)*.
6. Las revisiones y la bitácora son **de solo agregado**: triggers de SQLite impiden `UPDATE` y `DELETE` sobre ellas.
7. Cada registro lleva el hash del anterior (cadena). `GET /auditoria/verificar` detecta cualquier alteración posterior.
8. Capa de seguridad adicional: triggers que registran los cambios directos sobre las tablas críticas
   (`ordenes`, `actividades`, `tiempos_actividad`, `unidades`, `legajos`, `usuarios`) para detectar modificaciones
   hechas **fuera de la aplicación**. Un cambio que no tenga causa de la aplicación se muestra como "sin causa registrada".
9. Las **bajas son lógicas** (marca + motivo + quién). No hay borrado físico de nada auditable.

Lo que esto **no** hace: impedir que alguien con acceso total al archivo de base de datos lo altere. Lo hace
**detectable** y deja copias fuera del equipo para compararlas (ver `PLAN.md`, infraestructura).

## 8. Impresión

- El PDF se genera **en el servidor** a partir de la revisión registrada, de modo que lo impreso coincide con lo guardado.
- Cada impresión se registra en `documentos_impresos` (tipo, revisión, copia n.°, usuario, hash del PDF).
- Tipos: `ingreso` (original para firma) + `dorso` (condiciones), `cierre`, `garantia`.
- Formato A4 en blanco y negro (láser). Referencia visual: `diseno/OT_9660_borrador_diseno.pdf`.
- Las condiciones generales son un texto configurable por concesionario.

## 9. Interruptores

- `cumplimiento_config.modo_cumplimiento`: apagado por defecto. Con el modo apagado la app se comporta como hoy.
- Por tipo de servicio: `nivel`. `estricto` exige los campos de garantía y el cierre sellado; `estandar` pide menos;
  `interno` casi nada. La prioridad se calcula: **ALTA** para garantías y retornos, **NORMAL** para el resto.

## 10. Pruebas y calidad

- Cada ruta y cada regla nueva tiene su test en `tests/cumplimiento/`. Los tests no dependen del orden en que corren
  (el servidor de pruebas comparte la base entre archivos).
- Para lo que el manual exige (causa obligatoria, bitácora de solo agregado, cadena de hashes, baja lógica, identidad
  del técnico) hay una prueba específica por requisito, con el número de página del manual en el comentario.
- No se modifican tests existentes sin acordarlo; si un cambio de comportamiento lo requiere, se avisa antes.

## 11. Pensado para venderse

La meta es ofrecerlo a la red IVECO. Por eso, desde ahora: nada propio de un concesionario queda fijo en el código
(nombre, domicilio, condiciones generales, tipos de servicio, plazos), todo vive en configuración o en
tablas; las decisiones se documentan en esta carpeta; y las dependencias nuevas se eligen con licencia compatible.
