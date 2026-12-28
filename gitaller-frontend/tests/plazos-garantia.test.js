import test from 'node:test'
import assert from 'node:assert/strict'
import { chipPlazo, resumenAlertas, fechaPlazo } from '../src/utils/plazosGarantia.js'

test('la etiqueta muestra lo más urgente primero', () => {
  assert.equal(chipPlazo(null), null)
  assert.deepEqual(chipPlazo({ estado_reclamo: 'vencido', limite_reclamo: '2026-12-01' }), { texto: 'Reclamo vencido el 01/12/2026', clase: 'critica' })
  assert.equal(chipPlazo({ estado_reclamo: 'por_vencer', dias_para_reclamar: 1, limite_reclamo: '2026-12-29' }).texto, 'Reclamar en 1 día (29/12/2026)')
  assert.equal(chipPlazo({ estado_reclamo: 'por_vencer', dias_para_reclamar: 0 }).texto, 'Hoy vence el reclamo')
  assert.equal(chipPlazo({ estado_reclamo: 'reclamado', estado_pieza: 'envio_pedido', alertas: [{}] }).texto, 'Enviar la pieza a la marca')
  assert.equal(chipPlazo({ estado_reclamo: 'en_plazo', limite_reclamo: '2027-01-19', alertas: [] }).clase, 'ok')
  assert.equal(chipPlazo({ estado_reclamo: 'reclamado', estado_pieza: 'sin_pieza', alertas: [] }), null)
})
test('el aviso del panel cuenta por gravedad', () => {
  const r = resumenAlertas([{ plazos: { nivel: 'critica' } }, { plazos: { nivel: 'alta' } }, { plazos: { nivel: 'alta' } }, { plazos: { nivel: 'info' } }, { plazos: { nivel: null } }, {}])
  assert.deepEqual(r, { criticas: 1, altas: 2, otras: 1, total: 4 })
  assert.equal(fechaPlazo('2026-12-31'), '31/12/2026')
})

import { matrizQR } from '../src/utils/qrPdf.js'
test('el QR se genera con el texto de la copia', () => {
  const m = matrizQR('GIT|9660|cierre|2|f08a33db60d1')
  assert.equal(m.length, m[0].length)
  assert.ok(m.length >= 21 && m.length <= 41)
  assert.equal(m[0][0] && m[0][6] && m[6][0], true)   // marca de posición arriba a la izquierda
  assert.deepEqual(m, matrizQR('GIT|9660|cierre|2|f08a33db60d1'))
})
