# Repuestos · escáner, etiquetas, ubicaciones, recepción e inventario (1.0.0)

Migraciones **045** (códigos y ubicaciones), **046** (recepciones) y **047** (inventario físico).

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

## Pendiente (siguientes parches)
* Lector de PDF/OCR 100 % local que arme borradores de recepción. · Reposición, valorización, rotación y devoluciones.
