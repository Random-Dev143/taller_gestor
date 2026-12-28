import test from 'node:test'
import assert from 'node:assert/strict'
import { nombreMes, mesCorto, moverMes, resumenTrabajo, diaCorto } from '../src/utils/facturacionMensual.js'
import { normalizarModulos } from '../src/utils/modulos.js'

test('nombres de mes y desplazamiento entre años', () => {
  assert.equal(nombreMes('2026-12'), 'diciembre de 2026')
  assert.equal(mesCorto('2027-01'), 'ene 27')
  assert.equal(moverMes('2026-12', 1), '2027-01')
  assert.equal(moverMes('2027-01', -1), '2026-12')
  assert.equal(diaCorto('2026-11-03'), '03/11/2026')
})
test('resumen del trabajo del mes: porcentaje ya facturado', () => {
  assert.deepEqual(resumenTrabajo({ monto: 100, facturado_en_el_mes: 40, facturado_despues: 10, sin_facturar: 50 }), { monto: 100, facturado: 50, falta: 50, pct: 50 })
  assert.equal(resumenTrabajo({ monto: 0 }).pct, null)
  assert.equal(resumenTrabajo(null).monto, 0)
})
test('la contabilidad está activa salvo un 0 explícito', () => {
  assert.equal(normalizarModulos({}).contabilidadActiva, true)
  assert.equal(normalizarModulos({ contabilidad_activa: 1 }).contabilidadActiva, true)
  assert.equal(normalizarModulos({ contabilidad_activa: 0 }).contabilidadActiva, false)
})
