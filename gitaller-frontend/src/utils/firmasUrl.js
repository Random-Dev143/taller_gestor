// Las firmas de los legajos se sirven solo con sesión: la imagen lleva el token en ?t= (una etiqueta <img> no puede mandar encabezados).
// El logo del taller es público y no lo necesita.
export function urlConSesion(base, ruta, token) {
  const r = String(ruta || '')
  if (!r) return ''
  if (/^\/firmas\/logo_taller/i.test(r)) return `${base}${r}`
  const sep = r.includes('?') ? '&' : '?'
  return token ? `${base}${r}${sep}t=${encodeURIComponent(token)}` : `${base}${r}`
}
