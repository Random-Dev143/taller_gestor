import test from 'node:test'
import assert from 'node:assert/strict'
import { visorPdf, abrirVisor, cerrarVisor } from '../src/composables/visorPdf.js'

test('el visor se abre con el PDF y se cierra liberando la URL', () => {
  const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
  abrirVisor(blob, 'presupuesto.pdf')
  assert.equal(visorPdf.abierto, true)
  assert.equal(visorPdf.nombre, 'presupuesto.pdf')
  assert.match(visorPdf.url, /^blob:/)
  assert.equal(visorPdf.blob, blob)
  cerrarVisor()
  assert.equal(visorPdf.abierto, false)
  assert.equal(visorPdf.url, '')
  assert.equal(visorPdf.blob, null)
})

test('abrir un segundo documento reemplaza al primero', () => {
  abrirVisor(new Blob(['a']), 'uno.pdf')
  abrirVisor(new Blob(['b']), 'dos.pdf')
  assert.equal(visorPdf.nombre, 'dos.pdf')
  cerrarVisor()
})
