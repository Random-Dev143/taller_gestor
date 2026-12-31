// Buscador de pantallas del menú: acepta varias palabras (todas tienen que aparecer), sin importar mayúsculas ni tildes.
// Cada pantalla se busca por su nombre, por su categoría y por una lista de palabras clave de lo que contiene.
export const normalizar = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

// items: [{ texto, grupo, palabras }] → los que coinciden, primero los que tienen la palabra en el nombre.
export function buscarPantallas(items, consulta) {
  const tokens = normalizar(consulta).split(/\s+/).filter(Boolean)
  if (!tokens.length) return []
  const res = []
  items.forEach((it, orden) => {
    const nombre = normalizar(it.texto), grupo = normalizar(it.grupo), claves = normalizar(it.palabras)
    const todo = `${nombre} ${grupo} ${claves}`
    if (!tokens.every(t => todo.includes(t))) return
    const puntos = tokens.reduce((s, t) => s + (nombre.includes(t) ? 3 : 0) + (grupo.includes(t) ? 1 : 0), 0)
    res.push({ it, puntos, orden })
  })
  return res.sort((a, b) => b.puntos - a.puntos || a.orden - b.orden).map(r => r.it)
}
