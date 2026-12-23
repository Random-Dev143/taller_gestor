import test from 'node:test'
import assert from 'node:assert/strict'
import { parsearExtracto, fechaIso } from '../src/utils/extractoBancario.js'
import { hojaIvaVentas, hojaDiario, hojasCierre } from '../src/utils/contabilidadHojas.js'

test('fechaIso entiende dd/mm/aaaa y aaaa-mm-dd', () => {
  assert.equal(fechaIso('05/12/2026'), '2026-12-05'); assert.equal(fechaIso('5-1-26'), '2026-01-05'); assert.equal(fechaIso('2026-12-05'), '2026-12-05'); assert.equal(fechaIso('hola'), '')
})
test('parsearExtracto con importe con signo y coma decimal', () => {
  const r = parsearExtracto('Fecha;Descripción;Importe\n05/12/2026;Transferencia recibida;1.234,56\n06/12/2026;Comisión;-12,34')
  assert.deepEqual(r.errores, [])
  assert.deepEqual(r.filas.map((f) => [f.fecha, f.importe]), [['2026-12-05', 1234.56], ['2026-12-06', -12.34]])
})
test('parsearExtracto con débito y crédito separados', () => {
  const r = parsearExtracto('Fecha,Concepto,Débito,Crédito\n05/12/2026,Pago,100.50,\n06/12/2026,Cobro,,200')
  assert.deepEqual(r.filas.map((f) => f.importe), [-100.5, 200])
})
test('parsearExtracto avisa las líneas que no entiende y no se rompe con comillas', () => {
  const r = parsearExtracto('05/12/2026;"Pago; con punto y coma";-50\nmal;x;1\n07/12/2026;ok;abc')
  assert.equal(r.filas.length, 1); assert.equal(r.filas[0].descripcion, 'Pago; con punto y coma'); assert.equal(r.errores.length, 2)
})
test('hojaIvaVentas agrega una columna por alícuota y la fila de totales', () => {
  const h = hojaIvaVentas({ alicuotas: [10.5, 21], filas: [{ fecha: '2026-12-01', tipo: 'FA', numero: '1', cliente: 'A', cuit: '', neto_por: { 21: 100 }, iva_por: { 21: 21 }, no_gravado: 0, total: 121 }], totales: { neto_por: { 10.5: 0, 21: 100 }, iva_por: { 10.5: 0, 21: 21 }, no_gravado: 0, total: 121 } })
  assert.deepEqual(h.columnas.map((c) => c.t).slice(5, 9), ['Neto 10.5%', 'IVA 10.5%', 'Neto 21%', 'IVA 21%'])
  assert.equal(h.filas.at(-1).cliente, 'TOTALES')
  assert.equal(h.columnas[7].v(h.filas[0]), 100)
})
test('hojaDiario aplana las líneas y marca los contraasientos', () => {
  const h = hojaDiario([{ numero: 1, fecha: '2026-12-01', descripcion: 'x', estado: 'anulado', lineas: [{ codigo: '1', cuenta: 'A', debe: 5, haber: 0 }, { codigo: '2', cuenta: 'B', debe: 0, haber: 5 }] }])
  assert.equal(h.filas.length, 2); assert.equal(h.filas[0].estado, 'Contraasentado')
})
test('hojasCierre omite las hojas vacías', () => {
  const vacio = { alicuotas: [], filas: [], totales: { neto_por: {}, iva_por: {}, no_gravado: 0, total: 0, perc_iva: 0, perc_iibb: 0, otros_tributos: 0 } }
  const hs = hojasCierre({ hasta: '2026-12-31', posicion_iva: { debito_fiscal: 0, credito_fiscal: 0, saldo_tecnico: 0, percepciones_iva: 0, a_pagar: 0, a_favor: 0 }, iva_ventas: vacio, iva_compras: vacio, diario: [], balance: { filas: [], total_debe: 0, total_haber: 0, total_deudor: 0, total_acreedor: 0 }, resultados: { ingresos: [], egresos: [], total_ingresos: 0, total_egresos: 0, resultado: 0 }, tesoreria: [], arqueos: [], cheques_en_cartera: [], cheques_emitidos_pendientes: [], clientes_con_saldo: [], proveedores_con_saldo: [] })
  assert.ok(hs.every((h) => h.filas.length)); assert.ok(hs.find((h) => h.nombre === 'Posición IVA'))
})
