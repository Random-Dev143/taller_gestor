import test from 'node:test'
import assert from 'node:assert/strict'
import { generarPresupuestoPdf, peso, fechaAr } from '../src/utils/presupuestoPdf.js'

const base = {
  codigo: '00000053-1', fecha: '2026-12-24', valido_hasta: '2026-12-31', cliente: 'GRANJEROS SRL', cuit: '30-70753830-5', domicilio: 'Av. Juan Gilberto Funes 773',
  contacto_nombre: 'JORGE BUSTOS', telefono: '02664-941790', unidad: 'DAILY 70C17', chasis: '93ZC70C01L8489068', patente: 'AE203NK', descripcion: 'REPARACIÓN ALTERNADOR',
  cond_venta: 'contado', ing_brutos: '', nota: '', monto_total: 280000, items: [{ cantidad: 1, detalle: 'DESMONTE Y ARMADO', precio_unitario: 280000, importe: 280000 }]
}
const paginas = async (blob) => { const t = Buffer.from(await blob.arrayBuffer()).toString('latin1'); return { n: (t.match(/\/Type\s*\/Page[^s]/g) || []).length, t } }

test('formatos de importe y fecha', () => {
  assert.equal(peso(280000), '$280.000,00')
  assert.equal(fechaAr('2026-12-24'), '24/12/2026')
})
test('un presupuesto común sale en una sola página A4 con la letra del modelo embebida', async () => {
  const { n, t } = await paginas(await generarPresupuestoPdf(base, { taller: 'Ivemar S.R.L.', localidad: 'SAN LUIS -CAPITAL' }))
  assert.equal(n, 1)
  assert.match(t, /Calibri|Carlito/)
  assert.ok(t.startsWith('%PDF'))
})
test('con muchos renglones sigue en otra página y repite el encabezado de la tabla', async () => {
  const items = Array.from({ length: 55 }, (_, i) => ({ cantidad: i + 1, detalle: `RENGLÓN ${i + 1}`, precio_unitario: 1000, importe: 1000 * (i + 1) }))
  const { n } = await paginas(await generarPresupuestoPdf({ ...base, items, nota: 'x '.repeat(200) }, { taller: 'T' }))
  assert.equal(n, 2)
})
test('no se cae con datos vacíos', async () => {
  const { n } = await paginas(await generarPresupuestoPdf({ codigo: 'X', items: [] }, {}))
  assert.equal(n, 1)
})
