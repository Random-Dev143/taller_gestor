# 0.2.4 · Facturación con montos, ausencias en la semana, repuestos en OT y turno

## Fix: dos operarios en una tarea
Al volver del almuerzo el sistema reanudaba la tarea "por actividad", así que si uno de los dos ya había
arrancado, el compañero también quedaba activo. Ahora la marca de pausa automática es **por mecánico**
(`actividad_mecanicos.auto_pausa`, migración 035): solo se reanuda a quien el sistema pausó.

## Ausencias en el gráfico de la semana
Se cargan en Legajos → "Ausencia…" (licencia anual, enfermedad, etc., entre dos fechas). En Turnos, cada día
muestra "Ausentes: Nombre (Motivo)" y la persona aparece con "—" en lugar de horas.

## Facturación con monto (todo sin IVA)
- Pestaña de facturas: Mano de obra / Repuestos / Cargos directos / Total, y totales por facturar y facturado.
- Al cargar el N.º de factura se guarda el monto (por defecto el total; se puede corregir). Migración 036.
- Cargos directos = compras directas y servicios de terceros entregados en la OT. Se restan de "Repuestos" (el total no cambia).
- Informes: tarjeta de cargos directos (con costo y margen), tercera porción en la torta y tercera serie en las barras.

## Cargos directos en la OT
Panel de repuestos de la OT → "Cargo directo": comprobante, precio de compra y precio de venta, sin IVA.

## Pedir repuestos
- OT: el módulo estaba apagado por defecto; la migración 036 lo pasa a "con confirmación" si nunca se tocó.
- Turno: nuevo bloque "Repuestos del turno" en el detalle del turno (Turnos).

## Presupuestos sin turno (menú Agenda → Presupuestos)
Para clientes que piden presupuesto antes de tener turno u OT (migración 037; usa los permisos de Turnos).
- Se carga cliente, CUIT, domicilio, contacto, unidad, dominio, descripción, condición de venta, validez y los renglones
  (cantidad, detalle, precio unitario), cada uno como repuesto, mano de obra o cargo directo. Todo sin IVA.
- Número `00000048-1` = correlativo + versión. "Nueva versión" copia el presupuesto para ampliarlo o cambiarlo; los cerrados no se editan.
- Estados: Solicitado → Enviado → Aprobado / Aprobó una parte (con monto) / Rechazado (con motivo) / Anulado. Marca "Vencido" si pasó la validez.
- "Ver / descargar PDF" arma el documento con el formato del taller (encabezado, datos, renglones, nota, total, validez).
- Si el cliente aprueba, "Generar turno…" crea el turno con los datos del presupuesto y los deja vinculados.
- Buscador en el formulario: al escribir nombre, CUIT o patente sugiere clientes y sus unidades y completa los datos. Si el cliente
  (o la unidad) no existe, se crea en Clientes y unidades con lo ingresado; si existe, solo se completan los datos que estaban vacíos.
- Clientes y unidades guarda también domicilio, Ing. Brutos y condición de venta del cliente (migración 038), tanto al crear/editar
  el cliente ahí como al cargar un presupuesto. El buscador del presupuesto los trae y completa solos.

## Importes y cargos directos desde Facturación
En Facturación (Tablero de procesos), cada OT tiene el botón **Cargar importes** (ya no hace falta pasar por OT → Modificar):
- **Mano de obra y repuestos:** se cargan acá, sin IVA.
- **Cargos directos = compras.** Cada compra lleva tipo (repuesto directo, trabajo de terceros, trabajos varios u otros; en "Otros" la
  descripción es obligatoria), empresa/proveedor, CUIT, dónde se compró, comprobante (opcional) y descripción. Una compra tiene una lista de
  ítems (cantidad, detalle, precio de compra y precio de venta, por unidad). Se pueden editar y quitar (con motivo). El buscador de empresa
  completa CUIT y lugar con los proveedores ya usados. Migración 039.
- Las compras suman al total como cargos directos (en informes y gráficos con el resto) y muestran costo y margen.
- Una OT con factura cargada no se modifica: primero se quita la factura.
- Arreglo: al entrar directo a la pestaña Facturación (menú lateral) la lista no se cargaba hasta cambiar de pestaña.

## Garantía y claims
- Lo que es garantía se carga como garantía: en una OT de garantía, Cargar importes tiene dos bloques, **A cargo del cliente** y **Garantía**
  (mano de obra y repuestos de cada uno), y cada compra se puede marcar "Es garantía". Lo de garantía no entra en el total que se le factura al cliente.
- La garantía se reclama a la marca en un **claim con número**. Un claim agrupa varias garantías (varias OT): al cargar el N.º de claim
  en una OT, si el claim ya existe la OT se suma a él y si no, se crea. El modal muestra las otras OT del claim y su total.
- La pestaña de facturas muestra en cada OT de garantía su claim (o "Sin claim") y el importe de garantía aparte; el botón **Claims de garantía**
  lista todos los claims con sus OT e importes. Migración 040. Los informes siguen sumando cliente + garantía en el total, como antes.
