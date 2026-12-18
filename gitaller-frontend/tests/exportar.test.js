import { test } from 'node:test'
import assert from 'node:assert/strict'
import { textoCelda, matriz, hojaAExcel, hojaAPdf, nombreArchivo, orientacionPara, fechaTexto } from '../src/utils/exportar.js'

const cols = [
  { t: 'OT', v: 'ot' },
  { t: 'Fecha', v: (f) => f.fecha, tipo: 'fecha' },
  { t: 'Total', v: 'total', tipo: 'moneda' },
  { t: 'Efic.', v: 'ef', tipo: 'porcentaje' }
]
const filas = [{ ot: '1001', fecha: '2026-12-01 10:00:00', total: 1500, ef: 87.25 }, { ot: '1002', fecha: null, total: null }]

test('el texto de cada tipo sigue el formato argentino', () => {
  assert.equal(fechaTexto('2026-12-01 10:00:00'), '01/12/2026')
  assert.equal(textoCelda('2026-12-01', 'fecha'), '01/12/2026')
  assert.equal(textoCelda(null, 'moneda'), '')
  assert.equal(textoCelda(87.25, 'porcentaje'), '87,3%')
  assert.equal(textoCelda('abc', 'moneda'), 'abc')
  assert.match(textoCelda(1500, 'moneda'), /1\.500/)
})

test('la matriz respeta el orden de las columnas y completa con null', () => {
  assert.deepEqual(matriz(cols, filas)[1], ['1002', null, null, null])
  assert.deepEqual(matriz(cols, filas)[0], ['1001', '2026-12-01 10:00:00', 1500, 87.25])
  assert.deepEqual(matriz(cols, undefined), [])
})

test('la hoja de Excel lleva valores crudos y tipos válidos', () => {
  const h = hojaAExcel({ nombre: 'X', columnas: [...cols, { t: 'Raro', v: 'ot', tipo: 'inventado' }], filas })
  assert.equal(h.columnas[2].tipo, 'moneda')
  assert.equal(h.columnas[4].tipo, 'texto')
  assert.equal(h.filas[0][2], 1500)
})

test('la hoja de PDF lleva texto formateado y alinea números a la derecha', () => {
  const h = hojaAPdf({ nombre: 'X', columnas: cols, filas })
  assert.deepEqual(h.cabecera, ['OT', 'Fecha', 'Total', 'Efic.'])
  assert.equal(h.cuerpo[0][1], '01/12/2026')
  assert.deepEqual(h.alineacion, ['left', 'left', 'right', 'right'])
})

test('nombre de archivo sin tildes ni símbolos y con fecha', () => {
  assert.equal(nombreArchivo('Órdenes en taller / Diciembre', new Date(2026, 11, 5)), 'ordenes-en-taller-diciembre_2026-12-05')
  assert.equal(nombreArchivo('', new Date(2026, 0, 1)), 'exportacion_2026-01-01')
})

test('las tablas anchas salen apaisadas', () => {
  assert.equal(orientacionPara([{ columnas: cols }]), 'portrait')
  assert.equal(orientacionPara([{ columnas: Array(7).fill({}) }]), 'landscape')
})

import { hojaAutomatica, hojaDeResumen } from '../src/utils/exportar.js'

test('la hoja automática toma las columnas del primer objeto y salta lo anidado', () => {
  const h = hojaAutomatica('Clientes', [{ cliente: 'A', cantidad_ot: 3, facturacion_total: 1000.5, fecha_cierre: '2026-12-01', detalle: { x: 1 } }])
  assert.deepEqual(h.columnas.map(c => c.t), ['Cliente', 'Cantidad ot', 'Facturacion total', 'Fecha cierre'])
  assert.deepEqual(h.columnas.map(c => c.tipo), ['texto', 'entero', 'moneda', 'fecha'])
  assert.equal(hojaAutomatica('Vacía', []).columnas.length, 0)
})

test('el resumen se vuelve una tabla Indicador / Valor', () => {
  const h = hojaDeResumen('Resumen', { total_facturado: 10, otra_cosa: null, anidado: { a: 1 } })
  assert.deepEqual(matriz(h.columnas, h.filas), [['Total facturado', 10], ['Otra cosa', null]])
})

test('el archivo de un turno se llama {código}_{cliente}_{patente}, sin fecha y sin símbolos', async () => {
  const { nombreArchivoTurno } = await import('../src/utils/exportar.js')
  assert.equal(nombreArchivoTurno({ id: 123, codigo: 'T-2026-0123', cliente: 'CONGELADOS PUNTANOS', patente: 'MGC799' }), 'T-2026-0123_CONGELADOS-PUNTANOS_MGC799')
  assert.equal(nombreArchivoTurno({ id: 123, cliente: 'CONGELADOS PUNTANOS', patente: 'MGC799' }), '123_CONGELADOS-PUNTANOS_MGC799')
  assert.equal(nombreArchivoTurno({ id: 7, cliente: 'Peña & Hijos S.A.', patente: 'AB 123 CD' }), '7_Pena-Hijos-S-A_AB-123-CD')
  assert.equal(nombreArchivoTurno({}), 'turno')
})
