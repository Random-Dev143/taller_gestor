import test from 'node:test'
import assert from 'node:assert/strict'
import { claveDeUsuario, leerAbiertos, guardarAbiertos } from '../src/utils/menuPlegable.js'

const almacenFalso = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) } }

test('sin nada guardado todas las categorías quedan plegadas', () => {
  assert.deepEqual(leerAbiertos(almacenFalso(), 'k', ['taller', 'crm']), {})
})

test('guarda y recupera solo las abiertas; las cerradas no se guardan', () => {
  const a = almacenFalso()
  guardarAbiertos(a, 'k', { taller: true, crm: false, informes: true })
  assert.deepEqual(leerAbiertos(a, 'k', ['taller', 'crm', 'informes']), { taller: true, informes: true })
})

test('descarta categorías que ya no existen y tolera datos rotos', () => {
  const a = almacenFalso()
  a.setItem('k', JSON.stringify(['taller', 'vieja']))
  assert.deepEqual(leerAbiertos(a, 'k', ['taller']), { taller: true })
  a.setItem('k', '{no es json')
  assert.deepEqual(leerAbiertos(a, 'k', ['taller']), {})
  a.setItem('k', '{"a":1}')
  assert.deepEqual(leerAbiertos(a, 'k', ['a']), {})
})

test('la clave es por usuario y sin usuario no se guarda nada', () => {
  assert.equal(claveDeUsuario({ id: 7 }), 'gitaller.menu.7')
  assert.equal(claveDeUsuario({ email: 'Admin@X.com' }), 'gitaller.menu.admin@x.com')
  assert.equal(claveDeUsuario(null), null)
  const a = almacenFalso(); guardarAbiertos(a, null, { x: true })
  assert.equal(a.getItem(null), null)
})

test('un almacenamiento que falla no rompe el menú', () => {
  const roto = { getItem: () => { throw new Error('bloqueado') }, setItem: () => { throw new Error('lleno') } }
  assert.deepEqual(leerAbiertos(roto, 'k', ['a']), {})
  assert.doesNotThrow(() => guardarAbiertos(roto, 'k', { a: true }))
})
