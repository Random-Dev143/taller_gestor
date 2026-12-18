# Auditoría e identidad (Fase 1)

Esta fase hace que cada cambio quede asentado, que no se pueda borrar el rastro y que sea posible saber **quién** fue.

## Qué se registra

Todo pedido que modifica datos (`POST`, `PUT`, `PATCH`, `DELETE` bajo `/api`) deja un registro en la **bitácora** con:
quién (usuario, legajo), cuándo, desde qué IP, qué ruta, la **causa** (si se indicó) y una foto del recurso **antes** y **después**.
Para órdenes de trabajo la foto incluye actividades, equipo, tiempos y aportes. Quedan fuera los inicios de sesión (los cubre `seguridad_eventos`), las exportaciones y la sala de espera.

- Las contraseñas, tokens y claves **nunca** se guardan (cualquier campo cuyo nombre contenga `pass`, `token`, `secret` o `clave` se reemplaza por `[oculto]`).
- Las **bajas** conservan todo lo borrado en la foto «antes» (*baja con respaldo*). Importante: los `DELETE` siguen borrando la fila; lo que la bitácora garantiza es que el contenido queda guardado y no se puede alterar.

## Cómo se evita que se altere

1. La base tiene *triggers* que rechazan cualquier `UPDATE` o `DELETE` sobre `bitacora` y `bitacora_anclas`.
2. Cada registro incluye el hash (SHA-256) del anterior: es una cadena. Cambiar, quitar o intercalar un registro la rompe.
3. **Verificar** (Auditoría → Integridad) recorre toda la cadena e informa el primer registro roto.
4. **Anclas**: al terminar cada día se guarda el sello del último registro. Descargá el `.txt` de anclas y guardalo **fuera de esta PC**; así también se detecta que alguien recorte el final de la bitácora.

> Quien tenga acceso al archivo de la base **y** a la clave de la app podría reconstruir una cadena entera. Por eso las anclas deben salir del equipo, y por eso la Fase 0 (BitLocker, usuarios de Windows separados, copias cifradas) sigue siendo necesaria.

## Causa obligatoria y sellado

- **OT controlada**: modificarla (OT, actividades, tiempos, aportes) exige una causa. La app abre un cuadro que la pide; por API se envía en el encabezado `X-Causa` (codificada con `encodeURIComponent`) o `causa_cambio` en el cuerpo. Sin causa, la API responde **428**. Se puede apagar en Auditoría → Ajustes.
- **OT sellada** (la sella quien tenga `os_sellar`, solo si está finalizada y controlada): no se modifica sin una **habilitación**.
  1. Cualquiera con `ot_editar` la pide con causa (mínimo 10 caracteres).
  2. La aprueban **dos personas distintas**, cada una con su contraseña: una con `os_habilitar_a` (jefe) y otra con `os_habilitar_b` (asesor o gerente). Quien la pide no puede aprobarla.
  3. Vale **30 minutos** y **una modificación** (configurables). Si no hay habilitación vigente, la API responde **423**.
  4. Cada paso queda en la bitácora de la OT.
  Una habilitación se gasta al autorizar el pedido: si ese pedido falla por otro motivo, hay que pedir otra.

## Identidad desde la sesión

- Un usuario **vinculado a un legajo** solo puede registrar acciones como ese legajo (iniciar/pausar tareas, informes, tiempos, aportes, controlar). La pantalla del mecánico toma el legajo de la sesión y no permite cambiarlo.
- Quien tiene `tarea_gestionar_todas` (jefe) puede actuar por cualquier legajo.
- Los usuarios **sin legajo** siguen funcionando (compatibilidad con kioscos compartidos) hasta que se active **Identidad estricta** en Ajustes. Auditoría → Ajustes lista los técnicos que todavía no tienen usuario propio.

## Bloqueo por inactividad

Auditoría → Ajustes → «Bloquear la pantalla tras N minutos». Pasado ese tiempo se pide la contraseña del usuario de la sesión. `0` lo apaga (valor por defecto).

## Permisos nuevos

`auditoria_ver`, `auditoria_verificar`, `os_sellar`, `os_habilitar_a`, `os_habilitar_b`.
El rol Administrador los recibe solo; **a los demás roles hay que asignárselos** en Perfiles y permisos.

## API (`/api/cumplimiento`)

| Método y ruta | Permiso |
|---|---|
| `GET /auditoria/bitacora` (filtros `entidad`, `entidad_id`, `usuario`, `accion`, `desde`, `hasta`, `q`, `pagina`, `por_pagina`) | `auditoria_ver` |
| `GET /os/:ot/revisiones` | `auditoria_ver` / `ot_ver_detalle` / `ot_editar` |
| `GET /auditoria/verificar`, `GET /auditoria/anclas`, `GET /auditoria/anclas.txt` | `auditoria_verificar` |
| `GET/PUT /config` | ver: auditoría; cambiar: `rol_gestionar` |
| `GET /os/:ot/sello`, `POST /os/:ot/sellar` | ver / `os_sellar` |
| `POST /os/:ot/habilitaciones`, `POST /habilitaciones/:id/aprobar`, `POST /habilitaciones/:id/rechazar`, `GET /habilitaciones` | ver código |

## Base de datos

Migraciones `200_auditoria` y `201_sellos_habilitaciones`: solo tablas nuevas (`bitacora`, `bitacora_anclas`, `cumplimiento_config`, `os_sellos`, `os_habilitaciones`), todas indexadas, idempotentes, sin tocar tablas existentes.
