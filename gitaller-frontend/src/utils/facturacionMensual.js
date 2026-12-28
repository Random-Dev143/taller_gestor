// Textos y cuentas del informe «Facturado y trabajo del mes» (puro, sin Vue).
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export const nombreMes = (mes) => {
  const [a, m] = String(mes || '').split('-').map(Number)
  return a && m >= 1 && m <= 12 ? `${MESES[m - 1]} de ${a}` : String(mes || '')
}
export const mesCorto = (mes) => {
  const [a, m] = String(mes || '').split('-').map(Number)
  return a && m ? `${MESES[m - 1].slice(0, 3)} ${String(a).slice(2)}` : String(mes || '')
}
export const moverMes = (mes, n) => {
  const [a, m] = String(mes).split('-').map(Number)
  const d = new Date(Date.UTC(a, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
export const ETIQUETA_PENDIENTE = { sin_facturar: 'Sin facturar', facturada_despues: 'Facturada después', facturada_en_parte: 'Facturada en parte' }
export const diaCorto = (s) => { const [a, m, d] = String(s || '').slice(0, 10).split('-'); return a && m && d ? `${d}/${m}/${a}` : '' }

// Del trabajo del mes: qué parte ya está facturada (en el mes o después) y cuánto falta.
export function resumenTrabajo(lado) {
  const l = lado || {}
  const monto = Number(l.monto) || 0
  const facturado = (Number(l.facturado_en_el_mes) || 0) + (Number(l.facturado_despues) || 0)
  return { monto, facturado, falta: Number(l.sin_facturar) || 0, pct: monto > 0 ? Math.round((facturado / monto) * 100) : null }
}
