import test from 'node:test'
import assert from 'node:assert/strict'
import { sinCodigo } from '../src/utils/repuestos.js'

test('un pedido de catálogo sin pieza y todavía abierto está "sin código"', () => {
  assert.equal(sinCodigo({ tipo_cargo: 'Catalogo', catalogo_id: null, estado: 'solicitado' }), true)
  assert.equal(sinCodigo({ tipo_cargo: 'Catalogo', catalogo_id: 7, estado: 'solicitado' }), false)
  assert.equal(sinCodigo({ tipo_cargo: 'Compra_Directa', catalogo_id: null, estado: 'solicitado' }), false)
  assert.equal(sinCodigo({ tipo_cargo: 'Catalogo', catalogo_id: null, estado: 'anulado' }), false)
})
