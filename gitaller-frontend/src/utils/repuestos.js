// Utilidades de repuestos y SRT (puras, sin Vue, para poder probarlas con node --test).

// Estados de un pedido de repuesto a una OT.
export const ESTADOS_CARGO = {
  solicitado: { texto: 'Pedido', clase: 'status-wait', ayuda: 'Esperando que repuestos lo entregue.' },
  parcial: { texto: 'Entrega parcial', clase: 'status-warn', ayuda: 'Se entregó una parte; falta el resto.' },
  entregado: { texto: 'Entregado', clase: 'status-progress', ayuda: 'Repuestos lo entregó y salió del stock.' },
  rechazado: { texto: 'Rechazado', clase: 'status-danger', ayuda: 'Repuestos no lo pudo entregar.' },
  anulado: { texto: 'Anulado', clase: 'status-danger', ayuda: 'Se anuló; si había salido del stock, volvió.' }
}
export const estadoCargo = (estado) => ESTADOS_CARGO[estado] || { texto: String(estado ?? ''), clase: 'status-wait', ayuda: '' }

// Cantidad que todavía falta entregar de un pedido.
export const faltante = (c) => Math.max(0, Math.round(((Number(c.cantidad) || 0) - (Number(c.cantidad_entregada) || 0)) * 1000) / 1000)

// Pedido escrito "en criollo": todavía no tiene la pieza del catálogo; repuestos le pone el código.
export const sinCodigo = (c) => c.tipo_cargo === 'Catalogo' && !c.catalogo_id && ['solicitado', 'parcial'].includes(c.estado)

// Valor estimado de lo que falta entregar (con el precio de lista actual de la pieza).
export const estimadoPendiente = (c) => Math.round(faltante(c) * (Number(c.precio_venta_unitario) || 0) * 100) / 100

// ¿Hay stock para entregar lo que falta? (los pedidos que no son de catálogo no usan stock)
export const hayStockPara = (c) => c.tipo_cargo !== 'Catalogo' || (Number(c.stock_actual) || 0) >= faltante(c)

// Se puede anular: sin entregar lo puede hacer quien lo pidió o repuestos; ya entregado, solo repuestos.
export const puedeAnular = (c, { esSolicitante, puedeConfirmar }) => {
  if (['anulado', 'rechazado'].includes(c.estado)) return false
  if (c.cantidad_entregada > 0) return !!puedeConfirmar
  return !!(esSolicitante || puedeConfirmar)
}

// ── SRT ──
// Cuánto dura 1 UT es configurable (Configuración → Módulos y tiempos); 6 minutos por defecto.
export const MINUTOS_POR_UT = 6
export const utAHoras = (ut, minutosPorUt = MINUTOS_POR_UT) => Math.round(((Number(ut) || 0) * (Number(minutosPorUt) > 0 ? Number(minutosPorUt) : MINUTOS_POR_UT)) / 60 * 100) / 100
export const utAMinutos = (ut, minutosPorUt = MINUTOS_POR_UT) => Math.round((Number(ut) || 0) * (Number(minutosPorUt) > 0 ? Number(minutosPorUt) : MINUTOS_POR_UT))
// "2954 05 104 – Prueba de centralitas" (lo que se escribe como descripción de la tarea)
export const textoOperacionSrt = (op) => `${op.codigo} – ${op.descripcion}`

// Lee operaciones SRT pegadas desde Excel o un CSV: una por línea, columnas separadas por tabulador o punto y coma,
// en el orden código · descripción · UT · (grupo opcional). La UT admite coma decimal. Salta la línea de títulos.
export function parsearOperacionesSrt(texto) {
  const filas = []; const errores = []
  const lineas = String(texto ?? '').split(/\r?\n/)
  lineas.forEach((linea, i) => {
    if (!linea.trim()) return
    const sep = linea.includes('\t') ? '\t' : ';'
    const c = linea.split(sep).map(x => x.trim())
    const ut = Number(String(c[2] ?? '').replace(',', '.'))
    if (c[2] !== undefined && c[2] !== '' && !Number.isFinite(ut) && filas.length === 0 && errores.length === 0 && /c[oó]digo|operaci[oó]n/i.test(c[0])) return // títulos
    if (c.length < 3) return errores.push({ linea: i + 1, error: 'Faltan columnas (código, descripción y UT).' })
    if (!c[0]) return errores.push({ linea: i + 1, error: 'Falta el código.' })
    if (!c[1]) return errores.push({ linea: i + 1, error: 'Falta la descripción.' })
    if (c[2] === '' || !Number.isFinite(ut) || ut < 0) return errores.push({ linea: i + 1, error: 'La UT tiene que ser un número.' })
    filas.push({ codigo: c[0], descripcion: c[1], ut, ...(c[3] ? { grupo: c[3] } : {}) })
  })
  return { filas, errores }
}
