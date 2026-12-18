// Exportación de listas e informes (funciones puras, sin Vue ni DOM).
// Una "hoja" es { nombre, columnas: [{ t, v, tipo }], filas: [objeto o fila] }:
//   t     título de la columna
//   v     de dónde sale el valor: función (fila) => valor, o nombre de propiedad
//   tipo  texto | numero | entero | moneda | porcentaje | fecha  (por defecto texto)
import { moneda, numero } from './formato.js'

export const TIPOS_COLUMNA = ['texto', 'numero', 'entero', 'moneda', 'porcentaje', 'fecha']

const valorDe = (col, fila) => {
  const v = typeof col.v === 'function' ? col.v(fila) : (col.v == null ? undefined : fila?.[col.v])
  return v === undefined ? null : v
}

// "2026-12-01" o "2026-12-01 15:00:00" -> "01/12/2026"
export const fechaTexto = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v ?? '')
}

// Cómo se ve un valor en el PDF (el Excel lleva el valor crudo con su formato de celda).
export function textoCelda(valor, tipo = 'texto') {
  if (valor === null || valor === undefined || valor === '') return ''
  if (tipo === 'moneda') return Number.isFinite(Number(valor)) ? moneda(valor) : String(valor)
  if (tipo === 'numero') return Number.isFinite(Number(valor)) ? numero(valor, 2) : String(valor)
  if (tipo === 'entero') return Number.isFinite(Number(valor)) ? numero(valor, 0) : String(valor)
  if (tipo === 'porcentaje') return Number.isFinite(Number(valor)) ? `${numero(valor, 1)}%` : String(valor)
  if (tipo === 'fecha') return fechaTexto(valor)
  return String(valor)
}

// Pasa las filas (objetos o arreglos) a una matriz de valores crudos, en el orden de las columnas.
export function matriz(columnas, filas) {
  return (filas || []).map(f => columnas.map(c => valorDe(c, f)))
}

export function hojaAExcel(h) {
  return {
    nombre: h.nombre,
    columnas: h.columnas.map(c => ({ titulo: c.t, tipo: TIPOS_COLUMNA.includes(c.tipo) ? c.tipo : 'texto' })),
    filas: matriz(h.columnas, h.filas)
  }
}

export function hojaAPdf(h) {
  return {
    nombre: h.nombre,
    cabecera: h.columnas.map(c => c.t),
    cuerpo: matriz(h.columnas, h.filas).map(f => f.map((v, j) => textoCelda(v, h.columnas[j].tipo))),
    alineacion: h.columnas.map(c => (['numero', 'entero', 'moneda', 'porcentaje'].includes(c.tipo) ? 'right' : 'left'))
  }
}

// Nombre de archivo sin caracteres problemáticos y con la fecha: "ordenes-en-taller_2026-12-17"
export function nombreArchivo(base, hoy = new Date()) {
  const limpio = String(base || 'exportacion').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'exportacion'
  const p = (n) => String(n).padStart(2, '0')
  return `${limpio}_${hoy.getFullYear()}-${p(hoy.getMonth() + 1)}-${p(hoy.getDate())}`
}

// Nombre del archivo de UN turno: {código del turno}_{cliente}_{patente}, p. ej. T-2026-0001_CLIENTE_ABC123, sin fecha. Conserva las mayúsculas; saca tildes y símbolos.
export function nombreArchivoTurno(t) {
  const lim = (x) => String(x == null ? '' : x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return [lim(t.codigo || t.id), lim(t.cliente).slice(0, 40), lim(t.patente)].filter(Boolean).join('_') || 'turno'
}

// Orientación del PDF: apaisado si la tabla es ancha.
export const orientacionPara = (hojas) => (hojas.some(h => h.columnas.length > 6) ? 'landscape' : 'portrait')

// ─── Hojas automáticas ────────────────────────────────────────────────────────
// Para informes con muchas tablas chicas: arma las columnas a partir de las claves del primer objeto.
const titulo = (clave) => { const t = String(clave).replace(/_/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1) }
const tipoPorClave = (clave, valor) => {
  if (/fecha|^dia$|^fecha/.test(clave) && typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}/.test(valor)) return 'fecha'
  if (/pct|porcentaje/.test(clave)) return 'numero'
  if (/monto|total_facturado|facturacion|facturado|costo|precio|venta/.test(clave)) return 'moneda'
  if (typeof valor === 'number') return Number.isInteger(valor) ? 'entero' : 'numero'
  return 'texto'
}

export function hojaAutomatica(nombre, filas, { omitir = [] } = {}) {
  const lista = Array.isArray(filas) ? filas : []
  const muestra = lista.find(f => f && typeof f === 'object') || {}
  const claves = Object.keys(muestra).filter(k => !omitir.includes(k) && (muestra[k] === null || typeof muestra[k] !== 'object'))
  return { nombre, columnas: claves.map(k => ({ t: titulo(k), v: k, tipo: tipoPorClave(k, muestra[k]) })), filas: lista }
}

// Un objeto plano (ej. el resumen) como tabla Indicador / Valor.
export function hojaDeResumen(nombre, objeto) {
  const filas = Object.entries(objeto || {}).filter(([, v]) => v === null || typeof v !== 'object').map(([k, v]) => [titulo(k), v])
  return { nombre, columnas: [{ t: 'Indicador', v: 0 }, { t: 'Valor', v: 1 }], filas }
}
