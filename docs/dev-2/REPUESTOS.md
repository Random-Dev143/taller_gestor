# La rama `repuestos`: análisis y cómo incorporarla

Se analizó el ZIP de la rama comparándolo con el de `dev` de esa época. La rama **está varias versiones atrás de `dev`**.

## Qué trae

- **Base de datos:** la migración `013_modulo_repuestos.js` (el número 013 está libre en `dev` justamente por esto). Crea
  `catalogo_repuestos`, `inventario_lotes`, `movimientos_stock` (kardex) y `ot_cargos` (piezas cargadas a una OT).
- **Backend:** `modules/repuestos/` (rutas, servicio y repositorio, unas 230 líneas) con catálogo, ingreso de stock por lote y kardex.
  Además, dentro del servicio de órdenes, el cargo de una pieza a una OT: descuenta stock por lotes (FIFO), registra la salida en el
  kardex y recalcula el monto de repuestos de la OT.
- **Frontend:** `RepuestosView`, `CatalogoRepuestos` e `IngresosRepuestos`.
- **No trae pruebas automáticas.**

Es una base razonable: resuelve catálogo por NP, lotes, costo y precio, y trazabilidad del movimiento de cada pieza.

## Por qué no se puede simplemente fusionar

- Usa la estructura anterior (`routes/ordenes.js`, `routes/actividades.js`, archivos `*.repository.js`). `dev` la reorganizó en `modules/*`
  y le sumó turnos, legajo digital, capacidad, auditoría de informes y el rediseño de pantallas. Una fusión automática pisaría cosas.
- Las pantallas son del diseño viejo (barra superior con pestañas).

Por eso se **porta**: se toma la lógica y se adapta a `dev` actual, como un parche normal de `dev` (Fase R del plan).

## Error verificado

La restricción de `movimientos_stock.tipo_movimiento` admite `Ingreso_Excel`, `Ingreso_Manual`, `Ajuste_Positivo`, `Salida_OT` y
`Ajuste_Negativo`, pero el servicio de ingreso de stock inserta `Ingreso_Compra`. Ejecutando la migración real y la inserción,
**falla con `CHECK constraint failed`**: con el código tal como está, ingresar stock no funciona. `Ingreso_Manual` y `Salida_OT` sí pasan.

## Lo que falta para el nivel de cumplimiento que se busca

- **No encontré una operación para anular un cargo.** Un error de carga no se podría corregir sin tocar la base. La corrección tiene que
  ser un contra-asiento en el kardex (que deje rastro), nunca un borrado.
- **Atribución:** quien carga se toma de `legajo` del usuario y, si no tiene, se guarda como `ADMIN`. Con usuarios individuales eso no debe pasar.
- **Monto de repuestos:** al cargar piezas, el monto de repuestos de la OT se recalcula a partir de los cargos. Hoy ese monto se escribe
  a mano (formulario de Nueva OT) y alimenta los informes financieros. **Hay que decidir** cómo conviven.
- **Garantías:** no hay marca de pieza causante ni datos de la pieza retirada. Eso lo agrega `dev-2` en `garantia_piezas`, enlazada a cada cargo.
- **Sin tests.**

## Plan de incorporación (Fase R)

1. Portar catálogo, ingresos y cargos a `dev` actual, usando la estructura de `modules/ordenes` de hoy.
2. Mantener el nombre `013_modulo_repuestos.js` con la restricción corregida. Como una base que ya hubiera corrido la 013 vieja conserva
   la tabla defectuosa, sumar una migración `022_reparar_movimientos_stock.js` que la reconstruya si hace falta.
3. Anular cargos con contra-asiento; exigir usuario con legajo para cargar.
4. Rehacer las pantallas con el diseño actual: "Repuestos" en el grupo Taller del menú y una pestaña de materiales en el detalle de la OT.
5. Pruebas para cada regla: ingreso, FIFO, salida, anulación, stock insuficiente, atribución.
6. Decidir qué pasa con `monto_repuestos` (propuesta: pasa a ser la suma de los cargos más un ajuste manual separado, para repuestos
   que no estén en el catálogo).
