import test from 'node:test'
import assert from 'node:assert/strict'
import { armarLineaTiempo, lunesDe, sumarDias, colorOt } from '../src/utils/lineaTiempo.js'

const dia = (fecha, trabajo, turnos = 0) => ({ fecha, por_persona: [{ legajo: 'M1', capacidad: 8, ot: trabajo.reduce((s, t) => s + t.horas, 0), turnos, libres: 8, trabajo }] })

test('lunesDe y sumarDias', () => {
  assert.equal(lunesDe('2026-12-17'), '2026-12-14')   // jueves
  assert.equal(lunesDe('2026-12-20'), '2026-12-14')   // domingo
  assert.equal(lunesDe('2026-12-14'), '2026-12-14')
  assert.equal(sumarDias('2026-12-30', 3), '2027-01-02')
})

test('una OT en días seguidos es una sola barra; con un hueco son dos', () => {
  const cap = { personas: [{ legajo: 'M1', nombre: 'Uno', rol: 'mecanico' }], esperas: [], dias: [
    dia('2026-12-14', [{ ot: '100', horas: 8 }]), dia('2026-12-15', [{ ot: '100', horas: 4 }, { ot: '200', horas: 4 }]),
    dia('2026-12-16', []), dia('2026-12-17', [{ ot: '100', horas: 2 }])] }
  const { filas } = armarLineaTiempo(cap)
  const segs = filas[0].carriles.flat().filter(s => s.ot === '100')
  assert.deepEqual(segs.map(s => [s.ini, s.fin, s.horas]), [[0, 1, 12], [3, 3, 2]])
  assert.equal(filas[0].carriles.flat().find(s => s.ot === '200').horas, 4)
})

test('las barras que se superponen van en carriles distintos y las que no, comparten', () => {
  const cap = { personas: [{ legajo: 'M1', nombre: 'Uno', rol: 'mecanico' }], dias: [
    dia('a', [{ ot: '1', horas: 4 }, { ot: '2', horas: 4 }]), dia('b', [{ ot: '2', horas: 4 }, { ot: '3', horas: 4 }]), dia('c', [{ ot: '3', horas: 8 }])] }
  const { filas } = armarLineaTiempo(cap)
  assert.equal(filas[0].carriles.length, 2)
  for (const c of filas[0].carriles) for (let i = 1; i < c.length; i++) assert.ok(c[i].ini > c[i - 1].fin)
})

test('turnos: horas por tramo; sin datos no falla; color estable', () => {
  const cap = { personas: [{ legajo: 'M1', nombre: 'Uno', rol: 'mecanico' }], dias: [dia('a', [], 2), dia('b', [], 3), dia('c', [])] }
  assert.deepEqual(armarLineaTiempo(cap).filas[0].turnos, [{ tipo: 'turno', ini: 0, fin: 1, horas: 5 }])
  assert.deepEqual(armarLineaTiempo(null), { dias: [], filas: [], esperas: [] })
  assert.equal(colorOt('9660'), colorOt('9660'))
})
