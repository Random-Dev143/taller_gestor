// Arma las hojas (para Excel y PDF) de los libros contables y del cierre mensual. Funciones puras: reciben lo que devuelve el servidor.
const M = 'moneda'
const aliCol = (prefijo, a, clave) => ({ t: `${prefijo} ${a}%`, v: (f) => f[clave]?.[a] ?? 0, tipo: M })

export function hojaDiario(asientos) {
  const filas = []
  for (const a of asientos || []) for (const l of a.lineas) filas.push({ numero: a.numero, fecha: a.fecha, descripcion: a.descripcion, codigo: l.codigo, cuenta: l.cuenta, debe: l.debe, haber: l.haber, estado: a.contra_de ? 'Contraasiento' : a.estado === 'anulado' ? 'Contraasentado' : '' })
  return { nombre: 'Libro diario', columnas: [{ t: 'Asiento', v: 'numero', tipo: 'entero' }, { t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Código', v: 'codigo' }, { t: 'Cuenta', v: 'cuenta' }, { t: 'Debe', v: 'debe', tipo: M }, { t: 'Haber', v: 'haber', tipo: M }, { t: 'Nota', v: 'estado' }], filas }
}

export function hojaMayor(m) {
  return { nombre: `Mayor ${m.cuenta.codigo}`.slice(0, 31), columnas: [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Asiento', v: 'numero', tipo: 'entero' }, { t: 'Descripción', v: 'descripcion' }, { t: 'Debe', v: 'debe', tipo: M }, { t: 'Haber', v: 'haber', tipo: M }, { t: 'Saldo', v: 'saldo', tipo: M }],
    filas: [{ fecha: '', numero: '', descripcion: 'Saldo inicial', debe: 0, haber: 0, saldo: m.saldo_inicial }, ...m.movimientos] }
}

export function hojaBalance(b) {
  const filas = (b.filas || []).map((f) => ({ ...f, codigo_nombre: `${'  '.repeat(f.nivel - 1)}${f.codigo} ${f.nombre}` }))
  filas.push({ codigo_nombre: 'TOTALES', inicial: '', debe: b.total_debe, haber: b.total_haber, saldo_deudor: b.total_deudor, saldo_acreedor: b.total_acreedor })
  return { nombre: 'Sumas y saldos', columnas: [{ t: 'Cuenta', v: 'codigo_nombre' }, { t: 'Saldo inicial', v: 'inicial', tipo: M }, { t: 'Debe', v: 'debe', tipo: M }, { t: 'Haber', v: 'haber', tipo: M }, { t: 'Saldo deudor', v: 'saldo_deudor', tipo: M }, { t: 'Saldo acreedor', v: 'saldo_acreedor', tipo: M }], filas }
}

export function hojaResultados(r) {
  const filas = [...r.ingresos.map((x) => ({ concepto: `${x.codigo} ${x.nombre}`, tipo: 'Ingreso', importe: x.importe })), { concepto: 'TOTAL INGRESOS', tipo: '', importe: r.total_ingresos },
    ...r.egresos.map((x) => ({ concepto: `${x.codigo} ${x.nombre}`, tipo: 'Egreso', importe: x.importe })), { concepto: 'TOTAL EGRESOS', tipo: '', importe: r.total_egresos }, { concepto: 'RESULTADO DEL PERÍODO', tipo: '', importe: r.resultado }]
  return { nombre: 'Resultados', columnas: [{ t: 'Concepto', v: 'concepto' }, { t: 'Tipo', v: 'tipo' }, { t: 'Importe', v: 'importe', tipo: M }], filas }
}

export function hojaIvaVentas(l) {
  const cols = [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Tipo', v: 'tipo' }, { t: 'Número', v: 'numero' }, { t: 'Cliente', v: 'cliente' }, { t: 'CUIT', v: 'cuit' }]
  for (const a of l.alicuotas) { cols.push(aliCol('Neto', a, 'neto_por'), aliCol('IVA', a, 'iva_por')) }
  cols.push({ t: 'No gravado', v: 'no_gravado', tipo: M }, { t: 'Total', v: 'total', tipo: M })
  const t = l.totales
  const total = { fecha: '', tipo: '', numero: '', cliente: 'TOTALES', cuit: '', neto_por: t.neto_por, iva_por: t.iva_por, no_gravado: t.no_gravado, total: t.total }
  return { nombre: 'Libro IVA ventas', columnas: cols, filas: [...l.filas, total] }
}

export function hojaIvaCompras(l) {
  const cols = [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Tipo', v: 'tipo' }, { t: 'Número', v: 'numero' }, { t: 'Proveedor', v: 'proveedor' }, { t: 'CUIT', v: 'cuit' }]
  for (const a of l.alicuotas) { cols.push(aliCol('Neto', a, 'neto_por'), aliCol('IVA', a, 'iva_por')) }
  cols.push({ t: 'No gravado', v: 'no_gravado', tipo: M }, { t: 'Perc. IVA', v: 'perc_iva', tipo: M }, { t: 'Perc. IIBB', v: 'perc_iibb', tipo: M }, { t: 'Otros tributos', v: 'otros_tributos', tipo: M }, { t: 'Total', v: 'total', tipo: M })
  const t = l.totales
  const total = { fecha: '', tipo: '', numero: '', proveedor: 'TOTALES', cuit: '', neto_por: t.neto_por, iva_por: t.iva_por, no_gravado: t.no_gravado, perc_iva: t.perc_iva, perc_iibb: t.perc_iibb, otros_tributos: t.otros_tributos, total: t.total }
  return { nombre: 'Libro IVA compras', columnas: cols, filas: [...l.filas, total] }
}

export function hojaPosicionIva(p) {
  const filas = [['IVA débito fiscal (ventas)', p.debito_fiscal], ['IVA crédito fiscal (compras)', p.credito_fiscal], ['Saldo técnico', p.saldo_tecnico], ['Percepciones de IVA sufridas', p.percepciones_iva], ['IVA a pagar', p.a_pagar], ['Saldo a favor', p.a_favor]].map(([concepto, importe]) => ({ concepto, importe }))
  return { nombre: 'Posición IVA', columnas: [{ t: 'Concepto', v: 'concepto' }, { t: 'Importe', v: 'importe', tipo: M }], filas }
}

// Todo el cierre mensual, una hoja por tema
export function hojasCierre(p) {
  const hojas = [hojaPosicionIva(p.posicion_iva), hojaIvaVentas(p.iva_ventas), hojaIvaCompras(p.iva_compras), hojaDiario(p.diario), hojaBalance(p.balance), hojaResultados(p.resultados)]
  hojas.push({ nombre: 'Cajas y bancos', columnas: [{ t: 'Tipo', v: 'tipo' }, { t: 'Nombre', v: 'nombre' }, { t: `Saldo al ${p.hasta}`, v: 'saldo_cierre', tipo: M }], filas: p.tesoreria })
  hojas.push({ nombre: 'Arqueos', columnas: [{ t: 'Fecha', v: 'fecha', tipo: 'fecha' }, { t: 'Caja', v: 'tesoreria' }, { t: 'Sistema', v: 'saldo_sistema', tipo: M }, { t: 'Contado', v: 'contado', tipo: M }, { t: 'Diferencia', v: 'diferencia', tipo: M }, { t: 'Observaciones', v: 'observaciones' }], filas: p.arqueos })
  const chq = (nombre, filas) => ({ nombre, columnas: [{ t: 'Número', v: 'numero' }, { t: 'Banco', v: 'banco' }, { t: 'Librador', v: 'librador' }, { t: 'Cobro/Pago', v: 'fecha_pago', tipo: 'fecha' }, { t: 'Importe', v: 'importe', tipo: M }], filas })
  hojas.push(chq('Cheques en cartera', p.cheques_en_cartera), chq('Cheques emitidos', p.cheques_emitidos_pendientes))
  hojas.push({ nombre: 'Saldos de clientes', columnas: [{ t: 'Cliente', v: 'nombre' }, { t: 'CUIT', v: 'cuit' }, { t: 'Saldo', v: 'saldo', tipo: M }, { t: 'Vencido', v: 'vencido', tipo: M }], filas: p.clientes_con_saldo })
  hojas.push({ nombre: 'Saldos de proveedores', columnas: [{ t: 'Proveedor', v: 'nombre' }, { t: 'CUIT', v: 'cuit' }, { t: 'Saldo', v: 'saldo', tipo: M }], filas: p.proveedores_con_saldo })
  return hojas.filter((h) => h.filas.length)
}
