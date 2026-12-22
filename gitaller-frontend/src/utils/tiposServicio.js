// Tipos de servicio de la OT (los mismos 13 del backend: services/tipos-servicio.js).
// "Pre-entrega cargo fábrica" usa el nombre de la marca configurada; sin marca queda neutro.
const TIPOS = [
  { clave: 'pre_entrega_fabrica', categoria: 'pre_entrega', texto: 'Pre-entrega cargo fábrica', conMarca: (m) => `Pre-entrega cargo ${m}` },
  { clave: 'pre_entrega_interno', categoria: 'pre_entrega', texto: 'Pre-entrega cargo interno' },
  { clave: 'reparacion_garantia', categoria: 'reparacion', texto: 'Reparación en garantía' },
  { clave: 'servicio_m0', categoria: 'servicio', texto: 'Servicio M0' },
  { clave: 'servicio_m1', categoria: 'servicio', texto: 'Servicio M1' },
  { clave: 'servicio_m2', categoria: 'servicio', texto: 'Servicio M2' },
  { clave: 'servicio_m3', categoria: 'servicio', texto: 'Servicio M3' },
  { clave: 'servicio_m12', categoria: 'servicio', texto: 'Servicio M12' },
  { clave: 'reparacion_cliente', categoria: 'reparacion', texto: 'Reparación cargo cliente' },
  { clave: 'garantia_propia', categoria: 'reparacion', texto: 'Garantía propia del taller' },
  { clave: 'otros_interno', categoria: 'otros', texto: 'Otros cargo interno' },
  { clave: 'chapa_cliente', categoria: 'chapa', texto: 'Chapa y pintura cargo cliente' },
  { clave: 'chapa_garantia', categoria: 'chapa', texto: 'Chapa y pintura garantía' }
]

export const opcionesTipoServicio = (marca = '') =>
  TIPOS.map(t => ({ valor: t.clave, texto: t.conMarca && marca ? t.conMarca(marca) : t.texto }))

export const textoTipoServicio = (clave, marca = '') =>
  (opcionesTipoServicio(marca).find(o => o.valor === clave) || {}).texto || ''

// Para elegir varios tipos: se agrupan por categoría (una OT puede ser, por ejemplo, Servicio M1 + Reparación).
export const CATEGORIAS_TIPO_SERVICIO = { servicio: 'Servicios programados', pre_entrega: 'Pre-entrega', reparacion: 'Reparaciones', chapa: 'Chapa y pintura', otros: 'Otros' }

export const gruposTipoServicio = (marca = '') => {
  const grupos = {}
  for (const t of TIPOS) {
    const g = (grupos[t.categoria] ||= { clave: t.categoria, titulo: CATEGORIAS_TIPO_SERVICIO[t.categoria], tipos: [] })
    g.tipos.push({ valor: t.clave, texto: t.conMarca && marca ? t.conMarca(marca) : t.texto })
  }
  // Orden de las categorías: los servicios programados primero (son lo más usado).
  return Object.keys(CATEGORIAS_TIPO_SERVICIO).map(k => grupos[k]).filter(Boolean)
}
