# SRT desde PDF, SRT "después" y repuestos "en criollo"

## Importar el SRT desde los PDF del fabricante
**Tiempos SRT → Importar → Cargar desde PDF…** (permiso `srt_gestionar`). Se pueden elegir varios PDF «Tiempo de reparación estándar» a la vez.

- El PDF se lee en la PC (no se sube a ningún lado) y se arma la lista **código · descripción · UT · grupo** en el cuadro de texto, para revisarla o corregirla antes de importar.
- Código = los 4 grupos (`50 60 10 100`). La descripción puede venir en varias líneas (incluida la condición, ej. «CON RADIADOR DESMONTADO»). El tiempo es el número suelto entre celdas vacías.
- El grupo sale de los títulos del PDF (ej. `RADIADOR Y TUBERÍAS › RADIADOR`).
- Las operaciones que ya existen no se pisan. Lo que no se pudo leer se avisa con el código.
- Requiere `npm install` en `gitaller-frontend` (se agregó `pdfjs-dist`).

## Completar el SRT de una tarea después
La tarea se puede crear «en criollo» para que el mecánico arranque. Después, en la OT:

- Al lado de la tarea aparece **Sin SRT · completar** (o el código si ya lo tiene).
- Se abre «Editar asignación», donde se busca la operación. Se puede elegir **poner el tiempo estimado del SRT** y/o **reemplazar la descripción**; por defecto se respeta lo escrito.
- Backend: `PUT /api/actividades/:id` acepta `srt_id` (y `es_servicio`). No hay migración.

## Pedir repuestos en criollo
En la OT, **Pedir repuesto → Lo escribo yo (sin código)**: se escribe qué se necesita y la cantidad.

- Queda como pedido con la etiqueta **Sin código** y no se puede entregar hasta que repuestos le ponga la pieza.
- Repuestos (permiso `repuesto_confirmar`) usa **Poner código** (en la OT o en la cola de Repuestos): elige la pieza, puede ajustar la cantidad, y el texto original queda en la nota.
- En modo «directo» estos pedidos también esperan al código (no se entregan solos).
- Se sigue pudiendo pedir con el código correcto desde «Del catálogo».
- API: `POST /api/repuestos/ot/:ot/solicitar` con `{ tipo_cargo: "Catalogo", sin_codigo: true, descripcion_cargo, cantidad }`; `POST /api/repuestos/cargos/:id/codigo` con `{ catalogo_id, cantidad? }`. No hay migración.
