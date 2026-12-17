import test from 'node:test'
import assert from 'node:assert/strict'
import { diasHasta, resumenEspera, tipoDeEstado, fechaCorta } from '../src/utils/esperas.js'

test('diasHasta cuenta días de calendario', () => {
  assert.equal(diasHasta('2026-12-20', '2026-12-17'), 3)
  assert.equal(diasHasta('2026-12-17', '2026-12-17'), 0)
  assert.equal(diasHasta('2026-12-15', '2026-12-17'), -2)
  assert.equal(diasHasta(null, '2026-12-17'), null)
})

test('resumenEspera: futura, de hoy, vencida y sin fecha', () => {
  const hoy = '2026-12-17'
  const r = resumenEspera({ tipo: 'repuestos', fecha_estimada: '2026-12-20' }, hoy)
  assert.equal(r.vencida, false)
  assert.equal(r.texto, 'el 20/12 (en 3 días)')
  assert.equal(resumenEspera({ espera_tipo: 'repuestos', espera_fecha: '2026-12-18' }, hoy).texto, 'mañana (18/12)')
  const hoyMismo = resumenEspera({ tipo: 'terceros', fecha_estimada: hoy }, hoy)
  assert.equal(hoyMismo.vencida, true)
  assert.equal(hoyMismo.aviso, 'Volvió el trabajo de terceros')
  assert.equal(resumenEspera({ tipo: 'cliente', fecha_estimada: '2026-12-15' }, hoy).texto, 'vencida hace 2 días')
  assert.equal(resumenEspera({ tipo: 'cliente' }, hoy).vencida, false)
  assert.equal(resumenEspera({ tipo: 'otro' }, hoy), null)
  assert.equal(resumenEspera(null, hoy), null)
})

test('tipoDeEstado y fechaCorta', () => {
  assert.equal(tipoDeEstado('Espera de Repuestos'), 'repuestos')
  assert.equal(tipoDeEstado('Trabajos de Terceros'), 'terceros')
  assert.equal(tipoDeEstado('En Espera'), null)
  assert.equal(fechaCorta('2026-12-05'), '05/12')
})
