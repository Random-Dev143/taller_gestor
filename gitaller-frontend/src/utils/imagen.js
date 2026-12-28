// Fotos del celular: una foto de cámara pesa 4–8 MB. Antes de subirla se reduce (lado mayor 1920 px, JPEG) para que
// viaje rápido por el WiFi del taller y no llene la carpeta de documentos; para un legajo sobra detalle.

// Tamaño final manteniendo la proporción; nunca agranda.
export function tamanoDestino(ancho, alto, maximo = 1920) {
  if (!(ancho > 0) || !(alto > 0)) return { ancho: 0, alto: 0 }
  const mayor = Math.max(ancho, alto)
  if (mayor <= maximo) return { ancho, alto }
  const f = maximo / mayor
  return { ancho: Math.round(ancho * f), alto: Math.round(alto * f) }
}

// Devuelve un Blob JPEG. Si el navegador no puede decodificar la imagen, devuelve el archivo original.
export async function reducirImagen(archivo, { maximo = 1920, calidad = 0.82 } = {}) {
  try {
    const bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
    const { ancho, alto } = tamanoDestino(bmp.width, bmp.height, maximo)
    const canvas = document.createElement('canvas')
    canvas.width = ancho; canvas.height = alto
    canvas.getContext('2d').drawImage(bmp, 0, 0, ancho, alto)
    if (bmp.close) bmp.close()
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', calidad))
    return blob && blob.size > 0 && blob.size < archivo.size ? blob : (blob && archivo.type !== 'image/jpeg' ? blob : archivo)
  } catch (_) {
    return archivo
  }
}
