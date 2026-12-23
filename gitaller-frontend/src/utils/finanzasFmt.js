// Formatos y textos compartidos por las pantallas de Facturación y finanzas.
export const plata = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(Number(n) || 0)
export const fechaCorta = (f) => { if (!f) return ''; const [y, m, d] = String(f).slice(0, 10).split('-'); return d && m && y ? `${d}/${m}/${y}` : f }
export const hoyIso = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
export const ESTADO_TXT = { borrador: 'Borrador', emitido: 'Emitido', anulado: 'Anulado', facturado: 'Facturado' }
export const ESTADO_CLASE = { borrador: 'status-wait', emitido: 'status-progress', anulado: 'status-danger', facturado: 'status-done' }
export const MEDIO_TXT = { efectivo: 'Efectivo', transferencia: 'Transferencia', cheque: 'Cheque', tarjeta: 'Tarjeta', retencion: 'Retención', otro: 'Otro' }
// Total de una lista de ítems con IVA por ítem (para mostrar mientras se escribe; el servidor es quien manda).
export const totalesItems = (items) => {
  let neto = 0; let iva = 0
  for (const it of items) {
    const n = Math.round((Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0) * 100) / 100
    neto += n; iva += Math.round(n * (Number(it.alicuota) || 0)) / 100
  }
  neto = Math.round(neto * 100) / 100; iva = Math.round(iva * 100) / 100
  return { neto, iva, total: Math.round((neto + iva) * 100) / 100 }
}
