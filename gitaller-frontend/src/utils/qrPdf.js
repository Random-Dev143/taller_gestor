// Dibuja un código QR como cuadraditos vectoriales dentro de un PDF de jsPDF (nítido al imprimir, sin imágenes).
import qrcode from '../vendor/qrcode.js'

// Matriz de módulos (true = negro) para un texto. Corrección de errores M: aguanta suciedad y dobleces.
export function matrizQR(texto) {
  const q = qrcode(0, 'M')
  q.addData(String(texto))
  q.make()
  const n = q.getModuleCount()
  const filas = []
  for (let r = 0; r < n; r++) { const f = []; for (let c = 0; c < n; c++) f.push(q.isDark(r, c)); filas.push(f) }
  return filas
}

// x, y, lado en mm. Deja un margen blanco de 1 módulo alrededor.
export function dibujarQR(doc, texto, x, y, lado) {
  const m = matrizQR(texto)
  const n = m.length
  const paso = lado / (n + 2)
  doc.setFillColor(255, 255, 255); doc.rect(x, y, lado, lado, 'F')
  doc.setFillColor(0, 0, 0)
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) doc.rect(x + (c + 1) * paso, y + (r + 1) * paso, paso + 0.02, paso + 0.02, 'F')
  }
  return n
}
