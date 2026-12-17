import test from 'node:test'
import assert from 'node:assert/strict'
import { filtrarEventos, agruparPorMes, contarPorTipo } from '../src/utils/legajoUnidad.js'

const eventos = [
  { fecha: '2026-12-10 15:00:00', tipo: 'ot', titulo: 'OT 100 abierta' },
  { fecha: '2026-12-02 12:00:00', tipo: 'turno', titulo: 'Turno' },
  { fecha: '2026-11-20 12:00:00', tipo: 'documento', titulo: 'Presupuesto v1 cargado' },
  { fecha: null, tipo: 'repuesto', titulo: 'Repuesto sin fecha' }
]

test('filtrar eventos por tipo respeta el orden y lista vacía devuelve todo', () => {
  assert.equal(filtrarEventos(eventos, []).length, 4)
  assert.deepEqual(filtrarEventos(eventos, ['ot', 'turno']).map(e => e.tipo), ['ot', 'turno'])
})

test('agrupa por mes sin mezclar el orden y manda lo que no tiene fecha a su grupo', () => {
  const g = agruparPorMes(eventos)
  assert.deepEqual(g.map(x => [x.clave, x.eventos.length]), [['2026-12', 2], ['2026-11', 1], ['sin-fecha', 1]])
  assert.equal(g[0].titulo, 'diciembre 2026')
})

test('cuenta eventos por tipo', () => {
  assert.deepEqual(contarPorTipo(eventos), { ot: 1, turno: 1, documento: 1, repuesto: 1 })
})
