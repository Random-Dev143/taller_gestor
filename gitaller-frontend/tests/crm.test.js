import test from 'node:test'
import assert from 'node:assert/strict'
import { categoriaNps, estadoNps, textoDia, enlaceWhatsapp, textoSeguimiento } from '../src/utils/crm.js'
import { opcionesTipoServicio, textoTipoServicio } from '../src/utils/tiposServicio.js'

test('NPS clásico: 9–10 promotor, 7–8 neutral, 1–6 detractor', () => {
  assert.equal(categoriaNps(10), 'promotor'); assert.equal(categoriaNps(9), 'promotor')
  assert.equal(categoriaNps(8), 'neutral'); assert.equal(categoriaNps(7), 'neutral')
  assert.equal(categoriaNps(6), 'detractor'); assert.equal(categoriaNps(1), 'detractor')
})
test('estado del NPS contra el objetivo', () => {
  assert.equal(estadoNps(null, 85), 'sin-datos'); assert.equal(estadoNps(90, 85), 'ok')
  assert.equal(estadoNps(75, 85), 'cerca'); assert.equal(estadoNps(40, 85), 'lejos')
})
test('texto relativo del día', () => {
  assert.equal(textoDia('2026-12-17', '2026-12-17'), 'hoy'); assert.equal(textoDia('2026-12-18', '2026-12-17'), 'mañana')
  assert.equal(textoDia('2026-12-14', '2026-12-17'), 'hace 3 días'); assert.equal(textoDia('2027-01-01', '2026-12-17'), 'en 15 días')
})
test('whatsapp: arma el enlace con código de país y descarta teléfonos inválidos', () => {
  assert.equal(enlaceWhatsapp('011 5555-1234'), 'https://wa.me/541155551234')
  assert.equal(enlaceWhatsapp('+54 9 11 5555 1234'), 'https://wa.me/5491155551234')
  assert.equal(enlaceWhatsapp('123'), '')
})
test('tipos de servicio: 13 opciones, la de fábrica toma el nombre de la marca solo si está configurada', () => {
  assert.equal(opcionesTipoServicio().length, 13)
  assert.equal(textoTipoServicio('pre_entrega_fabrica'), 'Pre-entrega cargo fábrica')
  assert.equal(textoTipoServicio('pre_entrega_fabrica', 'Marca X'), 'Pre-entrega cargo Marca X')
  assert.equal(textoTipoServicio('servicio_m1', 'Marca X'), 'Servicio M1')
  assert.equal(textoSeguimiento('presupuesto'), 'Presupuesto sin respuesta')
})

test('encuesta de tres preguntas: el promedio es informativo y la nota del NPS es la del concesionario', async () => {
  const { promedioNps, PREGUNTAS_NPS } = await import('../src/utils/crm.js')
  assert.deepEqual(PREGUNTAS_NPS.map((p) => p.clave), ['marca', 'unidad', 'concesionario'])
  assert.deepEqual(promedioNps({ marca: 4, unidad: 8, concesionario: 10 }), { promedio: 7.3, nps: 10 })
  assert.deepEqual(promedioNps({ marca: 6, unidad: 6, concesionario: 6 }), { promedio: 6, nps: 6 })
  assert.equal(promedioNps({ marca: 9, unidad: 8 }), null)
})
