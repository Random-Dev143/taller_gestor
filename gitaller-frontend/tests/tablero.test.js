import test from 'node:test'
import assert from 'node:assert/strict'
import { agruparPorEtapa, tiempoEnEtapa, titulo, filtrarTarjetas, MOVIMIENTO_TXT } from '../src/utils/tablero.js'

const etapas = [{ clave: 'n3', titulo: 'N-3' }, { clave: 'en_espera', titulo: 'En espera' }, { clave: 'listo', titulo: 'Listo para la entrega' }]

test('las tarjetas se reparten por etapa y las que llevan más tiempo van primero', () => {
  const t = [
    { clave: 'a', etapa: 'en_espera', etapa_desde: '2026-12-18 12:00:00' },
    { clave: 'b', etapa: 'en_espera', etapa_desde: '2026-12-17 12:00:00' },
    { clave: 'c', etapa: 'n3', etapa_desde: '2026-12-18 09:00:00' },
    { clave: 'x', etapa: 'inexistente', etapa_desde: '2026-12-18 09:00:00' }
  ]
  const g = agruparPorEtapa(t, etapas)
  assert.deepEqual(g.en_espera.map(x => x.clave), ['b', 'a'])
  assert.deepEqual(g.n3.map(x => x.clave), ['c'])
  assert.equal(g.listo.length, 0)
})

test('cuánto lleva la tarjeta en su etapa', () => {
  const ahora = new Date('2026-12-18T15:00:00Z')
  assert.equal(tiempoEnEtapa('2026-12-18 14:59:40', ahora), 'recién')
  assert.equal(tiempoEnEtapa('2026-12-18 14:15:00', ahora), '45 min')
  assert.equal(tiempoEnEtapa('2026-12-18 09:00:00', ahora), '6 h')
  assert.equal(tiempoEnEtapa('2026-12-15 15:00:00', ahora), '3 d')
  assert.equal(tiempoEnEtapa('', ahora), '')
})

test('el título es la OT si existe y si no el código del turno', () => {
  assert.equal(titulo({ ot: '9731', codigo_turno: 'T-2026-0001' }), 'OT 9731')
  assert.equal(titulo({ ot: null, codigo_turno: 'T-2026-0001' }), 'T-2026-0001')
})

test('la búsqueda mira código, OT, cliente, patente, unidad y mecánico', () => {
  const t = [{ codigo_turno: 'T-2026-0001', cliente: 'CONGELADOS', patente: 'MGC799', unidad: 'Tector' }, { ot: '9731', cliente: 'IVECOR SA', patente: 'AI388JB', mecanico: 'Jorge Sisques' }]
  assert.equal(filtrarTarjetas(t, 'mgc').length, 1)
  assert.equal(filtrarTarjetas(t, 'sisques')[0].ot, '9731')
  assert.equal(filtrarTarjetas(t, '').length, 2)
})

test('el texto de un movimiento dice de dónde a dónde pasó', () => {
  assert.equal(MOVIMIENTO_TXT({ etapa_de: 'n3', etapa_a: 'en_espera', subestado: '' }, etapas), 'N-3 → En espera')
  assert.equal(MOVIMIENTO_TXT({ etapa_de: null, etapa_a: 'n3' }, etapas), 'Entra en N-3')
  assert.equal(MOVIMIENTO_TXT({ etapa_de: 'listo', etapa_a: 'cerrada', subestado: 'Entregada' }, etapas), 'Listo para la entrega → Sale del tablero (Entregada)')
})

test('formatoHoras: minutos, horas y días', async () => {
  const { formatoHoras } = await import('../src/utils/tablero.js')
  assert.equal(formatoHoras(null), '—')
  assert.equal(formatoHoras(0.5), '30 min')
  assert.equal(formatoHoras(3.44), '3,4 h')
  assert.equal(formatoHoras(60), '2,5 d')
})
