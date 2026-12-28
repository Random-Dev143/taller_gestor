import test from 'node:test'
import assert from 'node:assert/strict'
import { textoEstado, hora, duracion, horasTxt, contarEstados } from '../src/utils/equipoTaller.js'

test('textos de estado', () => {
  assert.equal(textoEstado('trabajando'), 'Trabajando')
  assert.equal(textoEstado('con_tareas'), 'Con tareas')
  assert.equal(textoEstado('libre'), 'Libre')
})

test('duración desde una hora de inicio guardada en UTC', () => {
  const ahora = Date.parse('2026-12-28T15:30:00Z')
  assert.equal(duracion('2026-12-28 15:10:00', ahora), '20 min')
  assert.equal(duracion('2026-12-28 13:30:00', ahora), '2 h')
  assert.equal(duracion('2026-12-28 13:00:00', ahora), '2 h 30 min')
  assert.equal(duracion('2026-12-28 16:00:00', ahora), '0 min')   // reloj adelantado: nunca negativa
  assert.equal(duracion(null, ahora), '')
})

test('horas trabajadas en texto', () => {
  assert.equal(horasTxt(0), '0 min')
  assert.equal(horasTxt(0.5), '30 min')
  assert.equal(horasTxt(1), '1 h')
  assert.equal(horasTxt(2.25), '2 h 15 min')
})

test('hora local de la sesión', () => {
  assert.match(hora('2026-12-28 12:00:00'), /^\d{2}:\d{2}$/)
  assert.equal(hora(''), '')
})

test('conteo por estado', () => {
  assert.deepEqual(contarEstados([{ estado: 'libre' }, { estado: 'libre' }, { estado: 'trabajando' }]), { trabajando: 1, con_tareas: 0, libre: 2 })
  assert.deepEqual(contarEstados([]), { trabajando: 0, con_tareas: 0, libre: 0 })
})
