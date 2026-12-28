import test from 'node:test'
import assert from 'node:assert/strict'
import { textoSeguimiento, TIPOS_SEGUIMIENTO } from '../src/utils/crm.js'

test('la llamada de confirmación de turno es un tipo propio, separado de las encuestas', () => {
  assert.equal(textoSeguimiento('turno'), 'Confirmar turno')
  assert.notEqual(textoSeguimiento('turno'), textoSeguimiento('encuesta'))
  assert.ok(TIPOS_SEGUIMIENTO.turno && TIPOS_SEGUIMIENTO.encuesta)
})
