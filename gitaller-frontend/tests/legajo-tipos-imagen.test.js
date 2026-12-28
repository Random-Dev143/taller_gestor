import test from 'node:test'
import assert from 'node:assert/strict'
import { tamanoDestino } from '../src/utils/imagen.js'
import { TIPOS_LEGAJO, etiquetaTipo, esFoto } from '../src/utils/tiposLegajo.js'

test('tamanoDestino reduce al lado mayor manteniendo la proporción y nunca agranda', () => {
  assert.deepEqual(tamanoDestino(4000, 3000), { ancho: 1920, alto: 1440 })
  assert.deepEqual(tamanoDestino(3000, 4000), { ancho: 1440, alto: 1920 })
  assert.deepEqual(tamanoDestino(800, 600), { ancho: 800, alto: 600 })
  assert.deepEqual(tamanoDestino(4000, 3000, 1000), { ancho: 1000, alto: 750 })
  assert.deepEqual(tamanoDestino(0, 10), { ancho: 0, alto: 0 })
})

test('los tipos del legajo cubren presupuesto, OT, OC, FA, fotos e informes técnicos', () => {
  const claves = TIPOS_LEGAJO.map(t => t.clave)
  for (const c of ['presupuesto', 'ot', 'oc', 'fa', 'informe']) assert.ok(claves.includes(c), c)
  assert.equal(etiquetaTipo('foto'), 'Foto')
  assert.equal(etiquetaTipo('ot'), 'Orden de cierre')
  assert.equal(etiquetaTipo('algo-raro'), 'Documento')
  assert.equal(esFoto({ tipo: 'foto' }), true)
  assert.equal(esFoto({ tipo: 'oc' }), false)
})
