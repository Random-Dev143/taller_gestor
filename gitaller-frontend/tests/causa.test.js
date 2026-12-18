import test from 'node:test'
import assert from 'node:assert/strict'
import { pedirCausa, cerrarCausa, useCausa, codificarCausa } from '../src/composables/useCausa.js'

test('pedirCausa abre el cuadro y devuelve lo que se escribe', async () => {
  const p = pedirCausa('La OT ya fue controlada', '123')
  assert.equal(useCausa().abierto, true)
  assert.equal(useCausa().ot, '123')
  cerrarCausa('Error de tipeo')
  assert.equal(await p, 'Error de tipeo')
  assert.equal(useCausa().abierto, false)
})

test('cancelar devuelve null y un segundo pedido simultáneo se cancela solo', async () => {
  const a = pedirCausa('uno')
  assert.equal(await pedirCausa('dos'), null)
  cerrarCausa(null)
  assert.equal(await a, null)
})

test('la causa se codifica para viajar en un encabezado (acentos, comillas y símbolos)', () => {
  const t = 'Corrección “km” — 100%'
  assert.equal(decodeURIComponent(codificarCausa(`  ${t}  `)), t)
  assert.match(codificarCausa(t), /^[\x20-\x7e]+$/)
})
