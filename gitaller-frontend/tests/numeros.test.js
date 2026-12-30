import test from 'node:test'
import assert from 'node:assert/strict'
import { analizarNumero, parseNumero } from '../src/utils/numeros.js'

test('formato argentino: punto de miles y coma decimal', () => {
  assert.equal(parseNumero('1.234,56'), 1234.56)
  assert.equal(parseNumero('1.234.567,8'), 1234567.8)
  assert.equal(parseNumero('12,5'), 12.5)
  assert.equal(parseNumero('0,75'), 0.75)
})

test('formato anglosajón: coma de miles y punto decimal', () => {
  assert.equal(parseNumero('1,234.56'), 1234.56)
  assert.equal(parseNumero('1,234,567.8'), 1234567.8)
  assert.equal(parseNumero('12.5'), 12.5)
  assert.equal(parseNumero('0.75'), 0.75)
})

test('sin separadores y con signos, símbolos y espacios', () => {
  assert.equal(parseNumero('1234'), 1234)
  assert.equal(parseNumero('$ 1.234,50'), 1234.5)
  assert.equal(parseNumero('ARS 2.000'), 2000)
  assert.equal(parseNumero('-12,5'), -12.5)
  assert.equal(parseNumero('(12,50)'), -12.5)
  assert.equal(parseNumero('12,50-'), -12.5)
  assert.equal(parseNumero(' 1 234,5 '), 1234.5)
})

test('«1.234» es ambiguo: en automático se toma como miles y se avisa', () => {
  assert.deepEqual(analizarNumero('1.234'), { valor: 1234, ambiguo: true })
  assert.deepEqual(analizarNumero('1,234'), { valor: 1.234, ambiguo: false })   // la coma sola es decimal
  assert.deepEqual(analizarNumero('0.123'), { valor: 0.123, ambiguo: false })   // empieza con 0: es decimal
  assert.deepEqual(analizarNumero('12.5'), { valor: 12.5, ambiguo: false })
  assert.deepEqual(analizarNumero('1.234.567'), { valor: 1234567, ambiguo: false })
})

test('el formato del proveedor desambigua', () => {
  assert.equal(parseNumero('1.234', 'punto'), 1.234)
  assert.equal(parseNumero('1.234', 'coma'), 1234)
  assert.equal(parseNumero('1,234', 'coma'), 1.234)
  assert.equal(parseNumero('1,234', 'punto'), 1234)
  assert.equal(parseNumero('1.234,56', 'coma'), 1234.56)
  assert.equal(parseNumero('1,234.56', 'punto'), 1234.56)
  assert.equal(analizarNumero('1.234', 'coma').ambiguo, false)
})

test('con el formato forzado, un número con el otro estilo no se inventa', () => {
  assert.ok(Number.isNaN(parseNumero('1,234.56', 'coma')))
  assert.ok(Number.isNaN(parseNumero('1.234,56', 'punto')))
  assert.ok(Number.isNaN(parseNumero('1.2.3,4', 'punto')))
})

test('lo que no es número da NaN', () => {
  for (const t of ['', '   ', 'abc', '12a', '--5', ',', '.', '1,2,3.4,5', null, undefined]) assert.ok(Number.isNaN(parseNumero(t)), String(t))
})

test('lo que devuelve la calculadora de Windows y lo que se escribe a mano dan lo mismo', () => {
  assert.equal(parseNumero('1.690.041,6'), 1690041.6)
  assert.equal(parseNumero('10000.20'), 10000.2)
  assert.equal(parseNumero('10000,20'), 10000.2)
  assert.equal(parseNumero('1.690.041'), 1690041)
  assert.equal(parseNumero('1690041.6'), 1690041.6)
  assert.equal(parseNumero('$ 1.234.567,89'), 1234567.89)
})
