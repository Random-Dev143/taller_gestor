import test from 'node:test'
import assert from 'node:assert/strict'
import { parsearPdfSrt, lineasDeTrozos } from '../src/utils/srtPdf.js'

test('lee operaciones de una sola línea y toma el grupo del título', () => {
  const r = parsearPdfSrt([
    '50 60 RADIADOR Y TUBERÍAS   ()   ()',
    '50 60 10 RADIADOR   ()  ()  ()',
    '  50 60 10 100 D-M RADIADOR Y CANALIZADOR VENTILADOR ()   ()   25   ()   ()',
  ])
  assert.deepEqual(r.errores, [])
  assert.deepEqual(r.filas, [{ codigo: '50 60 10 100', descripcion: 'D-M RADIADOR Y CANALIZADOR VENTILADOR', ut: 25, grupo: 'RADIADOR Y TUBERÍAS › RADIADOR' }])
})

test('une las descripciones en varias líneas y no confunde números de la descripción con el tiempo', () => {
  const r = parsearPdfSrt([
    '50 60 13 110 D-M 1 SOPORTE RADIADOR',
    'CON RADIADOR DESMONTADO     ()  1  ()',
    '()',
    '50 60 32 100 SUSTITUCIÓN MANGUITO INFERIOR ENVÍO DEPÓSITOS DE',
    '   ()  2  ()  ()',
    'EXPANSIÓN ()',
  ])
  assert.deepEqual(r.errores, [])
  assert.equal(r.filas[0].descripcion, 'D-M 1 SOPORTE RADIADOR CON RADIADOR DESMONTADO')
  assert.equal(r.filas[0].ut, 1)
  assert.equal(r.filas[1].descripcion, 'SUSTITUCIÓN MANGUITO INFERIOR ENVÍO DEPÓSITOS DE EXPANSIÓN')
  assert.equal(r.filas[1].ut, 2)
})

test('ignora los íconos de la fuente del PDF y avisa si una operación no tiene tiempo', () => {
  const r = parsearPdfSrt(['\uE08A 50 60 10 100 LAVADO ()  \uE0D2 ()  \uE055 3  \uE0C9 ()', '50 60 10 110 SIN TIEMPO ()  ()  ()'])
  assert.equal(r.filas.length, 1)
  assert.equal(r.filas[0].ut, 3)
  assert.equal(r.errores.length, 1)
  assert.match(r.errores[0].error, /50 60 10 110/)
})

test('arma las líneas del PDF ordenando por altura y posición', () => {
  const l = lineasDeTrozos([
    { str: '25', x: 300, y: 700 }, { str: '50 60 10 100', x: 10, y: 701 }, { str: 'LAVADO', x: 80, y: 700 }, { str: 'otra', x: 10, y: 650 },
  ])
  assert.deepEqual(l, ['50 60 10 100 LAVADO 25', 'otra'])
})
