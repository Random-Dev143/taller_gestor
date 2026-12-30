import test from 'node:test'
import assert from 'node:assert/strict'
import { crearRastreador, leerCortes, guardarCorte, textoDuracion } from '../src/utils/cortesConexion.js'

const almacenFalso = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) } }

test('un corte empieza con el primer fallo y termina con el primer éxito', () => {
  let t = 1_700_000_000_000
  const guardados = [], enviados = []
  const r = crearRastreador({ ahora: () => t, guardar: (c) => guardados.push(c), enviar: (c) => enviados.push(c), pantalla: () => '/turnos' })
  assert.equal(r.exito(), null)                       // sin corte abierto no pasa nada
  r.fallo('Failed to fetch'); t += 4000; r.fallo('otro motivo')
  assert.equal(r.abierto().intentos, 2)
  assert.equal(r.abierto().motivo, 'Failed to fetch')  // queda el motivo del primero
  t += 26_000
  const c = r.exito()
  assert.equal(c.segundos, 30); assert.equal(c.intentos, 2); assert.equal(c.pantalla, '/turnos')
  assert.equal(guardados.length, 1); assert.equal(enviados.length, 1)
  assert.equal(r.abierto(), null); assert.equal(r.exito(), null)
})
test('se guardan los últimos 30 en este equipo', () => {
  const a = almacenFalso()
  for (let i = 0; i < 35; i++) guardarCorte({ i }, a)
  const l = leerCortes(a)
  assert.equal(l.length, 30); assert.equal(l[0].i, 34)
  assert.deepEqual(leerCortes({ getItem: () => 'basura' }), [])
})
test('duración legible', () => {
  assert.equal(textoDuracion(45), '45 s'); assert.equal(textoDuracion(125), '2 min 5 s'); assert.equal(textoDuracion(7380), '2 h 3 min')
})
