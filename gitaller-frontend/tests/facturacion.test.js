import test from 'node:test'
import assert from 'node:assert/strict'
import { estadoFacturacion, puedeEntregar, puedeFacturarOt, totales } from '../src/utils/facturacion.js'

const base = { controlada: true, facturada: false, cuenta_corriente: false, entregada: false, alerta: false, monto_total: 100 }

test('sin controlar: falta controlar, no se factura ni se entrega', () => {
  const f = { ...base, controlada: false }
  assert.equal(estadoFacturacion(f).clave, 'a_controlar')
  assert.equal(puedeFacturarOt(f), false)
  assert.equal(puedeEntregar(f), false)
})

test('controlada sin C/C y sin factura: alerta roja y no se entrega', () => {
  const f = { ...base, alerta: true }
  assert.deepEqual([estadoFacturacion(f).clave, estadoFacturacion(f).clase], ['alerta', 'est--rojo'])
  assert.equal(puedeFacturarOt(f), true)
  assert.equal(puedeEntregar(f), false)
})

test('con cuenta corriente se entrega sin factura (se factura después)', () => {
  const f = { ...base, cuenta_corriente: true }
  assert.equal(estadoFacturacion(f).clave, 'listo_cc')
  assert.equal(puedeEntregar(f), true)
})

test('facturada: lista para entregar, en verde', () => {
  const f = { ...base, facturada: true }
  assert.deepEqual([estadoFacturacion(f).clave, estadoFacturacion(f).clase], ['listo', 'est--verde'])
  assert.equal(puedeEntregar(f), true)
})

test('entregada sin factura sigue pendiente de facturar; entregada y facturada se cierra', () => {
  assert.equal(estadoFacturacion({ ...base, cuenta_corriente: true, entregada: true }).clave, 'entregada_sin_factura')
  assert.equal(estadoFacturacion({ ...base, facturada: true, entregada: true }).clave, 'cerrada')
  assert.equal(puedeEntregar({ ...base, facturada: true, entregada: true }), false)
})

test('totales: por facturar solo cuenta lo controlado', () => {
  const t = totales([{ ...base, monto_total: 100.5 }, { ...base, controlada: false, monto_total: 50 }, { ...base, facturada: true, monto_total: 30 }])
  assert.deepEqual(t, { por_facturar: 100.5, facturado: 30 })
  assert.deepEqual(totales(null), { por_facturar: 0, facturado: 0 })
})
