import test from 'node:test'
import assert from 'node:assert/strict'
import { formularioDesde, cuerpoGuardado } from '../src/utils/datosOT.js'
import { fechaCorta, signo, miles, pieDePagina, nombreArchivo } from '../src/utils/pdfDocumentosOT.js'

const vista = { orden: { kilometraje: 1000, horas_motor: null }, datos: { retorno: 1, costo_estimado_modo: 'a_presupuestar', pmp_verificado: null }, unidad: { chasis: 'VIN1', fecha_entrega: '2022-01-08' },
  garantia: { cuenta: 'B', autorizacion_monto: null }, operaciones: [{ id: 5, srt: '2954 01 102', ut: 2, cargo: 'G', baja: 0 }], piezas: [{ ot_cargo_id: 9, es_causante: 1 }] }

test('del servidor al formulario: nulos vacíos y casillas booleanas', () => {
  const f = formularioDesde(vista)
  assert.equal(f.datos.kilometraje, 1000)
  assert.equal(f.datos.horas_motor, '')
  assert.equal(f.datos.retorno, true)
  assert.equal(f.garantia.cuenta, 'B')
  assert.equal(f.garantia.autorizacion_monto, '')
  assert.equal(f.piezas[0].es_causante, true)
})
test('del formulario al cuerpo: números, bajas con motivo y garantía solo si corresponde', () => {
  const f = formularioDesde(vista)
  f.datos.horas_motor = '5.200'; f.datos.costo_estimado_modo = 'monto'; f.datos.costo_estimado_monto = '150.000,50'
  f.operaciones.push({ requerimiento: 'x', diagnostico: '', srt: '', descripcion: 'Otra', ut: '1,5', cargo: 'C' })
  f.operaciones[0].baja = 1; f.operaciones[0].baja_motivo = 'Error'
  const c = cuerpoGuardado({ ...f, lleva_reclamo: false })
  assert.equal(c.datos.horas_motor, 5200)
  assert.equal(c.datos.costo_estimado_monto, 150000.5)
  assert.deepEqual(c.operaciones[0], { id: 5, baja: true, baja_motivo: 'Error' })
  assert.equal(c.operaciones[1].ut, 1.5)
  assert.equal('garantia' in c, false)
  assert.equal(cuerpoGuardado({ ...f, lleva_reclamo: true }).garantia.cuenta, 'B')
})
test('formatos del documento impreso', () => {
  assert.equal(fechaCorta('2026-07-08T14:40'), '08/07/2026 14:40')
  assert.equal(fechaCorta('2026-07-08'), '08/07/2026')
  assert.equal(fechaCorta(null), '')
  assert.equal(signo(6), '+6'); assert.equal(signo(-3), '-3'); assert.equal(signo(null), '')
  assert.equal(miles(438556), '438.556')
  const d = { ot: '9660', tipo: 'cierre', impresion: { revision: 3, sellada: true, original: false, copia_numero: 2, impreso_en: '2026-07-08 14:41', impreso_por: 'Asesor (leg. 12)' } }
  assert.match(pieDePagina(d, 'Orden de Cierre · OT'), /Rev\. 3 SELLADA · COPIA 2/)
  assert.equal(nombreArchivo(d), 'Orden de cierre - OT 9660.pdf')
})
