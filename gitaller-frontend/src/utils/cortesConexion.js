// Seguimiento de los cortes de conexión con el backend, visto desde este equipo.
// Un corte empieza con el primer pedido que no llega al servidor y termina con el primero que vuelve a responder.
// Al terminar se guarda en este equipo (últimos 30) y se avisa al backend, que lo deja en su registro.
// Sin Vue ni red propia: todo entra por parámetros, para poder probarlo.
const MAX = 30

export function crearRastreador({ ahora = () => Date.now(), guardar = () => {}, enviar = () => {}, pantalla = () => '' } = {}) {
  let abierto = null
  return {
    fallo(motivo) {
      if (!abierto) abierto = { desde: ahora(), motivo: String(motivo || 'sin respuesta').slice(0, 160), pantalla: String(pantalla() || '').slice(0, 80), intentos: 0 }
      abierto.intentos += 1
      return abierto
    },
    exito() {
      if (!abierto) return null
      const fin = ahora()
      const corte = { desde: new Date(abierto.desde).toISOString(), hasta: new Date(fin).toISOString(), segundos: Math.max(1, Math.round((fin - abierto.desde) / 1000)), motivo: abierto.motivo, pantalla: abierto.pantalla, intentos: abierto.intentos }
      abierto = null
      guardar(corte)
      enviar(corte)
      return corte
    },
    abierto: () => abierto
  }
}

const CLAVE = 'gitaller_cortes_conexion'
export function leerCortes(almacen = globalThis.localStorage) {
  try { const l = JSON.parse(almacen.getItem(CLAVE) || '[]'); return Array.isArray(l) ? l : [] } catch { return [] }
}
export function guardarCorte(corte, almacen = globalThis.localStorage) {
  try { almacen.setItem(CLAVE, JSON.stringify([corte, ...leerCortes(almacen)].slice(0, MAX))) } catch { /* sin almacenamiento: no pasa nada */ }
}
export function textoDuracion(seg) {
  if (seg < 60) return `${seg} s`
  if (seg < 3600) return `${Math.floor(seg / 60)} min ${seg % 60} s`
  return `${Math.floor(seg / 3600)} h ${Math.floor((seg % 3600) / 60)} min`
}
