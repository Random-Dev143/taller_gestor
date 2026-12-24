# Finanzas: comprobantes, cobranzas y cuentas corrientes

Pantalla **Administración → Cuentas corrientes y comprobantes** (`/finanzas`). Todo lo que cambia de un taller a otro se edita en la pestaña **Configuración** (emisor, puntos de venta, IVA, plazos, días de gracia, bloqueos); no hay nada fijo en el código.

## Comprobantes
- **Factura A/B, notas de crédito y débito**: hoy se *registran* con el número de la factura emitida en el otro sistema (la emisión directa con ARCA es la etapa siguiente). Entran a la cuenta corriente del cliente.
- **Comprobante X (no fiscal)**: numeración interna correlativa por punto de venta. No pasa por ARCA ni entra al Libro IVA. Sirve para ventas chicas o clientes en cuenta corriente.
- **Facturar X juntos**: se tildan varios X del mismo cliente y se arma un borrador de factura A o B. Al emitir la factura, los X pasan a «facturado», la deuda no se duplica y las cobranzas ya imputadas pasan a la factura.
- Una factura registrada no se borra: se anula con motivo (si no tiene cobranzas imputadas).

## Cobranzas
Recibo interno correlativo (R-00000001). Se imputa solo a lo más viejo o a mano; lo que sobra queda como saldo a favor. Se puede anular con motivo y bajar el recibo en PDF.

## Deuda, aviso y bloqueo
- **Aviso** (automático): deuda vencida con más atraso que los días de gracia, o límite de crédito superado. No frena nada.
- **Bloqueo** (manual, con motivo): solo lo atiende quien tiene el permiso «finanzas_bloquear». Al crear una OT o un presupuesto para un cliente bloqueado, el servidor responde 409.
- Límite de crédito, plazo y condición frente al IVA se ajustan por cliente desde la cuenta corriente.

## Puente con Facturación por OT
Al cargar el N.º de factura de una OT (tablero de procesos) se crea el comprobante en la cuenta corriente con el IVA por defecto; al quitarla se anula (409 si ya tiene cobranzas).

## Permisos
`finanzas_ver`, `finanzas_gestionar`, `finanzas_cobrar`, `finanzas_bloquear`, `finanzas_configurar`.

## Datos
Migración `049_finanzas`: columnas nuevas en `clientes` y tablas `fin_config`, `fin_comprobantes`, `fin_comprobante_items`, `fin_cobranzas`, `fin_imputaciones`. Revisar con el contador las reglas fiscales (clase A/B, alícuotas) antes de usar la emisión con ARCA.

---

## Compras, Tesorería y Contabilidad (1.0.0)

**Compras y proveedores** (`/compras`): comprobantes de compra (FA/FB/FC, NC, ND, recibos) con IVA por alícuota y percepciones, agenda de pagos por vencimiento, pagos con efectivo, transferencia, cheque propio, cheque de terceros (endoso) y retenciones; imputación automática por vencimiento. Un pago en efectivo no puede dejar la caja en negativo. Funciona aunque el módulo de repuestos esté apagado.

**Tesorería** (`/tesoreria`): cajas y bancos, movimientos (ingresos, egresos, transferencias), arqueo diario con diferencia, extracto bancario (CSV) con conciliación automática y manual, y cheques en cartera/diferidos (depositar, debitar, rechazar; un rechazo reabre la deuda del cliente).

**Contabilidad** (`/contabilidad`): partida doble. Los asientos se generan solos desde ventas, X, cobranzas, cheques, compras, pagos y movimientos de caja; si la operación se anula se genera el contraasiento. Libro diario, mayor, sumas y saldos, estado de resultados, Libro IVA ventas/compras y posición de IVA. Plan de cuentas editable: cada cuenta puede tener un *rol* que usa el sistema para armar los asientos. Los asientos manuales se corrigen con contraasiento.

**Cierres**: solo se cierran meses terminados y sin operaciones sin contabilizar. Un período cerrado rechaza operaciones con fecha en él; reabrir pide motivo. El *paquete del contador* se descarga en Excel (IVA, diario, balance, resultados, saldos de tesorería, arqueos, cheques, deudores y acreedores).

---

## Mostrador, rentabilidad y repuestos (1.0.0, etapa 4)

**Venta de mostrador** (Finanzas › Mostrador): venta de repuestos sin OT. Se arma con piezas del catálogo (precio de venta vigente, editable) o renglones libres. Descuenta el stock por FIFO y guarda el costo real, emite un comprobante X (o una factura con su número) y, si es de contado, registra el cobro en la caja o banco elegido; a cuenta corriente solo si el cliente la tiene habilitada. A un cliente bloqueado por deuda no se le vende (con el mismo permiso especial que en OT y presupuestos). Anular devuelve el stock y anula el comprobante y el cobro. Permiso: `mostrador_vender`.

**Rentabilidad** (Finanzas › Rentabilidad): por OT, cliente, tipo de servicio o mes. Ingreso = repuestos + mano de obra − descuentos (con lo reclamado por garantía). Costo de repuestos = costo real del stock entregado + compras directas; costo de mano de obra = horas trabajadas × *costo de la hora* (Configuración › Costos). Muestra aparte el margen del mostrador.

**Presupuestos con repuestos del catálogo**: un renglón de repuesto puede ser una pieza del catálogo (toma precio y detalle). Al aprobarse, «Pasar repuestos a la OT» crea los pedidos en la OT (los escritos a mano van «en criollo» para que repuestos les ponga el código); cada renglón se pasa una sola vez y el precio final lo fija el catálogo al entregar. Al generar el turno, los repuestos quedan en la lista del turno.

**Estado de cuenta en la ficha y el CRM**: saldo, vencido, aviso o bloqueo del cliente en el legajo de la unidad y en la tarjeta de llamada del CRM.

**Repuestos sugeridos por servicio** (CRM › legajo de la unidad): con lo que se usó en servicios anteriores del mismo modelo (o de la flota, si hay pocos) y lo del último servicio de la unidad: cantidad habitual, cuántas veces se usó, stock y precio de hoy.

---

## PDF del presupuesto (modelo del taller)

El PDF reproduce al detalle la hoja MODELO del Excel del taller: A4 vertical, mismos márgenes y proporciones de columnas, nombre de la empresa en Times New Roman azul, franjas celestes (#CCFFFF) en «PRESUPUESTO / N° / CANTIDAD / DETALLE / P.UNIT. / IMPORTE», franja azul claro (#DCE6F1) en el total, líneas finas negras, letra Calibri 12 en negrita, los 22 renglones del modelo (los que sobran quedan en blanco) y «NOTA:» subrayado. Si hay más de 22 renglones, sigue en otra hoja repitiendo el encabezado de la tabla. El nombre de la empresa sale de Configuración › Nombre del taller y la línea de localidad (la de «SAN LUIS -CAPITAL») de Configuración › Dirección. La letra es Carlito (libre, SIL OFL), que tiene las mismas medidas que Calibri.

## Presupuesto asociado a una OT

- El presupuesto tiene un campo opcional **OT asociada** (`presupuestos.ot`). Tiene que existir y ser de la misma unidad (patente) que el presupuesto.
- Al guardar con OT, o al usar **Asociar a una OT…** / **Guardar PDF en el legajo** en el detalle, o al marcar **Aprobó** / **Aprobó una parte** indicando la OT, la pantalla arma el PDF y el servidor lo guarda en el legajo digital de la OT (`POST /api/presupuestos/:id/legajo`). Aparece en el legajo de la unidad, sin descargar ni subir nada a mano.
- Requiere el permiso `ot_documento_subir` para guardar el PDF (sin él solo se asocia) y la carpeta de documentos configurada.
- Si la OT ya tenía un presupuesto, el nuevo entra como **revisión** con el número del presupuesto como motivo. Al aprobar, aprobar en parte o rechazar el presupuesto, el estado y el monto del documento del legajo se actualizan solos.
- Los repuestos del presupuesto se pasan a la OT asociada sin volver a preguntar el número.
- Migración 053: `presupuestos.ot` y `presupuestos.documento_id`.
