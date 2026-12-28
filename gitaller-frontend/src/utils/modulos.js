// Ajustes de módulos del taller (puro, sin Vue). Vienen de la configuración pública del taller.
// Por defecto: repuestos apagado, sin control de stock, 1 UT = 6 minutos.
export const MODOS_REPUESTOS = ['apagado', 'directo', 'con_confirmacion']

export function normalizarModulos(config) {
  const c = config || {}
  const min = Number(c.minutos_por_ut)
  const modo = MODOS_REPUESTOS.includes(c.repuestos_modo) ? c.repuestos_modo : 'apagado'
  const activo = modo !== 'apagado'
  return {
    minutosPorUt: Number.isFinite(min) && min > 0 ? min : 6,
    modoRepuestos: modo,
    repuestosActivo: activo,
    conConfirmacion: modo === 'con_confirmacion',
    // El control de stock solo tiene sentido con el módulo encendido.
    controlStock: activo && !!Number(c.repuestos_control_stock),
    // Marca blanca: sin nombre de marca configurado no se nombra ninguna marca ni se pregunta por "otra marca".
    marcaNombre: String(c.marca_nombre || '').trim(),
    // Exigir al menos un tipo de servicio en la OT (Configuración); solo un 0 explícito lo apaga.
    tipoServicioObligatorio: Number(c.tipo_servicio_obligatorio) !== 0,
    // Contabilidad (cuentas corrientes, compras, tesorería, libros): solo un 0 explícito la apaga.
    contabilidadActiva: Number(c.contabilidad_activa) !== 0,
    nombreMetrica: String(c.eficiencia_nombre || '').trim() || 'Servicios en plazo'
  }
}
