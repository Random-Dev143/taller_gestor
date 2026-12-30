import test from 'node:test'
import assert from 'node:assert/strict'
import { urlConSesion } from '../src/utils/firmasUrl.js'
import { filasDesdeTareas } from '../src/utils/datosOT.js'

test('la firma lleva el token de la sesión y el logo no', () => {
  assert.equal(urlConSesion('http://x:5881', '/firmas/12.png', 'abc.def'), 'http://x:5881/firmas/12.png?t=abc.def')
  assert.equal(urlConSesion('http://x:5881', '/firmas/logo_taller.png?v=1', 'abc'), 'http://x:5881/firmas/logo_taller.png?v=1')
  assert.equal(urlConSesion('http://x:5881', '/firmas/12.png', ''), 'http://x:5881/firmas/12.png')
  assert.equal(urlConSesion('http://x:5881', '', 'abc'), '')
})

test('las tareas con SRT se traen como operaciones de garantía o de cliente', () => {
  const t = [{ actividad_id: 7, srt: '295401102', descripcion: 'Diagnóstico', ut: 3 }]
  assert.deepEqual(filasDesdeTareas(t, true)[0], { requerimiento: '', diagnostico: '', srt: '295401102', descripcion: 'Diagnóstico', ut: 3, cargo: 'G', actividad_id: 7 })
  assert.equal(filasDesdeTareas(t, false)[0].cargo, 'C')
  assert.deepEqual(filasDesdeTareas(null, true), [])
})
