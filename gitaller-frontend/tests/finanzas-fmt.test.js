import test from 'node:test'
import assert from 'node:assert/strict'
import { totalesItems, fechaCorta } from '../src/utils/finanzasFmt.js'

test('totalesItems calcula neto, IVA y total por ítem', () => {
  const t = totalesItems([{ cantidad: 2, precio_unitario: 1000, alicuota: 21 }, { cantidad: 1, precio_unitario: 500, alicuota: 10.5 }])
  assert.deepEqual(t, { neto: 2500, iva: 472.5, total: 2972.5 })
})
test('totalesItems tolera datos vacíos', () => {
  assert.deepEqual(totalesItems([{ cantidad: '', precio_unitario: undefined, alicuota: 21 }]), { neto: 0, iva: 0, total: 0 })
})
test('fechaCorta pasa de ISO a dd/mm/aaaa', () => {
  assert.equal(fechaCorta('2026-12-23'), '23/12/2026'); assert.equal(fechaCorta(''), '')
})
