// Tipos de servicio de la OT (los mismos 13 del backend: services/tipos-servicio.js).
// "Pre-entrega cargo fábrica" usa el nombre de la marca configurada; sin marca queda neutro.
const TIPOS = [
  { clave: 'pre_entrega_fabrica', texto: 'Pre-entrega cargo fábrica', conMarca: (m) => `Pre-entrega cargo ${m}` },
  { clave: 'pre_entrega_interno', texto: 'Pre-entrega cargo interno' },
  { clave: 'reparacion_garantia', texto: 'Reparación en garantía' },
  { clave: 'servicio_m0', texto: 'Servicio M0' },
  { clave: 'servicio_m1', texto: 'Servicio M1' },
  { clave: 'servicio_m2', texto: 'Servicio M2' },
  { clave: 'servicio_m3', texto: 'Servicio M3' },
  { clave: 'servicio_m12', texto: 'Servicio M12' },
  { clave: 'reparacion_cliente', texto: 'Reparación cargo cliente' },
  { clave: 'garantia_propia', texto: 'Garantía propia del taller' },
  { clave: 'otros_interno', texto: 'Otros cargo interno' },
  { clave: 'chapa_cliente', texto: 'Chapa y pintura cargo cliente' },
  { clave: 'chapa_garantia', texto: 'Chapa y pintura garantía' }
]

export const opcionesTipoServicio = (marca = '') =>
  TIPOS.map(t => ({ valor: t.clave, texto: t.conMarca && marca ? t.conMarca(marca) : t.texto }))

export const textoTipoServicio = (clave, marca = '') =>
  (opcionesTipoServicio(marca).find(o => o.valor === clave) || {}).texto || ''
