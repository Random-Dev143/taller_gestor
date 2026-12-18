# Seguridad de GITaller (0.1.15)

## Qué trae el sistema
- **Bloqueo de cuenta**: 5 contraseñas incorrectas seguidas bloquean el email 15 minutos (aunque después se escriba la correcta). El tiempo de respuesta no delata si el email existe.
- **Contraseñas**: mínimo 8 caracteres al crear o resetear un usuario.
- **Registro de eventos** (`seguridad_eventos`): ingresos, fallos, bloqueos y cambios de seguridad, con email e IP. Nunca se guardan contraseñas ni datos de clientes. Se conservan 180 días. Se consulta en `GET /api/seguridad/eventos` (permiso `usuario_gestionar`).
- **Cabeceras HTTP**: no se puede embeber la app en otro sitio, el navegador no adivina tipos de archivo y no se envía el referer. La política CSP es mínima a propósito para no romper la app.
- **Copias de seguridad cifradas** (opcional, Configuración → Seguridad): AES-256-GCM. La clave está en `backup.key`, junto a la base. Las copias quedan como `taller_*.db.enc`.
  - Abrir una copia: `node scripts/restaurar-backup.js <archivo.db.enc> <salida.db> [clave]`.
  - **Guardá la clave en otro lugar** (pendrive, gestor de contraseñas). Si se rompe el disco se pierden la base y la clave juntas, y las copias no se pueden abrir.
  - La clave sólo se puede ver desde la propia computadora del taller, porque la red local usa HTTP sin cifrar.

## Qué se decidió NO hacer, y por qué
- **Cifrar campos sueltos** (nombres, teléfonos, patentes, motor, chasis): rompe la búsqueda por patente, nombre o teléfono, que es lo que más se usa, y la clave tendría que estar en la misma máquina que los datos. El riesgo real (robo o pérdida de la PC) se cubre mejor cifrando el disco.
- **Base cifrada completa (SQLCipher)**: obliga a usar módulos nativos que complican el instalador de Windows/Tauri. Se puede evaluar más adelante.
- **Port knocking**: protege un puerto expuesto a Internet. GITaller no debería estar expuesto. Si hace falta acceso remoto, usar una VPN (WireGuard/Tailscale).

## Recomendaciones de instalación (fuera del programa)
1. **Cifrar el disco** de la PC del taller (BitLocker en Windows). Es la protección más efectiva para los datos sensibles.
2. **Firewall**: abrir el puerto de GITaller sólo para la red local; nada de redireccionar el puerto en el router.
3. **HTTPS en la red local** con un proxy como Caddy, si se quiere cifrar el tráfico entre PC, celulares y TV.
4. Cambiar la contraseña del administrador de fábrica (la pantalla de Seguridad avisa si sigue activa).
5. Copiar los backups (y la clave, por separado) fuera de la PC.

## Auditoría e identidad (Fase 1)

La bitácora inalterable, la causa obligatoria, el sellado de OT con habilitación de dos personas, la identidad desde la sesión y el bloqueo por inactividad están descritos en [`auditoria.md`](auditoria.md). Para publicar la app por HTTPS en la red local ver [`https-red-local.md`](https-red-local.md).
