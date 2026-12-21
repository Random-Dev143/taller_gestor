# Actualizaciones de la app

- Al arrancar, la app de escritorio busca una versión más nueva en el repo de actualizaciones y, si hay, la descarga, la instala y se reinicia sola (`App.vue`).
- **Configuración → Actualizaciones** permite hacerlo a mano: muestra la versión instalada, **Buscar actualizaciones** y, si hay una nueva, **Descargar e instalar** con barra de progreso. Al terminar la app se reinicia.
- Solo funciona en la app de escritorio; abierta desde un navegador la sección lo indica.
- Si la firma del instalador no coincide con la clave pública de la app, se muestra el motivo en pantalla (hay que volver a publicar con la clave correcta).
- Publicar una versión: `build.bat` y después `publicar.bat` (sube el instalador como release y actualiza `update.json`; se frena si la firma no corresponde a la app).
