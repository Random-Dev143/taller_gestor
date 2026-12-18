# HTTPS en la red del taller (guía)

Hoy la app se sirve por HTTP dentro de la red del taller. Para que las contraseñas y los tokens no viajen en claro (por ejemplo por Wi-Fi) conviene publicarla por HTTPS con un proxy inverso. Esta guía usa **Caddy** en la PC servidor. No requiere cambios en GITaller.

1. Descargá Caddy para Windows (caddyserver.com) y copiá `caddy.exe` a `C:\Caddy`.
2. Creá `C:\Caddy\Caddyfile`:

```
gitaller.taller.local {
    tls internal
    reverse_proxy 127.0.0.1:5881
}
```

3. En el DNS del router (o en el archivo `hosts` de cada PC) apuntá `gitaller.taller.local` a la IP fija de la PC servidor.
4. Ejecutá `caddy.exe run` (o instalalo como servicio con `caddy.exe start`). Caddy genera una autoridad certificadora propia.
5. Instalá el certificado raíz de Caddy (`%APPDATA%\Caddy\pki\authorities\local\root.crt`) en cada PC y celular como «entidad de certificación raíz de confianza».
6. En el firewall de Windows dejá abierto el puerto 443 solo para la red local y **cerrá el 5881** a las demás PC.
7. En las PC cliente, usá `https://gitaller.taller.local` como dirección del servidor.

Pendiente de la Fase 0 (infraestructura): BitLocker en el disco, sincronización horaria (NTP) y copias fuera del equipo. Ver `docs/seguridad.md`.
