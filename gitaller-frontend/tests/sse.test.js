import test from 'node:test'
import assert from 'node:assert/strict'
import { crearParser } from '../src/utils/sse.js'

test('arma eventos completos aunque lleguen cortados y salta el latido', () => {
  const vistos = []
  const push = crearParser((n, d) => vistos.push([n, d]))
  push('retry: 5000\n\nevent: cam')
  push('bios\ndata: {"ot":3,"tur')
  push('nos":1}\n\n: latido\n\n')
  push('event: cambios\r\ndata: {"ot":4}\r\n\r\n')
  assert.deepEqual(vistos, [['cambios', { ot: 3, turnos: 1 }], ['cambios', { ot: 4 }]])
})

test('ignora datos que no son JSON sin romperse', () => {
  const vistos = []
  const push = crearParser((n, d) => vistos.push(d))
  push('event: x\ndata: hola\n\nevent: x\ndata: {"a":1}\n\n')
  assert.deepEqual(vistos, [{ a: 1 }])
})
