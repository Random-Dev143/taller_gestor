import test from 'node:test'
import assert from 'node:assert/strict'
import { causaReciente, recordarCausa, olvidarCausas } from '../src/composables/useCausa.js'

test('la causa escrita vale para esa OT durante dos minutos y no para otra', () => {
  olvidarCausas()
  const t0 = 1_000_000
  assert.equal(causaReciente('100', t0), null)
  recordarCausa('100', 'Informe tardío', t0)
  assert.equal(causaReciente('100', t0 + 60_000), 'Informe tardío')
  assert.equal(causaReciente('101', t0 + 60_000), null)
  assert.equal(causaReciente('100', t0 + 121_000), null)
})
test('una causa vacía o sin OT no se recuerda', () => {
  olvidarCausas()
  recordarCausa('100', '')
  recordarCausa('', 'algo')
  assert.equal(causaReciente('100'), null)
  assert.equal(causaReciente(''), null)
})
