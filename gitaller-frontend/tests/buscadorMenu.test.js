import test from 'node:test'
import assert from 'node:assert/strict'
import { buscarPantallas, normalizar } from '../src/utils/buscadorMenu.js'

const items = [
  { texto: 'Encuestas y NPS', grupo: 'CRM', palabras: 'nps csi encuesta satisfacción' },
  { texto: 'CSI (satisfacción)', grupo: 'Informes y tableros', palabras: 'csi nps encuestas' },
  { texto: 'Turnos', grupo: 'Recepción', palabras: 'agenda calendario' },
  { texto: 'Auditoría', grupo: 'Sistema', palabras: 'bitácora sello' }
]
test('normaliza tildes y mayúsculas', () => { assert.equal(normalizar('  AUDITORÍA '), 'auditoria') })
test('csi trae las pantallas que lo contienen, primero la que lo tiene en el nombre', () => {
  assert.deepEqual(buscarPantallas(items, 'csi').map(i => i.texto), ['CSI (satisfacción)', 'Encuestas y NPS'])
})
test('nps las trae todas las que lo mencionan', () => { assert.deepEqual(buscarPantallas(items, 'NPS').map(i => i.texto), ['Encuestas y NPS', 'CSI (satisfacción)']) })
test('sin tildes y con varias palabras (todas tienen que estar)', () => {
  assert.deepEqual(buscarPantallas(items, 'auditoria sello').map(i => i.texto), ['Auditoría'])
  assert.deepEqual(buscarPantallas(items, 'csi agenda'), [])
})
test('sin texto no hay resultados', () => { assert.deepEqual(buscarPantallas(items, '  '), []) })
