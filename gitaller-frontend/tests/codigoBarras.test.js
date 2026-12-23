import test from 'node:test'
import assert from 'node:assert/strict'
import { code128, simbolos, codificable, decodificar, barras, modulosDe } from '../src/utils/codigoBarras.js'

test('símbolos conocidos de Code 128', () => {
  assert.equal(modulosDe(104), '11010010000')            // inicio B
  assert.equal(modulosDe(105), '11010011100')            // inicio C
  assert.equal(modulosDe(0), '11011001100')              // espacio
  assert.equal(modulosDe(106), '1100011101011')          // stop
})

test('la tabla tiene 107 símbolos distintos de 11 módulos (13 el stop)', () => {
  const vistos = new Set()
  for (let v = 0; v < 107; v++) {
    const m = modulosDe(v)
    assert.equal(m.length, v === 106 ? 13 : 11, `largo del símbolo ${v}`)
    assert.ok(!vistos.has(m), `símbolo repetido ${v}`)
    vistos.add(m)
    if (v !== 106) {
      // Cada símbolo empieza con barra y termina con espacio... salvo el stop; y tiene 3 barras.
      assert.equal((m.match(/1+/g) || []).length, 3, `barras del símbolo ${v}`)
    }
  }
})

test('el dígito de control del ejemplo clásico PJJ123C', () => {
  // Inicio B (104) + P J J 1 2 3 C → suma ponderada mod 103
  const v = simbolos('PJJ123C')
  assert.equal(v[0], 104)
  assert.deepEqual(v.slice(1, -1), [48, 42, 42, 17, 18, 19, 35])
  assert.equal(v.at(-1), (104 + 48 * 1 + 42 * 2 + 42 * 3 + 17 * 4 + 18 * 5 + 19 * 6 + 35 * 7) % 103)
})

test('solo dígitos y par: usa el subconjunto C (más corto)', () => {
  const c = simbolos('1234567890')
  assert.equal(c[0], 105)
  assert.equal(c.length, 1 + 5 + 1)
  assert.equal(simbolos('123')[0], 104)                 // impar: subconjunto B
})

test('ida y vuelta: lo que se codifica se lee igual', () => {
  for (const t of ['5801-123.456', 'A', 'UB-12', '779123456789', 'Hola Mundo 123', '0123', 'np~}{']) {
    assert.equal(decodificar(code128(t)), t, t)
  }
})

test('un módulo alterado se detecta (control)', () => {
  const m = code128('ABC123')
  const roto = m.slice(0, 15) + (m[15] === '1' ? '0' : '1') + m.slice(16)
  assert.notEqual(decodificar(roto), 'ABC123')
})

test('rechaza texto vacío, con tildes o demasiado largo', () => {
  assert.equal(codificable(''), false)
  assert.equal(codificable('ñandú'), false)
  assert.equal(codificable('x'.repeat(81)), false)
  assert.throws(() => code128('ñ'))
})

test('barras(): tramos coherentes con la cadena de módulos', () => {
  const { barras: b, modulos } = barras('AB12')
  assert.equal(modulos, code128('AB12').length)
  assert.equal(b.reduce((s, x) => s + x.w, 0), (code128('AB12').match(/1/g) || []).length)
  assert.equal(b[0].x, 0)
})
