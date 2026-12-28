// Tipos de documento del legajo de una OT. La clave es la que guarda el backend (ot_documentos.tipo).
export const TIPOS_LEGAJO = [
  { clave: 'presupuesto', etiqueta: 'Presupuesto' },
  { clave: 'ot', etiqueta: 'OT (orden de trabajo / cierre)' },
  { clave: 'oc', etiqueta: 'OC (orden de compra)' },
  { clave: 'fa', etiqueta: 'FA (factura)' },
  { clave: 'informe', etiqueta: 'Informe técnico' },
  { clave: 'otro', etiqueta: 'Otro documento' }
]

const CORTAS = { presupuesto: 'Presupuesto', ot: 'Orden de cierre', oc: 'Orden de compra', fa: 'Factura', foto: 'Foto', informe: 'Informe técnico', otro: 'Documento' }

// Nombre corto de un documento para mostrar en listas.
export const etiquetaTipo = (tipo) => CORTAS[tipo] || 'Documento'
export const esFoto = (d) => !!d && d.tipo === 'foto'
