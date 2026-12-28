// Presentación de los plazos de garantía calculados por el servidor (Fase 3). Puro, sin Vue.
const fecha = (s) => { const [a, m, d] = String(s || '').slice(0, 10).split('-'); return a && m && d ? `${d}/${m}/${a}` : '' }

// Una etiqueta corta para la lista: lo más urgente primero (reclamo, después la pieza).
export function chipPlazo(p) {
  if (!p) return null
  const dias = p.dias_para_reclamar
  if (p.estado_reclamo === 'vencido') return { texto: `Reclamo vencido el ${fecha(p.limite_reclamo)}`, clase: 'critica' }
  if (p.estado_reclamo === 'por_vencer') return { texto: dias === 0 ? 'Hoy vence el reclamo' : `Reclamar en ${dias} ${dias === 1 ? 'día' : 'días'} (${fecha(p.limite_reclamo)})`, clase: 'alta' }
  if (p.estado_pieza === 'envio_pedido') return { texto: 'Enviar la pieza a la marca', clase: 'alta' }
  if (p.estado_pieza === 'descartable') return { texto: 'Pieza descartable', clase: 'info' }
  if (p.alertas && p.alertas.length) return { texto: p.alertas[0].texto, clase: 'media' }
  if (p.estado_reclamo === 'en_plazo') return { texto: `Reclamar hasta el ${fecha(p.limite_reclamo)}`, clase: 'ok' }
  return null
}

// Para el aviso de arriba del panel: cuántas OT tienen algo para atender, por gravedad.
export function resumenAlertas(filas) {
  const r = { criticas: 0, altas: 0, otras: 0, total: 0 }
  for (const f of filas || []) {
    const n = f.plazos && f.plazos.nivel
    if (!n) continue
    r.total += 1
    if (n === 'critica') r.criticas += 1
    else if (n === 'alta') r.altas += 1
    else r.otras += 1
  }
  return r
}
export const fechaPlazo = fecha
