import test from 'node:test'
import assert from 'node:assert/strict'
import { estadoCargo, faltante, estimadoPendiente, hayStockPara, puedeAnular, utAHoras, utAMinutos, textoOperacionSrt, parsearOperacionesSrt } from '../src/utils/repuestos.js'

test('cada estado de pedido tiene su texto y un estado desconocido no rompe', () => {
  assert.equal(estadoCargo('solicitado').texto, 'Pedido')
  assert.equal(estadoCargo('parcial').texto, 'Entrega parcial')
  assert.equal(estadoCargo('entregado').texto, 'Entregado')
  assert.equal(estadoCargo('raro').texto, 'raro')
  assert.equal(estadoCargo(undefined).texto, '')
})

test('faltante y valor estimado sin errores de coma flotante', () => {
  assert.equal(faltante({ cantidad: 3, cantidad_entregada: 1.1 }), 1.9)
  assert.equal(faltante({ cantidad: 2, cantidad_entregada: 5 }), 0)
  assert.equal(estimadoPendiente({ cantidad: 4, cantidad_entregada: 1, precio_venta_unitario: 150 }), 450)
})

test('hay stock: compara contra lo que falta, y los gastos de terceros no usan stock', () => {
  assert.equal(hayStockPara({ tipo_cargo: 'Catalogo', cantidad: 3, cantidad_entregada: 0, stock_actual: 2 }), false)
  assert.equal(hayStockPara({ tipo_cargo: 'Catalogo', cantidad: 3, cantidad_entregada: 1, stock_actual: 2 }), true)
  assert.equal(hayStockPara({ tipo_cargo: 'Servicio_Tercero', cantidad: 1, cantidad_entregada: 0 }), true)
})

test('anular: sin entregar, quien lo pidió o repuestos; ya entregado, solo repuestos; cerrados, nadie', () => {
  const pedido = { estado: 'solicitado', cantidad_entregada: 0 }
  const entregado = { estado: 'entregado', cantidad_entregada: 2 }
  assert.equal(puedeAnular(pedido, { esSolicitante: true }), true)
  assert.equal(puedeAnular(pedido, { esSolicitante: false }), false)
  assert.equal(puedeAnular(pedido, { esSolicitante: false, puedeConfirmar: true }), true)
  assert.equal(puedeAnular(entregado, { esSolicitante: true }), false)
  assert.equal(puedeAnular(entregado, { puedeConfirmar: true }), true)
  assert.equal(puedeAnular({ estado: 'anulado', cantidad_entregada: 0 }, { puedeConfirmar: true }), false)
  assert.equal(puedeAnular({ estado: 'rechazado', cantidad_entregada: 0 }, { puedeConfirmar: true }), false)
})

test('1 UT = 6 minutos', () => {
  assert.equal(utAMinutos(5), 30)
  assert.equal(utAHoras(5), 0.5)
  assert.equal(utAHoras(2.5), 0.25)
  assert.equal(utAHoras(7), 0.7)
  assert.equal(utAHoras('x'), 0)
  assert.equal(textoOperacionSrt({ codigo: '2954 05 104', descripcion: 'Prueba de centralitas' }), '2954 05 104 – Prueba de centralitas')
})

test('importación SRT pegada desde Excel (tabuladores), con título y coma decimal', () => {
  const texto = 'Código\tDescripción\tUT\n2954 01 102\tPreparación Estación EASY\t2,5\n2954 05 104\tPrueba centralitas\t5\tMotor\n'
  const { filas, errores } = parsearOperacionesSrt(texto)
  assert.deepEqual(errores, [])
  assert.deepEqual(filas, [
    { codigo: '2954 01 102', descripcion: 'Preparación Estación EASY', ut: 2.5 },
    { codigo: '2954 05 104', descripcion: 'Prueba centralitas', ut: 5, grupo: 'Motor' }
  ])
})

test('importación SRT con punto y coma (CSV de Excel en español) y líneas vacías', () => {
  const { filas, errores } = parsearOperacionesSrt('2954 10 104;Diagnóstico motor, completo;8\r\n\r\n5074 35 104;D-M Sensor NOx;4')
  assert.deepEqual(errores, [])
  assert.equal(filas.length, 2)
  assert.equal(filas[0].descripcion, 'Diagnóstico motor, completo')
})

test('importación SRT: informa cada línea con problema y sigue con las demás', () => {
  const { filas, errores } = parsearOperacionesSrt('A1\tSolo dos\n\tSin código\t3\nA2\t\t3\nA3\tSin tiempo\t\nA4\tTiempo malo\tabc\nA5\tNegativa\t-2\nA6\tBuena\t1')
  assert.deepEqual(filas, [{ codigo: 'A6', descripcion: 'Buena', ut: 1 }])
  assert.deepEqual(errores.map(e => e.linea), [1, 2, 3, 4, 5, 6])
})

import { normalizarModulos } from '../src/utils/modulos.js'

test('módulos: sin configuración todo viene apagado y 1 UT = 6 minutos', () => {
  assert.deepEqual(normalizarModulos(undefined), { minutosPorUt: 6, modoRepuestos: 'apagado', repuestosActivo: false, conConfirmacion: false, controlStock: false, marcaNombre: '', tipoServicioObligatorio: true, contabilidadActiva: true, nombreMetrica: 'Servicios en plazo' })
  assert.deepEqual(normalizarModulos({ repuestos_modo: 'raro', minutos_por_ut: 0 }), { minutosPorUt: 6, modoRepuestos: 'apagado', repuestosActivo: false, conConfirmacion: false, controlStock: false, marcaNombre: '', tipoServicioObligatorio: true, contabilidadActiva: true, nombreMetrica: 'Servicios en plazo' })
})

test('módulos: el tipo de servicio es obligatorio salvo que se apague explícitamente', () => {
  assert.equal(normalizarModulos({}).tipoServicioObligatorio, true)
  assert.equal(normalizarModulos({ tipo_servicio_obligatorio: 1 }).tipoServicioObligatorio, true)
  assert.equal(normalizarModulos({ tipo_servicio_obligatorio: 0 }).tipoServicioObligatorio, false)
})

test('módulos: el control de stock solo cuenta con el módulo encendido', () => {
  assert.equal(normalizarModulos({ repuestos_modo: 'apagado', repuestos_control_stock: 1 }).controlStock, false)
  assert.equal(normalizarModulos({ repuestos_modo: 'directo', repuestos_control_stock: 1 }).controlStock, true)
  assert.equal(normalizarModulos({ repuestos_modo: 'con_confirmacion', repuestos_control_stock: 0 }).controlStock, false)
  assert.equal(normalizarModulos({ repuestos_modo: 'con_confirmacion' }).conConfirmacion, true)
})

test('UT con minutos configurables', () => {
  assert.equal(utAMinutos(5, 7.5), 38)
  assert.equal(utAHoras(10, 7.5), 1.25)
  assert.equal(utAMinutos(5, 0), 30)   // valor inválido: vuelve a 6
})

// ── Marca blanca y clases de servicio ──
import { normalizarModulos as _nm } from '../src/utils/modulos.js'
import { textoClase as _tc, CLASES_SERVICIO as _cs } from '../src/utils/clasesServicio.js'

test('marca blanca: por defecto no se nombra ninguna marca y la métrica tiene nombre neutro', () => {
  const m = _nm({})
  assert.equal(m.marcaNombre, '')
  assert.equal(m.nombreMetrica, 'Servicios en plazo')
  const c = _nm({ marca_nombre: ' Acme ', eficiencia_nombre: 'Servicios del día' })
  assert.equal(c.marcaNombre, 'Acme')
  assert.equal(c.nombreMetrica, 'Servicios del día')
})

test('clases de servicio: Ligeros, Regular, Pesado y Reparación eléctrica', () => {
  assert.deepEqual(_cs.map(c => c.texto), ['Ligeros', 'Regular', 'Pesado', 'Reparación eléctrica'])
  assert.equal(_tc('electrico'), 'Reparación eléctrica')
  assert.equal(_tc('nada'), '')
})
