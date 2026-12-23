// Etiquetas de repuestos y de ubicaciones: un único "diseño" (qué va dónde, en milímetros) que sirve para tres salidas:
//   · PDF con el tamaño exacto de la etiqueta (una página por etiqueta): se imprime en cualquier impresora con driver.
//   · ZPL (Zebra y compatibles) para mandar directo a una térmica.
//   · SVG para la vista previa en pantalla.
// Funciones puras salvo pdfEtiquetas (carga jsPDF recién al usarla). El código de barras es Code 128 (utils/codigoBarras.js).
import { code128, barras, codificable } from './codigoBarras.js'
import { moneda } from './formato.js'

export const CONFIG_DEFECTO = {
  ancho_mm: 50, alto_mm: 30, dpi: 203, salida: 'pdf', copias: 1,
  campos: { np: true, descripcion: true, ubicacion: true, marca: false, precio: false }
}

const PT_POR_MM = 72 / 25.4
const clamp = (n, a, b) => Math.min(Math.max(n, a), b)
const aDots = (mm, dpi) => Math.round((mm * dpi) / 25.4)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

export const unirConfig = (c = {}) => ({ ...CONFIG_DEFECTO, ...c, campos: { ...CONFIG_DEFECTO.campos, ...(c.campos || {}) } })

// ── Ítems ──
export const itemDePieza = (p, copias) => ({
  tipo: 'pieza', np: p.np, descripcion: p.descripcion || '', marca: p.marca || '', ubicacion: p.ubicacion_fisica || '',
  precio: p.precio_venta_actual, codigo: p.np, copias
})
export const itemDeUbicacion = (u, copias) => ({ tipo: 'ubicacion', etiqueta: u.etiqueta, deposito: u.deposito || '', codigo: `UB-${u.id}`, copias })

// Código que va en las barras: tiene que poder codificarse; si el NP trae algo raro (tildes), se usa solo letras y números.
export function codigoDe(item) {
  const c = String(item.codigo ?? item.np ?? '').trim()
  if (codificable(c)) return c
  const limpio = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '')
  return codificable(limpio) ? limpio : ''
}

// Parte un texto en hasta `maxLineas` líneas que entren en `anchoMm` (ancho estimado por carácter = 0,5 × alto de letra).
export function ajustarTexto(texto, anchoMm, altoLetraMm, maxLineas = 2) {
  const porLinea = Math.max(4, Math.floor(anchoMm / (altoLetraMm * 0.5)))
  const palabras = String(texto ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  const lineas = []
  let actual = ''
  for (const pal of palabras) {
    const prueba = actual ? `${actual} ${pal}` : pal
    if (prueba.length <= porLinea) { actual = prueba; continue }
    if (actual) lineas.push(actual)
    actual = pal.length > porLinea ? pal.slice(0, porLinea) : pal
    if (lineas.length === maxLineas) break
  }
  if (actual && lineas.length < maxLineas) lineas.push(actual)
  const usadas = lineas.join(' ').length
  const total = palabras.join(' ').length
  if (usadas < total && lineas.length) {
    const ult = lineas[lineas.length - 1]
    lineas[lineas.length - 1] = (ult.length >= porLinea ? ult.slice(0, porLinea - 1) : ult) + '…'
  }
  return lineas.slice(0, maxLineas)
}

// ── Diseño ──
// Devuelve { ancho, alto, elementos, modulo_mm, modulo_dots, densidad_ok, desborda, codigo }.
//   elemento texto:  { t: 'texto', x, y, w, h, texto, negrita, alinear }   (h = alto de letra en mm; y = arriba de la línea)
//   elemento barras: { t: 'barras', x, y, w, h, codigo, modulo_mm }
export function disenarEtiqueta(item, cfgIn = {}) {
  const cfg = unirConfig(cfgIn)
  const W = Number(cfg.ancho_mm), H = Number(cfg.alto_mm)
  const m = W < 40 ? 1.5 : 2
  const inner = W - 2 * m
  const codigo = codigoDe(item)
  const els = []
  let densidad_ok = true, desborda = false, modulo_mm = 0, modulo_dots = 0

  const barrasEl = (y, h) => {
    if (!codigo) return null
    const { modulos } = barras(codigo)
    modulo_mm = Math.min(inner / modulos, 0.5)
    modulo_dots = Math.floor(aDots(inner, cfg.dpi) / modulos)
    densidad_ok = modulo_dots >= 2 && modulo_mm >= 0.19
    const w = modulo_mm * modulos
    return { t: 'barras', x: m + (inner - w) / 2, y, w, h, codigo, modulo_mm }
  }

  if (item.tipo === 'ubicacion') {
    const hGrande = clamp(H * 0.34, 4, 11)
    let y = m
    if (item.deposito) { const hs = clamp(H * 0.1, 2, 3.2); els.push({ t: 'texto', x: m, y, w: inner, h: hs, texto: item.deposito, alinear: 'center' }); y += hs * 1.3 }
    els.push({ t: 'texto', x: m, y, w: inner, h: hGrande, texto: item.etiqueta, negrita: true, alinear: 'center' })
    y += hGrande * 1.2
    const hCod = clamp(H * 0.09, 2, 3)
    const hBar = H - m - y - hCod * 1.4
    if (hBar < 5) desborda = true
    const b = barrasEl(y, Math.max(hBar, 5))
    if (b) { els.push(b); els.push({ t: 'texto', x: m, y: b.y + b.h + 0.4, w: inner, h: hCod, texto: codigo, alinear: 'center' }) }
    return { ancho: W, alto: H, elementos: els, modulo_mm, modulo_dots, densidad_ok, desborda, codigo }
  }

  // Pieza: se achica la letra (hasta 60 %) si no entra el código de barras.
  for (let escala = 1; escala >= 0.59; escala -= 0.1) {
    els.length = 0; desborda = false
    const hNp = clamp(H * 0.17, 2.6, 5.2) * escala
    const hDesc = hNp * 0.62
    let y = m
    if (cfg.campos.np && item.np) { els.push({ t: 'texto', x: m, y, w: inner, h: hNp, texto: item.np, negrita: true, alinear: 'left' }); y += hNp * 1.2 }
    if (cfg.campos.descripcion && item.descripcion) {
      const lineas = ajustarTexto(item.descripcion, inner, hDesc, escala < 0.8 ? 1 : 2)
      for (const l of lineas) { els.push({ t: 'texto', x: m, y, w: inner, h: hDesc, texto: l, alinear: 'left' }); y += hDesc * 1.2 }
    }
    const extra = []
    if (cfg.campos.ubicacion && item.ubicacion) extra.push(item.ubicacion)
    if (cfg.campos.marca && item.marca) extra.push(item.marca)
    if (cfg.campos.precio && Number.isFinite(Number(item.precio)) && item.precio !== null) extra.push(moneda(item.precio))
    if (extra.length) { els.push({ t: 'texto', x: m, y, w: inner, h: hDesc, texto: extra.join(' · '), alinear: 'left' }); y += hDesc * 1.2 }
    const hCod = hDesc * 0.9
    const hBar = H - m - y - hCod * 1.4
    if (hBar >= 6 || escala < 0.6) {
      if (hBar < 5) desborda = true
      const b = barrasEl(y + 0.3, Math.max(hBar, 5))
      if (b) { els.push(b); els.push({ t: 'texto', x: m, y: b.y + b.h + 0.4, w: inner, h: hCod, texto: codigo, alinear: 'center' }) }
      break
    }
  }
  return { ancho: W, alto: H, elementos: els, modulo_mm, modulo_dots, densidad_ok, desborda, codigo }
}

// Lista de etiquetas a imprimir, con las copias repetidas.
export function expandir(items, cfgIn = {}) {
  const cfg = unirConfig(cfgIn)
  const out = []
  for (const it of items || []) {
    const n = clamp(Math.round(Number(it.copias ?? cfg.copias) || 1), 1, 999)
    for (let i = 0; i < n; i++) out.push(it)
  }
  return out
}

// ── ZPL ──
const zplTexto = (s) => String(s ?? '').replace(/[\^~\\]/g, ' ')

export function zplEtiquetas(items, cfgIn = {}) {
  const cfg = unirConfig(cfgIn)
  const dpi = Number(cfg.dpi) || 203
  const PW = aDots(cfg.ancho_mm, dpi), LL = aDots(cfg.alto_mm, dpi)
  const partes = []
  for (const it of items || []) {
    const d = disenarEtiqueta(it, cfg)
    const copias = clamp(Math.round(Number(it.copias ?? cfg.copias) || 1), 1, 999)
    let z = `^XA^CI28^PW${PW}^LL${LL}^LH0,0^PR4`
    for (const e of d.elementos) {
      if (e.t === 'texto') {
        const h = aDots(e.h * 1.15, dpi), w = Math.round(h * 0.62)
        z += `^FO${aDots(e.x, dpi)},${aDots(e.y, dpi)}^A0N,${h},${w}^FB${aDots(e.w, dpi)},1,0,${e.alinear === 'center' ? 'C' : 'L'},0^FD${zplTexto(e.texto)}^FS`
      } else {
        const mod = Math.max(1, Math.floor(aDots(e.w, dpi) / barras(e.codigo).modulos))
        const anchoReal = mod * barras(e.codigo).modulos
        const x = aDots(e.x, dpi) + Math.max(0, Math.round((aDots(e.w, dpi) - anchoReal) / 2))
        z += `^FO${x},${aDots(e.y, dpi)}^BY${mod},3,${aDots(e.h, dpi)}^BCN,${aDots(e.h, dpi)},N,N,N,A^FD${zplTexto(e.codigo)}^FS`
      }
    }
    z += `^PQ${copias},0,1,N^XZ`
    partes.push(z)
  }
  return partes.join('\n')
}

// ── SVG (vista previa) ──
export function svgEtiqueta(item, cfgIn = {}) {
  const d = disenarEtiqueta(item, cfgIn)
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.ancho} ${d.alto}" width="100%" role="img" aria-label="Vista previa de la etiqueta"><rect width="${d.ancho}" height="${d.alto}" fill="#fff" stroke="#999" stroke-width="0.2"/>`
  for (const e of d.elementos) {
    if (e.t === 'texto') {
      const anchor = e.alinear === 'center' ? 'middle' : 'start'
      const x = e.alinear === 'center' ? e.x + e.w / 2 : e.x
      s += `<text x="${x.toFixed(2)}" y="${(e.y + e.h * 0.85).toFixed(2)}" font-size="${e.h.toFixed(2)}" font-family="Helvetica, Arial, sans-serif" font-weight="${e.negrita ? 700 : 400}" text-anchor="${anchor}" fill="#000" textLength="${Math.min(e.w, e.texto.length * e.h * 0.5).toFixed(2)}" lengthAdjust="spacingAndGlyphs">${esc(e.texto)}</text>`
    } else {
      for (const b of barras(e.codigo).barras) s += `<rect x="${(e.x + b.x * e.modulo_mm).toFixed(3)}" y="${e.y.toFixed(2)}" width="${(b.w * e.modulo_mm).toFixed(3)}" height="${e.h.toFixed(2)}" fill="#000"/>`
    }
  }
  return s + '</svg>'
}

// ── PDF ── (una página por etiqueta, del tamaño exacto de la etiqueta)
export async function pdfEtiquetas(items, cfgIn = {}) {
  const cfg = unirConfig(cfgIn)
  const lista = expandir(items, cfg)
  if (!lista.length) throw new Error('No hay etiquetas para imprimir.')
  const mod = await import('jspdf')
  const jsPDF = mod.jsPDF || mod.default?.jsPDF || mod.default
  const W = Number(cfg.ancho_mm), H = Number(cfg.alto_mm)
  const doc = new jsPDF({ orientation: W >= H ? 'landscape' : 'portrait', unit: 'mm', format: [Math.min(W, H), Math.max(W, H)], compress: true })
  lista.forEach((it, i) => {
    if (i > 0) doc.addPage([Math.min(W, H), Math.max(W, H)], W >= H ? 'landscape' : 'portrait')
    const d = disenarEtiqueta(it, cfg)
    doc.setTextColor(0); doc.setFillColor(0)
    for (const e of d.elementos) {
      if (e.t === 'texto') {
        doc.setFont('helvetica', e.negrita ? 'bold' : 'normal')
        let pt = e.h * PT_POR_MM
        doc.setFontSize(pt)
        const ancho = doc.getTextWidth(e.texto)
        if (ancho > e.w) { pt = pt * (e.w / ancho); doc.setFontSize(pt) }
        const x = e.alinear === 'center' ? e.x + e.w / 2 : e.x
        doc.text(e.texto, x, e.y + e.h * 0.85, { align: e.alinear === 'center' ? 'center' : 'left' })
      } else {
        for (const b of barras(e.codigo).barras) doc.rect(e.x + b.x * e.modulo_mm, e.y, b.w * e.modulo_mm, e.h, 'F')
      }
    }
  })
  return doc.output('blob')
}

export { code128 }
