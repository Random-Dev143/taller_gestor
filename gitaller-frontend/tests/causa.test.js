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

test('un segundo pedido simultáneo espera su turno (no se cancela) y cancelar devuelve null', async () => {
  const a = pedirCausa('uno', '1')
  const b = pedirCausa('dos', '2')
  assert.equal(useCausa().ot, '1')
  cerrarCausa(null)
  assert.equal(await a, null)
  assert.equal(useCausa().abierto, true)   // ahora le toca al segundo
  assert.equal(useCausa().ot, '2')
  cerrarCausa('Segunda causa')
  assert.equal(await b, 'Segunda causa')
})

test('la causa de una OT sirve para los pedidos siguientes de la misma OT, sin volver a preguntar', async () => {
  const a = pedirCausa('x', '900')
  cerrarCausa('Informe tardío')
  assert.equal(await a, 'Informe tardío')
  assert.equal(await pedirCausa('x', '900'), 'Informe tardío')
  assert.equal(useCausa().abierto, false)
})

test('la causa se codifica para viajar en un encabezado (acentos, comillas y símbolos)', () => {
  const t = 'Corrección “km” — 100%'
  assert.equal(decodeURIComponent(codificarCausa(`  ${t}  `)), t)
  assert.match(codificarCausa(t), /^[\x20-\x7e]+$/)
})
