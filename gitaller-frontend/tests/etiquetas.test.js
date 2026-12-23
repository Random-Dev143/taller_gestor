import test from 'node:test'
import assert from 'node:assert/strict'
import { disenarEtiqueta, zplEtiquetas, svgEtiqueta, expandir, ajustarTexto, itemDePieza, itemDeUbicacion, codigoDe } from '../src/utils/etiquetas.js'
import { barras } from '../src/utils/codigoBarras.js'

const pieza = { np: '5801-123.456', descripcion: 'Filtro de aceite motor Cursor 13 con junta', marca: 'Iveco', ubicacion_fisica: 'A-3-2', precio_venta_actual: 1234 }

test('todo cabe dentro de la etiqueta (50×30, 100×50 y 40×25)', () => {
  for (const [ancho_mm, alto_mm] of [[50, 30], [100, 50], [40, 25]]) {
    const d = disenarEtiqueta(itemDePieza(pieza), { ancho_mm, alto_mm, campos: { marca: true, precio: true } })
    for (const e of d.elementos) {
      assert.ok(e.x >= -0.01 && e.x + e.w <= ancho_mm + 0.01, `ancho ${ancho_mm}: ${e.texto || e.codigo}`)
      assert.ok(e.y >= 0 && e.y + e.h <= alto_mm + 0.5, `alto ${alto_mm}: ${e.texto || e.codigo} y=${e.y} h=${e.h}`)
    }
    assert.equal(d.codigo, '5801-123.456')
    assert.ok(d.elementos.some((e) => e.t === 'barras'))
  }
})

test('en 50×30 con un NP normal la densidad del código es buena para 203 dpi', () => {
  const d = disenarEtiqueta(itemDePieza(pieza), {})
  assert.equal(d.densidad_ok, true)
  assert.ok(d.modulo_dots >= 2)
})

test('un código larguísimo en una etiqueta chica avisa que está muy denso', () => {
  const d = disenarEtiqueta({ tipo: 'pieza', np: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789-ABCDEFGHIJ', codigo: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789-ABCDEFGHIJ' }, { ancho_mm: 40, alto_mm: 25 })
  assert.equal(d.densidad_ok, false)
})

test('los campos se pueden apagar', () => {
  const d = disenarEtiqueta(itemDePieza(pieza), { campos: { np: true, descripcion: false, ubicacion: false } })
  const textos = d.elementos.filter((e) => e.t === 'texto').map((e) => e.texto)
  assert.ok(textos.includes('5801-123.456'))
  assert.ok(!textos.some((t) => t.includes('Filtro')))
  assert.ok(!textos.some((t) => t.includes('A-3-2')))
})

test('el precio y la marca salen solo si se piden', () => {
  const sin = disenarEtiqueta(itemDePieza(pieza), {}).elementos.filter((e) => e.t === 'texto').map((e) => e.texto).join('|')
  assert.ok(!sin.includes('Iveco'))
  const con = disenarEtiqueta(itemDePieza(pieza), { campos: { marca: true, precio: true } }).elementos.filter((e) => e.t === 'texto').map((e) => e.texto).join('|')
  assert.ok(con.includes('Iveco'))
  assert.ok(con.includes('1.234'))
})

test('ajustarTexto parte en líneas y recorta con puntos suspensivos', () => {
  const l = ajustarTexto('Filtro de aceite motor Cursor 13 con junta de goma original', 30, 2.5, 2)
  assert.equal(l.length, 2)
  assert.ok(l[1].endsWith('…'))
  assert.deepEqual(ajustarTexto('Corto', 30, 2.5), ['Corto'])
  assert.deepEqual(ajustarTexto('', 30, 2.5), [])
})

test('el código de las barras no lleva tildes ni caracteres no codificables', () => {
  assert.equal(codigoDe({ np: 'ÁB-12' }), 'AB-12')
  assert.equal(codigoDe({ np: '日本' }), '')
  assert.equal(codigoDe({ np: 'X1', codigo: 'UB-4' }), 'UB-4')
})

test('etiqueta de ubicación: nombre grande y código UB-<id>', () => {
  const d = disenarEtiqueta(itemDeUbicacion({ id: 12, etiqueta: 'A-3-2', deposito: 'Depósito principal' }), {})
  assert.equal(d.codigo, 'UB-12')
  const grande = d.elementos.filter((e) => e.t === 'texto').sort((a, b) => b.h - a.h)[0]
  assert.equal(grande.texto, 'A-3-2')
  assert.equal(grande.negrita, true)
})

test('copias: se repite cada ítem las veces pedidas', () => {
  const l = expandir([{ ...itemDePieza(pieza), copias: 3 }, itemDePieza({ ...pieza, np: 'B' })], { copias: 2 })
  assert.equal(l.length, 5)
  assert.equal(expandir([{ np: 'X', copias: 0 }], {}).length, 1)
})

test('ZPL: tamaño en puntos, código 128 y copias; sin caracteres de control del lenguaje', () => {
  const z = zplEtiquetas([{ ...itemDePieza({ ...pieza, descripcion: 'Con ^ y ~ raros' }), copias: 4 }], { ancho_mm: 50, alto_mm: 30, dpi: 203 })
  assert.match(z, /^\^XA\^CI28\^PW400\^LL240/)
  assert.match(z, /\^BCN,\d+,N,N,N,A\^FD5801-123\.456\^FS/)
  assert.match(z, /\^PQ4,0,1,N\^XZ$/)
  assert.ok(!/\^FD[^^]*[~][^^]*\^FS/.test(z))
  assert.ok(z.includes('Con   y   raros'))
})

test('ZPL: una etiqueta por ítem y el ancho del módulo es entero', () => {
  const z = zplEtiquetas([itemDePieza(pieza), itemDePieza({ ...pieza, np: 'ZZ-1' })], {})
  assert.equal(z.split('\n').length, 2)
  const m = /\^BY(\d+),/.exec(z)
  assert.ok(m && Number(m[1]) >= 2)
})

test('SVG de vista previa: tiene barras y escapa el texto', () => {
  const s = svgEtiqueta(itemDePieza({ ...pieza, descripcion: 'A <b> & "c"' }), {})
  assert.ok(s.startsWith('<svg'))
  assert.ok(s.includes('&lt;b&gt;'))
  assert.ok((s.match(/<rect/g) || []).length > barras('5801-123.456').barras.length)
})
