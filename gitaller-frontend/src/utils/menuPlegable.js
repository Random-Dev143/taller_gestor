// Estado abierto/cerrado de las categorías de la barra lateral. Por defecto todas están plegadas.
// Se guarda en el almacenamiento local del navegador (sobrevive al cierre de sesión y al apagado de la PC) y por usuario:
// dos personas que comparten la PC no se pisan la posición del menú.
const PREFIJO = 'gitaller.menu.'

export const claveDeUsuario = (usuario) => {
  const id = usuario && (usuario.id ?? usuario.email ?? usuario.legajo)
  return id == null || id === '' ? null : PREFIJO + String(id).toLowerCase()
}

// Devuelve { [idGrupo]: true } solo con los grupos abiertos y que existen hoy (un grupo que ya no existe se descarta).
export function leerAbiertos(almacen, clave, idsValidos) {
  if (!almacen || !clave) return {}
  try {
    const crudo = JSON.parse(almacen.getItem(clave) || '[]')
    if (!Array.isArray(crudo)) return {}
    const ok = new Set(idsValidos)
    return Object.fromEntries(crudo.filter(id => ok.has(id)).map(id => [id, true]))
  } catch { return {} }
}

export function guardarAbiertos(almacen, clave, abiertos) {
  if (!almacen || !clave) return
  try { almacen.setItem(clave, JSON.stringify(Object.keys(abiertos).filter(id => abiertos[id]))) } catch { /* sin espacio o bloqueado: el menú sigue andando */ }
}
