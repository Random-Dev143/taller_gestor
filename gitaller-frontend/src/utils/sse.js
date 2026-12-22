// Lector mínimo de Server-Sent Events sobre fetch. Se usa fetch (y no EventSource) para poder mandar el token en el header
// Authorization: así NUNCA viaja en la URL, que es lo que terminaría en logs. Sin dependencias.

// Parser incremental: se le van pasando trozos de texto y llama onEvento(nombre, datos) por cada evento completo.
// Ignora comentarios (líneas que empiezan con ":", como el latido) y datos que no sean JSON.
export function crearParser(onEvento) {
  let buf = ''
  return (trozo) => {
    buf += trozo.replace(/\r\n/g, '\n')
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const bloque = buf.slice(0, i); buf = buf.slice(i + 2)
      let nombre = 'message'; const datos = []
      for (const linea of bloque.split('\n')) {
        if (linea.startsWith(':')) continue
        if (linea.startsWith('event:')) nombre = linea.slice(6).trim()
        else if (linea.startsWith('data:')) datos.push(linea.slice(5).replace(/^ /, ''))
      }
      if (!datos.length) continue
      try { onEvento(nombre, JSON.parse(datos.join('\n'))) } catch { /* dato que no es JSON: se ignora */ }
    }
  }
}

// Abre la conexión y lee hasta que se cierre (resuelve) o falle (rechaza). `onAbrir` se llama cuando el servidor aceptó.
export async function leerSSE(url, { headers = {}, signal, onAbrir, onEvento }) {
  const res = await fetch(url, { headers: { Accept: 'text/event-stream', ...headers }, signal, cache: 'no-store' })
  if (!res.ok || !res.body) throw new Error(`stream ${res.status}`)
  if (onAbrir) onAbrir()
  const lector = res.body.getReader()
  const decodificador = new TextDecoder()
  const empujar = crearParser(onEvento)
  for (;;) {
    const { value, done } = await lector.read()
    if (done) return
    empujar(decodificador.decode(value, { stream: true }))
  }
}
