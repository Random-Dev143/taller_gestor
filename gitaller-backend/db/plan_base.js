'use strict';
// Plan de cuentas base para un taller (el contador lo ajusta desde Contabilidad → Plan de cuentas).
// `rol` es el "puesto" que cumple la cuenta para los asientos automáticos: si se cambia el código o el nombre, el rol sigue siendo el mismo.
// tipo: activo | pasivo | patrimonio | ingreso | egreso. Las cuentas con imputable = 0 son rubros (solo agrupan).
module.exports = [
    ['1', 'ACTIVO', 'activo', 0, null], ['1.1', 'Activo corriente', 'activo', 0, null],
    ['1.1.01', 'Caja y bancos', 'activo', 0, null],
    ['1.1.01.01', 'Caja efectivo', 'activo', 1, 'caja'], ['1.1.01.02', 'Banco cuenta corriente', 'activo', 1, 'banco'],
    ['1.1.02', 'Valores a depositar (cheques en cartera)', 'activo', 1, 'valores_depositar'],
    ['1.1.03', 'Tarjetas a cobrar', 'activo', 1, 'tarjetas'],
    ['1.1.04', 'Deudores por ventas', 'activo', 1, 'deudores'],
    ['1.1.05', 'IVA crédito fiscal', 'activo', 1, 'iva_credito'],
    ['1.1.06', 'Retenciones y percepciones sufridas', 'activo', 1, 'retenciones_sufridas'],
    ['1.1.07', 'Percepciones de compras a favor', 'activo', 1, 'percepciones_compras'],
    ['1.1.08', 'Mercaderías (repuestos)', 'activo', 1, 'mercaderias'],
    ['2', 'PASIVO', 'pasivo', 0, null], ['2.1', 'Pasivo corriente', 'pasivo', 0, null],
    ['2.1.01', 'Proveedores', 'pasivo', 1, 'proveedores'],
    ['2.1.02', 'IVA débito fiscal', 'pasivo', 1, 'iva_debito'],
    ['2.1.03', 'Cheques emitidos pendientes', 'pasivo', 1, 'cheques_emitidos'],
    ['2.1.04', 'Retenciones a depositar', 'pasivo', 1, 'retenciones_practicadas'],
    ['2.1.05', 'Sueldos y cargas sociales a pagar', 'pasivo', 1, 'sueldos_pagar'],
    ['2.1.06', 'Impuestos a pagar', 'pasivo', 1, 'impuestos_pagar'],
    ['3', 'PATRIMONIO NETO', 'patrimonio', 0, null],
    ['3.1.01', 'Capital', 'patrimonio', 1, 'capital'], ['3.1.02', 'Resultados acumulados', 'patrimonio', 1, 'resultados_acumulados'],
    ['4', 'INGRESOS', 'ingreso', 0, null],
    ['4.1.01', 'Ventas de servicios y repuestos', 'ingreso', 1, 'ventas'],
    ['4.1.02', 'Ventas pendientes de facturar (comprobantes X)', 'ingreso', 1, 'ventas_x'],
    ['4.1.03', 'Otros ingresos', 'ingreso', 1, 'otros_ingresos'],
    ['5', 'EGRESOS', 'egreso', 0, null],
    ['5.1.01', 'Compras de repuestos', 'egreso', 1, 'compras'],
    ['5.2.01', 'Gastos generales', 'egreso', 1, 'gastos'],
    ['5.2.02', 'Sueldos y cargas sociales', 'egreso', 1, 'sueldos'],
    ['5.2.03', 'Alquileres', 'egreso', 1, null],
    ['5.2.04', 'Servicios (luz, gas, internet)', 'egreso', 1, null],
    ['5.2.05', 'Gastos y comisiones bancarias', 'egreso', 1, 'gastos_bancarios'],
    ['5.2.06', 'Diferencias de caja', 'egreso', 1, 'diferencias_caja'],
    ['5.2.07', 'Impuestos y tasas', 'egreso', 1, null]
];
