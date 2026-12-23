# Repuestos · escáner, etiquetas, ubicaciones, recepción e inventario (1.0.0)

Migraciones **045** (códigos y ubicaciones), **046** (recepciones), **047** (inventario físico) y **048** (devoluciones a proveedor).

## Lector de códigos (USB, "teclado")
* Funciona solo, sin configurar: en **Catálogo y stock** (sin ningún cuadro abierto) se pasa el lector y se busca la pieza.
* Orden de búsqueda: etiqueta de ubicación (`UB-<id>`) → códigos propios de la pieza → NP → NP alternativo.
* Una **ubicación** leída lista las piezas que hay en ella. Un código **desconocido** ofrece «Crear pieza con este código».
* En una pieza se pueden sumar otros códigos (del fabricante, del proveedor, propios): Editar → «Códigos de barras».

## Ubicaciones (configurables)
* **Ubicaciones y etiquetas**: depósitos y niveles propios (ej. Fila = letra, Estante = número, Posición = número → `A-3-2`). Se pueden agregar niveles (pasillo, módulo…) y depósitos. Nada se borra: se desactiva.
* «Crear muchas de una vez» por rangos (`A-F`, `1-8`, `1,3,5`).
* Una pieza puede estar en varias ubicaciones (una principal); el texto «ubicación» del catálogo se sincroniza solo.

## Etiquetas
* Piezas y ubicaciones; un único diseño sirve para PDF (tamaño de la etiqueta) y ZPL (térmicas Zebra y compatibles).
* Tamaño, dpi, campos y copias se configuran en Ubicaciones y etiquetas (por defecto 50×30 mm, 203 dpi). El ZPL se descarga como archivo.

## Recepción de mercadería
* Borrador → **Confirmar e ingresar al stock** (lote + kardex por ítem, actualiza costo/precio y ubicación). Requiere control de stock.
* Carga **manual** (código escaneado o búsqueda) o por línea en blanco (con «Crear la pieza nueva»).
* **Números**: cada proveedor puede usar `1.234,56` o `1,234.56`; se elige el formato (y se recuerda por proveedor). Los ambiguos (`1.234`) se marcan con ⚠.
* Avisa si ya existe ese comprobante del proveedor. Anular una recepción solo es posible si no salió stock de sus lotes.

## Inventario físico
* Conteo por todo / depósito / ubicación / categoría; cada lectura suma 1 o se fija la cantidad a mano.
* Se revisan las diferencias y recién al **aplicar** se generan ajustes en el kardex («Inventario físico #n»). Lo no contado no se toca.

## Reportes (pestaña «Reportes», solo con permiso de gestionar y control de stock)
Todo sale del kardex y de los lotes. El consumo es lo que salió a OT (Salida_OT menos sus reversos); el valor del stock, lo que queda en los lotes a su costo. Todos se exportan.
* **Reposición**: qué comprar. Entra lo que está en el stock mínimo o por debajo, o lo que no alcanza a cubrir N días al ritmo de consumo del período (se elige: consumo de 30 a 365 días, cobertura de 15 a 90). **Pedir** = lo que falta para llegar al mayor entre el mínimo y la cobertura; con el costo estimado y el proveedor (el habitual o el de la última recepción), ordenado por proveedor para armar los pedidos.
* **Valorización**: unidades × costo de cada lote (FIFO) y valor de venta, por categoría y por pieza.
* **Rotación**: consumo del período, veces que rotó el stock, días de inventario y clasificación ABC por valor consumido (A = 80 %, B hasta 95 %, C el resto).
* **Sin movimiento**: piezas con stock que no salieron a ninguna OT ni tuvieron ingresos en el período; muestra el capital inmovilizado. Una pieza recién ingresada no cuenta como parada.
* **Devoluciones a proveedor**: baja el stock FIFO como ajuste negativo del kardex («Devolución #n · proveedor»), guarda el costo de cada ítem y el total para reclamar la nota de crédito. Todo o nada: si una pieza no alcanza, no se descuenta ninguna. Nada se anula: una devolución cargada por error se corrige con un ingreso manual.

Endpoints (gestionar): `GET /api/repuestos/reportes/{reposicion,valorizacion,rotacion,sin-movimiento}`, `GET|POST /api/repuestos/devoluciones`, `GET /api/repuestos/devoluciones/:id`.

## Pendiente (siguientes parches)
* Lector de PDF/OCR 100 % local que arme borradores de recepción (necesita PDFs de ejemplo).
