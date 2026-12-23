import test from 'node:test'
import assert from 'node:assert/strict'
import { crearDetector, sacarDeCampo } from '../src/utils/escaner.js'

// Simula teclear un texto con `paso` ms entre teclas, y lo termina con Enter.
const tipear = (d, texto, paso, inicio = 1000, fin = 'Enter') => {
  let t = inicio, r = null
  for (const c of texto) { r = d.tecla(c, t); t += paso }
  return d.tecla(fin, t)
}

test('un lector (5 ms por tecla) + Enter es una lectura', () => {
  assert.deepEqual(tipear(crearDetector(), '5801-123.456', 5), { escaneo: '5801-123.456' })
})

test('una persona tipeando (150 ms por tecla) no es una lectura', () => {
  assert.equal(tipear(crearDetector(), '5801123456', 150), null)
})

test('un lector que termina con Tab también cuenta', () => {
  assert.deepEqual(tipear(crearDetector(), 'ABC12345', 10, 0, 'Tab'), { escaneo: 'ABC12345' })
})

test('texto muy corto no es lectura (p. ej. "12" y Enter)', () => {
  assert.equal(tipear(crearDetector(), '12', 5), null)
})

test('una pausa larga en el medio descarta lo anterior: queda lo que vino después', () => {
  const d = crearDetector()
  d.tecla('X', 0); d.tecla('Y', 10)
  const r = tipear(d, 'ABCDE', 5, 5000)
  assert.deepEqual(r, { escaneo: 'ABCDE' })
})

test('teclas especiales (Shift, flechas) no cortan la ráfaga', () => {
  const d = crearDetector()
  let t = 0
  for (const k of ['A', 'Shift', 'B', 'ArrowLeft', 'C', 'D', 'E']) { d.tecla(k, t); t += 5 }
  assert.deepEqual(d.tecla('Enter', t), { escaneo: 'ABCDE' })
})

test('dos lecturas seguidas se separan', () => {
  const d = crearDetector()
  assert.deepEqual(tipear(d, 'AAAA1111', 5, 0), { escaneo: 'AAAA1111' })
  assert.deepEqual(tipear(d, 'BBBB2222', 5, 500), { escaneo: 'BBBB2222' })
})

test('Enter solo no hace nada', () => {
  assert.equal(crearDetector().tecla('Enter', 0), null)
})

test('sacarDeCampo quita el código escrito al final del campo y avisa', () => {
  let avisos = 0
  const el = { value: 'hola5801-123', dispatchEvent: () => { avisos++ } }
  assert.equal(sacarDeCampo(el, '5801-123'), true)
  assert.equal(el.value, 'hola')
  assert.equal(avisos, 1)
  assert.equal(sacarDeCampo({ value: 'otra cosa', dispatchEvent() {} }, 'XYZ'), false)
  assert.equal(sacarDeCampo(null, 'XYZ'), false)
})
