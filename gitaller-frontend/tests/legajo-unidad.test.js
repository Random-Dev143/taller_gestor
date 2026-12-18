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

test('cronología por OT: cada OT es un renglón con inicio–fin; hitos primero y el resto aparte; turno sin OT queda suelto', async () => {
  const { armarCronologia } = await import('../src/utils/legajoUnidad.js')
  const ev = [
    { fecha: '2026-08-21 11:47:00', tipo: 'ot', titulo: 'OT 9731 finalizada', detalle: 'BATERÍA EN CORTO', ot: '9731', hito: true },
    { fecha: '2026-08-20 20:52:00', tipo: 'estado', titulo: 'OT 9731: En Espera', detalle: '', ot: '9731', hito: false },
    { fecha: '2026-08-18 11:00:00', tipo: 'inicio', titulo: 'OT 9731: trabajo iniciado', detalle: '', ot: '9731', hito: true },
    { fecha: '2026-08-18 11:00:00', tipo: 'ot', titulo: 'OT 9731 abierta', detalle: '', ot: '9731', hito: true },
    { fecha: '2026-12-30 13:00:00', tipo: 'turno', titulo: 'Turno', detalle: 'service', ot: null, hito: true }
  ]
  const r = armarCronologia(ev, [{ ot: '9731', causa: 'BATERÍA EN CORTO', fecha_apertura: '2026-08-18 11:00:00', fecha_cierre: '2026-08-21 11:47:00', estado_actual: 'Finalizada', actividades: [] }])
  assert.equal(r.length, 2)
  assert.equal(r[0].tipo, 'evento')                       // el turno futuro sin OT, primero (más reciente)
  const g = r[1]
  assert.equal(g.tipo, 'ot'); assert.equal(g.descripcion, 'BATERÍA EN CORTO')
  assert.equal(g.hitos.length, 3); assert.equal(g.otros.length, 1)
  assert.equal(g.hitos[g.hitos.length - 1].titulo, 'OT 9731 finalizada')   // en orden de ocurrencia
})
