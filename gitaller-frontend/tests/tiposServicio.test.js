import test from 'node:test'
import assert from 'node:assert/strict'
import { gruposTipoServicio, CATEGORIAS_TIPO_SERVICIO } from '../src/utils/tiposServicio.js'

test('los tipos de servicio se agrupan por categoría y la pre-entrega usa el nombre de la marca', () => {
  const grupos = gruposTipoServicio('MARCAX')
  assert.deepEqual(grupos.map(g => g.clave).sort(), Object.keys(CATEGORIAS_TIPO_SERVICIO).sort())
  const todos = grupos.flatMap(g => g.tipos)
  assert.equal(todos.length, 13)
  assert.equal(todos.find(t => t.valor === 'pre_entrega_fabrica').texto, 'Pre-entrega cargo MARCAX')
  assert.equal(grupos.find(g => g.clave === 'servicio').tipos.length, 5)
  assert.equal(new Set(todos.map(t => t.valor)).size, 13)
})
