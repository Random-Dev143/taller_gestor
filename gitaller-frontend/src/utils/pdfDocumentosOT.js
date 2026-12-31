// Documentos de la Fase 2 (A4, vectoriales con jsPDF): OT de ingreso (+ dorso), Orden de Cierre y Anexo de garantía.
// Los datos los arma el servidor (GET /cumplimiento/os/:ot/documento/:tipo) y ahí mismo se registra la impresión (copia n.° + sello).
// Diseño: docs/dev-2/diseno/OT_9660_borrador_diseno.pdf. Cada copia lleva un QR con su número y sello; se comprueba en la app con «Verificar copia».
import { textoTipoServicio } from './tiposServicio.js'
import { dibujarQR } from './qrPdf.js'

export const CONDICIONES_GENERALES = [
  ['I - ORDEN DE TRABAJO', 'Las reparaciones o trabajos a realizar por el taller son los especificados en la orden de trabajo, a la cual el cliente presta expresa conformidad.'],
  ['II - PRESUPUESTO', 'Tendrá validez únicamente el presupuesto extendido por escrito y su tiempo de vigencia será el que expresamente se establezca en el mismo. En caso de que el Taller considere necesario efectuar adiciones, la suma presupuestada podrá ser válidamente hasta un 15% sin consultar al cliente. Serán a cargo del cliente los trabajos para efectuar el presupuesto (p. ej.: desarme) aún cuando la obra no se llegue a ejecutar.'],
  ['III - AUTORIZACIÓN', 'La presente "Orden de Trabajo" implica la autorización para efectuar viajes de prueba y traslado de la unidad en reparación a talleres especializados, como así también para ceder los trabajos que por sus características especiales deban realizar por mencionados talleres.'],
  ['IV - FACTURACIÓN Y PAGOS', 'En la facturación de los trabajos efectuados se indicarán los repuestos, materiales y viajes de prueba, como así también los precios de la mano de obra. Se tendrán por aceptadas por el cliente las facturas no observadas dentro de los 10 días recibidas.'],
  ['V - ENTREGA Y RECEPCIÓN', 'El Taller mantendrá el plazo de entrega convenido salvo aumento del volumen de trabajo, en cuyo caso dicho plazo será ampliado proporcionalmente. No se considerará incumplimiento del plazo de entrega las demoras que se ocasionen en los trabajos por culpa del cliente. En caso de que por cualquier motivo se produjeran demoras mayores el Taller se compromete a dar aviso inmediato de las mismas al cliente. Con la recepción sin objeciones, por parte del cliente, de la unidad u objeto reparado, se considera aceptada la reparación, no haciéndose responsable el Taller por reclamos anteriores. El cliente incurre en atrasos si no retira el objeto reparado previo pago, en el término y forma de tres días de haber sido informado de la terminación de los trabajos y de haberse puesto a su disposición la factura correspondiente. En ese supuesto, y sin perjuicio de lo establecido en la cláusula IV precedente, el Taller encargará a cuenta del cliente los gastos de estacionamiento y/o almacenamiento de objeto reparado.'],
  ['VI - RESPONSABILIDAD', 'El Taller no se responsabiliza por daños y pérdidas ocasionadas a la unidad u objeto en reparación que no se produzcan por su culpa.'],
  ['VII - REPUESTOS Y PIEZAS REEMPLAZADAS', 'Todos los accesorios y repuestos así como los conjuntos de recambio, quedarán como propiedad del taller hasta el pago total de las facturas correspondientes. Las piezas reemplazadas serán de propiedad del taller si al otorgar la autorización de la reparación no se hubiese convenido lo contrario.'],
  ['VIII - DERECHO DE RETENCIÓN', 'El Taller tiene derecho de retención sobre el objeto recibido con orden de reparación.']
]

export const fechaCorta = (s) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/)
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`
}
export const dinero = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n) || 0)
export const miles = (n) => (n === null || n === undefined || n === '' ? '' : new Intl.NumberFormat('es-AR').format(Number(n)))
export const signo = (n) => (n === null || n === undefined ? '' : `${n > 0 ? '+' : ''}${n}`)
const sn = (v) => (v ? 'Sí' : 'No')
const caja = (v) => (v ? '[X]' : '[  ]')

export const nombreArchivo = (d) => ({ ingreso: `OT ${d.ot} - ingreso`, cierre: `Orden de cierre - OT ${d.ot}`, garantia: `Anexo de garantia - OT ${d.ot}` }[d.tipo] + '.pdf')

export const pieDePagina = (d, titulo) => {
  const i = d.impresion
  const copia = i.original ? 'ORIGINAL' : `COPIA ${i.copia_numero}`
  return `${titulo} ${d.ot} · Rev. ${i.revision}${i.sellada ? ' SELLADA' : ''} · ${copia} · Impreso ${i.impreso_en ? fechaCorta(i.impreso_en.replace(' ', 'T')) : ''} por: ${i.impreso_por} · Copia n.° ${i.copia_numero}`
}

// Firma del cliente tomada en pantalla: la imagen, quién firmó y el sello propio de la firma.
const dibujarFirma = (doc, f, x, y, w, h) => {
  if (!f || !f.png) return
  try { doc.addImage(f.png, 'PNG', x + 2, y, w - 4, h - 5) } catch (_) { /* si la imagen no se puede dibujar, queda el recuadro en blanco */ }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(5.5); doc.setTextColor(60)
  const rel = f.relacion === 'autorizado' ? 'autorizado' : 'titular'
  doc.text(`Firmó en pantalla: ${f.nombre} · DNI ${f.dni} · ${rel} · ${f.fecha || ''} · Sello ${String(f.hash_firma || '').slice(0, 16)}`, x + 1.5, y + h - 1, { maxWidth: w - 3 })
}

export async function armarDocumentoPDF(d) {
  const [m1, m2] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const jsPDF = m1.jsPDF || m1.default
  const autoTable = typeof m2.default === 'function' ? m2.default : (m2.autoTable || m2.default?.default || m2.default)
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = 210, M = 10, ANCHO = W - 2 * M
  const gris = [90, 90, 90]
  let pagina = 0

  const cabecera = (titulo, nro, filasCaja) => {
    pagina += 1
    if (pagina > 1) doc.addPage()
    doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(16)
    doc.text(d.taller.nombre || 'Taller', M, 16)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...gris)
    let y = 20
    if (d.taller.marca) { doc.text(`Concesionario oficial ${d.taller.marca}`, M, y); y += 3.5 }
    if (d.taller.direccion) { doc.text(d.taller.direccion, M, y); y += 3.5 }
    if (d.taller.telefono) { doc.text(`Tel.: ${d.taller.telefono}`, M, y); y += 3.5 }
    if (d.taller.cuit) doc.text(`CUIT ${d.taller.cuit}`, M, y)
    doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(12)
    doc.text(titulo, 95, 14, { align: 'center' })
    doc.setFontSize(20); doc.text(nro, 95, 24, { align: 'center' })
    autoTable(doc, {
      startY: 10, margin: { left: 138, right: M }, theme: 'grid', styles: { fontSize: 7, cellPadding: 1 }, tableWidth: 62,
      columnStyles: { 0: { textColor: gris, cellWidth: 24 }, 1: { fontStyle: 'bold', halign: 'right' } }, body: filasCaja
    })
    return Math.max(doc.lastAutoTable.finalY, 32) + 3
  }
  const titulo = (texto, y) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(0); doc.text(texto, M, y + 2); return y + 3.5 }
  const campos = (y, items, columnas = items.length) => {
    // Una grilla de «etiqueta chica / valor en negrita» con borde, como en el diseño.
    const w = ANCHO / columnas, alto = 9
    items.forEach(([et, val], i) => {
      const fila = Math.floor(i / columnas), col = i % columnas
      const x = M + col * w, yy = y + fila * alto
      doc.setDrawColor(150); doc.rect(x, yy, w, alto)
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6); doc.setTextColor(...gris); doc.text(String(et).toUpperCase(), x + 1.5, yy + 3)
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(0)
      doc.text(doc.splitTextToSize(String(val ?? '') || '—', w - 3).slice(0, 1), x + 1.5, yy + 7.2)
    })
    return y + Math.ceil(items.length / columnas) * alto + 3
  }
  const pie = (texto) => {
    const total = doc.getNumberOfPages()
    for (let p = 1; p <= total; p++) {
      doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(...gris)
      doc.setDrawColor(180); doc.line(M, 287, W - M, 287)
      doc.text(texto(p), M, 291); doc.text(`Página ${p} de ${total}`, W - M, 291, { align: 'right' })
    }
  }
  const tipos = (d.tipos_servicio || []).map(t => textoTipoServicio(t, d.taller.marca)).filter(Boolean).join(' + ') || '—'
  const cajaCabecera = (extra = []) => [
    ['Preorden', d.datos.preorden || '—'], ...extra,
    ['Revisión', `${d.impresion.revision} · ${d.impresion.sellada ? 'SELLADA' : (d.impresion.original ? 'ORIGINAL' : 'COPIA')}`]
  ]
  const op = d.operaciones || []

  if (d.tipo === 'ingreso') {
    let y = cabecera('ORDEN DE TRABAJO', `N° ${d.ot}`, cajaCabecera([['Alta', fechaCorta(d.ingreso)], ['Hora prometida', fechaCorta(d.datos.hora_prometida) || '—'], ['Hora reprogramada', fechaCorta(d.datos.hora_reprogramada) || '—']]))
    y = campos(y, [['Tipo de servicio', tipos], ['Prioridad', d.prioridad], ['Retorno', `${caja(d.datos.retorno)} Sí   ${caja(!d.datos.retorno)} No`], ['Contrato de mant.', `${caja(d.datos.contrato_mantenimiento)} Sí   ${caja(!d.datos.contrato_mantenimiento)} No`]], 4)
    y = campos(y, [['Cliente', d.cliente.nombre], ['CUIT', d.cliente.cuit]], 2)
    y = campos(y, [['Domicilio', d.cliente.domicilio], ['Teléfono / contacto', `${d.cliente.telefono}${d.cliente.contacto ? ` · ${d.cliente.contacto}` : ''}`]], 2)
    y = campos(y, [['Chasis / VIN', d.unidad.chasis], ['Motor', d.unidad.motor], ['Patente', d.unidad.patente], ['Modelo', d.unidad.modelo]], 4)
    y = campos(y, [['Km', miles(d.km_ingreso)], ['Horas motor', miles(d.horas_motor)], ['F. entrega', fechaCorta(d.unidad.fecha_entrega)], ['Fin garantía', fechaCorta(d.unidad.fin_garantia)], ['VAN', d.unidad.van], ['C. vendedor', d.unidad.concesionario_vendedor], ['Año / tipo', d.unidad.anio_tipo]], 4)
    y = titulo('RECEPCIÓN DE LA UNIDAD', y + 1) + 3
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5)
    doc.text(`Ingreso: ${fechaCorta(d.ingreso)}`, M, y)
    doc.text(`Fecha de la falla: ${fechaCorta(d.datos.fecha_falla) || '____ / ____ / ________'}`, 105, y); y += 5
    doc.setFont('helvetica', 'bold'); doc.text('Falla expresada por el cliente:', M, y); y += 4
    doc.setFont('helvetica', 'normal')
    const falla = doc.splitTextToSize(d.datos.falla_cliente || '', ANCHO).slice(0, 5)
    doc.text(falla.length ? falla : ['', ''], M, y); y += Math.max(falla.length, 2) * 4 + 1
    const pmp = d.datos.pmp_verificado === null || d.datos.pmp_verificado === undefined ? '[  ] Sí  [  ] No' : `${caja(d.datos.pmp_verificado)} Sí  ${caja(!d.datos.pmp_verificado)} No`
    doc.text(`Campañas / PMP verificadas: ${pmp}   Referencia / n.° de campaña: ${d.datos.pmp_referencia || '______________'}`, M, y); y += 3
    const filas = op.map((x, i) => [i + 1, x.requerimiento, x.diagnostico, `${x.srt ? `${x.srt} · ` : ''}${x.descripcion}`, x.ut || '', x.cargo])
    while (filas.length < 12) filas.push(['', '', '', '', '', ''])
    autoTable(doc, { startY: y, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 1.4, minCellHeight: 6 }, headStyles: { fillColor: [235, 235, 235], textColor: 0 },
      head: [['N°', 'Requerimiento / Falla', 'Diagnóstico / Causa', 'Operación', 'UT', 'Cargo']], body: filas,
      columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 45 }, 2: { cellWidth: 40 }, 4: { cellWidth: 10, halign: 'center' }, 5: { cellWidth: 12, halign: 'center' } } })
    y = doc.lastAutoTable.finalY + 4
    const ut = op.reduce((s, x) => s + (Number(x.ut) || 0), 0)
    doc.setFontSize(7); doc.setTextColor(...gris)
    doc.text(`Cargo: C = cliente · G = garantía · I = interno. 1 UT = ${d.minutos_por_ut} min. Total operaciones: ${ut} UT = ${Math.round(ut * d.minutos_por_ut)} min (${(ut * d.minutos_por_ut / 60).toFixed(1).replace('.', ',')} h).`, M, y); y += 5
    doc.setTextColor(0); doc.setFontSize(8)
    doc.text(`COSTO ESTIMADO: ${d.datos.costo_estimado_modo === 'monto' ? dinero(d.datos.costo_estimado_monto) : 'A presupuestar'}      PRESUPUESTO N°: ${d.datos.presupuesto_nro || '________'}`, M, y); y += 4
    doc.setFontSize(7); doc.setTextColor(...gris)
    doc.text('Los trabajos adicionales los autoriza el jefe de taller y el cliente. Quedan registrados con fecha, hora y quién los autorizó.', M, y)
    y = Math.max(y + 6, 252)
    const firma = (x, w, t, pieTxt) => { doc.setDrawColor(120); doc.rect(x, y, w, 28); doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(0); doc.text(doc.splitTextToSize(t, w - 3), x + 1.5, y + 3.5); doc.line(x + 4, y + 22, x + w - 4, y + 22); doc.setFont('helvetica', 'normal'); doc.setTextColor(...gris); doc.text(pieTxt, x + w / 2, y + 25.5, { align: 'center' }) }
    firma(M, 70, 'CLIENTE: autoriza los trabajos y declara conocer y aceptar las condiciones generales de reparación del dorso', 'Firma, aclaración y DNI')
    firma(M + 72, 56, 'ASESOR DE SERVICIO', d.asesor || 'Firma y legajo')
    firma(M + 130, 60, 'JEFE DE TALLER', 'Firma y legajo')
    dibujarFirma(doc, d.firma, M, y + 7, 70, 21)
    // Dorso
    let y2 = cabecera('ORDEN DE TRABAJO', `N° ${d.ot}`, cajaCabecera([['Cliente', (d.cliente.nombre || '').slice(0, 22)], ['Patente', d.unidad.patente]]))
    y2 = titulo('CONDICIONES GENERALES DE REPARACIÓN', y2 + 2) + 4
    doc.setFontSize(7.5)
    for (const [t, c] of CONDICIONES_GENERALES) {
      doc.setFont('helvetica', 'bold'); doc.text(t, M, y2); y2 += 3.6
      doc.setFont('helvetica', 'normal')
      const lineas = doc.splitTextToSize(c, ANCHO)
      doc.text(lineas, M, y2); y2 += lineas.length * 3.4 + 2.4
    }
    y2 = Math.max(y2 + 6, 230)
    doc.setDrawColor(150); doc.rect(M, y2, ANCHO, 32)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.text('VERIFICACIÓN DE LA COPIA', M + 2, y2 + 5)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5)
    doc.text([`Revisión ${d.impresion.revision} de la OT ${d.ot}.`, `Sello: ${d.impresion.hash}`], M + 2, y2 + 10, { maxWidth: ANCHO - 40 })
    dibujarQR(doc, d.impresion.codigo_qr, M + ANCHO - 29, y2 + 2, 28)
    pie(() => pieDePagina(d, 'OT'))
  }

  if (d.tipo === 'cierre') {
    const nombreEstado = String(d.estado || '').toUpperCase()
    let y = cabecera('ORDEN DE CIERRE', `OT ${d.ot}`, cajaCabecera([['Ingreso', fechaCorta(d.ingreso)], ['Entrega', fechaCorta(d.entrega) || '—'], ['Estado', nombreEstado]]))
    y = campos(y, [['Cliente', d.cliente.nombre], ['Tipo de servicio', tipos]], 2)
    y = campos(y, [['Patente', d.unidad.patente], ['Modelo', d.unidad.modelo], ['Prioridad', d.prioridad]], 3)
    y = campos(y, [['Chasis / VIN', d.unidad.chasis], ['Km ingreso', miles(d.km_ingreso)], ['Km salida', miles(d.km_salida)], ['Horas motor', miles(d.horas_motor)], ['Retorno', sn(d.datos.retorno)]], 5)
    y = titulo('OPERACIONES REALIZADAS Y TIEMPOS DE TALLER', y + 1) + 2
    const t = d.tiempos
    const filas = t.filas.map(f => [f.n, f.srt, f.descripcion, f.ut ?? '', f.ref_min ?? '', f.tecnico ? `Leg. ${f.tecnico}` : '', f.inicio ? f.inicio.slice(5).replace('-', '/') : '', f.fin ? f.fin.slice(5).replace('-', '/') : '', f.real_min ?? '', signo(f.dif_min)])
    filas.push(['', '', 'TOTAL', t.total.ut, t.total.ref_min, '', '', '', t.total.dif_min === null ? '' : t.total.real_min, signo(t.total.dif_min)])
    autoTable(doc, { startY: y, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 1.3 }, headStyles: { fillColor: [235, 235, 235], textColor: 0, halign: 'center' },
      head: [['N°', 'SRT', 'Operación', 'UT', 'Ref. min', 'Técnico', 'Inicio', 'Fin', 'Real min', 'Dif. min']], body: filas,
      columnStyles: { 0: { cellWidth: 7 }, 1: { cellWidth: 24 }, 3: { halign: 'center', cellWidth: 9 }, 4: { halign: 'center', cellWidth: 12 }, 5: { cellWidth: 15 }, 6: { cellWidth: 19 }, 7: { cellWidth: 19 }, 8: { halign: 'center', cellWidth: 13 }, 9: { halign: 'center', cellWidth: 13 } },
      didParseCell: (h) => { if (h.row.index === filas.length - 1) h.cell.styles.fontStyle = 'bold' } })
    y = doc.lastAutoTable.finalY + 3
    y += 3
    y = titulo('DIAGNÓSTICO Y TRABAJO REALIZADO', y) + 3
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(0)
    const trabajo = [d.trabajo.causa ? `Causa: ${d.trabajo.causa}` : '', ...d.trabajo.aportes.map(a => `• ${String(a.actividades || '').replace(/CAUSA DEL DESPERFECTO:[\s\S]*?REPARACIÓN REALIZADA:/, '').trim()} (${a.nombre})`)].filter(Boolean).join('\n')
    const lt = doc.splitTextToSize(trabajo || '—', ANCHO - 4).slice(0, 14)
    const altoT = Math.max(lt.length * 3.6 + 4, 14)
    doc.setDrawColor(150); doc.rect(M, y - 1, ANCHO, altoT); doc.text(lt, M + 2, y + 3); y += altoT + 4
    y = titulo('REPUESTOS / PIEZAS UTILIZADAS', y) + 2
    const pz = d.piezas.map((p, i) => [i + 1, p.np_referencia || '', p.descripcion_cargo, p.cantidad, p.es_garantia ? 'G' : 'C', p.es_causante ? 'Sí' : ''])
    autoTable(doc, { startY: y, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 1.2 }, headStyles: { fillColor: [235, 235, 235], textColor: 0 },
      head: [['N°', 'NP', 'Descripción', 'Cant.', 'Origen', 'Causante']], body: pz.length ? pz : [['', '— sin repuestos en esta OT —', '', '', '', '']],
      columnStyles: { 0: { cellWidth: 8 }, 3: { halign: 'center', cellWidth: 14 }, 4: { halign: 'center', cellWidth: 16 }, 5: { halign: 'center', cellWidth: 18 } } })
    y = doc.lastAutoTable.finalY + 5
    if (y > 215) { doc.addPage(); pagina += 1; y = 15 }
    doc.setDrawColor(150); doc.rect(M, y, 92, 30); doc.rect(M + 94, y, ANCHO - 94, 30)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...gris); doc.text('CONTROL DE CALIDAD Y ENTREGA', M + 2, y + 4); doc.text('RECEPCIÓN CONFORME DEL CLIENTE', M + 96, y + 4)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(0)
    doc.text([`Prueba de ruta: ${caja(d.datos.prueba_ruta)} realizada     Km salida: ${miles(d.km_salida) || '—'}`, `Controló: ${d.control.jefe || '—'}${d.control.fecha_cierre ? ` · ${fechaCorta(d.control.fecha_cierre.replace(' ', 'T'))}` : ''}`,
      `Entrega al cliente: ${fechaCorta((d.entrega || '').replace(' ', 'T')) || '—'}`, `Factura N°: ${d.factura_nro || '____________'}`], M + 2, y + 10)
    doc.line(M + 100, y + 22, M + ANCHO - 8, y + 22); doc.setFontSize(6.5); doc.setTextColor(...gris); doc.text('Firma, aclaración y DNI', M + 94 + (ANCHO - 94) / 2, y + 26, { align: 'center' })
    dibujarFirma(doc, d.firma, M + 94, y + 5, ANCHO - 94, 24)
    y += 35
    y = titulo('HISTORIAL DE LA OT', y) + 2
    autoTable(doc, { startY: y, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 7, cellPadding: 1.1 }, headStyles: { fillColor: [235, 235, 235], textColor: 0 },
      head: [['Fecha y hora', 'Evento', 'Responsable', 'Detalle']], body: d.historial.length ? d.historial.map(h => [fechaCorta((h.fecha || '').replace(' ', 'T')), h.evento, h.quien, h.detalle]) : [['', '— sin movimientos registrados —', '', '']],
      columnStyles: { 0: { cellWidth: 28 }, 1: { cellWidth: 32 }, 2: { cellWidth: 36 } } })
    y = doc.lastAutoTable.finalY + 5
    if (y > 270) { doc.addPage(); pagina += 1; y = 15 }
    doc.setDrawColor(150); doc.rect(M, y, ANCHO, 22); doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(...gris); doc.text('SELLO DE INTEGRIDAD', M + 2, y + 4)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(0); doc.text(d.impresion.hash, M + 2, y + 9, { maxWidth: ANCHO - 30 })
    dibujarQR(doc, d.impresion.codigo_qr, M + ANCHO - 21, y + 1, 20)
    pie(() => pieDePagina(d, 'Orden de Cierre · OT'))
  }

  if (d.tipo === 'garantia') {
    const g = d.garantia || {}
    let y = cabecera('ANEXO DE GARANTÍA', `OT ${d.ot}`, [['Cuenta de garantía', g.cuenta || '—'], ['Reclamado', '[  ] ____/____/____'], ['Revisión', `${d.impresion.revision} · ${d.impresion.sellada ? 'SELLADA' : 'VIGENTE'}`]])
    y = campos(y, [['Chasis / VIN', d.unidad.chasis], ['Patente', d.unidad.patente], ['Km / horas motor', `${miles(d.km_ingreso)}${d.horas_motor ? ` / ${miles(d.horas_motor)} h` : ''}`]], 3)
    y = campos(y, [['Fecha de entrega', fechaCorta(d.unidad.fecha_entrega)], ['Fin de garantía', fechaCorta(d.unidad.fin_garantia)], ['Fecha de la falla', fechaCorta(d.datos.fecha_falla)], ['Fecha de reparación', fechaCorta(g.fecha_reparacion)]], 4)
    y = titulo('CÓDIGOS Y AUTORIZACIÓN PREVIA', y) + 1
    y = campos(y, [['Código de avería', g.codigo_averia], ['Cód. inconveniente', g.codigo_inconveniente], ['Autorización previa N°', g.autorizacion_nro], ['Monto / estado', `${g.autorizacion_monto ? dinero(g.autorizacion_monto) : ''} ${g.autorizacion_estado || ''}`.trim()]], 4)
    y = titulo('MANO DE OBRA RECLAMADA', y) + 1
    const tec = (n) => { const f = d.tiempos.filas.filter(x => x.n === n && x.tecnico); return [f.map(x => x.tecnico).join(', '), f.reduce((s, x) => s + (x.real_min || 0), 0) || ''] }
    const mo = op.map((x, i) => [i + 1, x.srt, x.descripcion, x.ut, ...tec(i + 1).map((v, k) => (k === 1 && v ? `${v} min` : v))])
    while (mo.length < 3) mo.push(['', '', '', '', '', ''])
    autoTable(doc, { startY: y, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 1.4 }, headStyles: { fillColor: [235, 235, 235], textColor: 0 },
      head: [['N°', 'SRT', 'Descripción de la operación', 'UT', 'Técnico', 'Tiempo real']], body: mo, columnStyles: { 0: { cellWidth: 8 }, 3: { halign: 'center', cellWidth: 12 }, 4: { cellWidth: 28 }, 5: { cellWidth: 24 } } })
    y = doc.lastAutoTable.finalY + 5
    y = titulo('PIEZAS Y PIEZA CAUSANTE', y) + 1
    const pz = d.piezas.map((p, i) => [i + 1, p.np_referencia || '', p.descripcion_cargo, p.cantidad, caja(p.es_causante), [p.retirada_etiqueta, p.retirada_ubicacion].filter(Boolean).join(' / ')])
    while (pz.length < 3) pz.push(['', '', '', '', '[  ]', ''])
    autoTable(doc, { startY: y, margin: { left: M, right: M }, theme: 'grid', styles: { fontSize: 7.5, cellPadding: 1.4 }, headStyles: { fillColor: [235, 235, 235], textColor: 0 },
      head: [['N°', 'NP', 'Descripción', 'Cant.', 'Causante', 'Retirada: etiqueta / ubicación']], body: pz, columnStyles: { 0: { cellWidth: 8 }, 3: { halign: 'center', cellWidth: 12 }, 4: { halign: 'center', cellWidth: 18 }, 5: { cellWidth: 44 } } })
    y = doc.lastAutoTable.finalY + 5
    doc.setDrawColor(150); doc.rect(M, y, ANCHO, 36)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...gris); doc.text('PIEZA CAUSANTE: RECLAMO DEL CLIENTE, CAUSA Y CORRECCIÓN', M + 2, y + 4)
    doc.setTextColor(0); doc.setFontSize(8)
    const linea = (et, val, yy) => { doc.setFont('helvetica', 'bold'); doc.text(et, M + 2, yy); doc.setFont('helvetica', 'normal'); doc.text(doc.splitTextToSize(val || '', ANCHO - 42).slice(0, 2), M + 38, yy) }
    linea('Reclamo / síntoma:', d.datos.falla_cliente, y + 12); linea('Causa encontrada:', g.causa, y + 21); linea('Corrección realizada:', g.correccion, y + 30)
    y += 41
    doc.rect(M, y, ANCHO, 26); doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(...gris); doc.text('PLAZOS', M + 2, y + 4)
    doc.setTextColor(0); doc.setFont('helvetica', 'normal'); doc.setFontSize(8)
    doc.text(`Fecha límite para reclamar: ${fechaCorta(g.fecha_limite_reclamo) || '____/____/____'}`, M + 2, y + 12); doc.text(`Fecha de pago: ${fechaCorta(g.fecha_pago) || '____/____/____'}`, 110, y + 12)
    doc.text(`Conservar la pieza retirada hasta: ${fechaCorta(g.conservar_hasta) || '____/____/____'}`, M + 2, y + 20); doc.text(`Pedido de envío / scrap: ${fechaCorta(g.envio_scrap) || '____/____/____'}`, 110, y + 20)
    let yq = y + 29
    if (yq > 262) { doc.addPage(); pagina += 1; yq = 15 }
    doc.setDrawColor(150); doc.rect(M, yq, ANCHO, 22); doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); doc.setTextColor(...gris); doc.text('SELLO DE INTEGRIDAD', M + 2, yq + 4)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(0); doc.text(d.impresion.hash, M + 2, yq + 9, { maxWidth: ANCHO - 30 })
    dibujarQR(doc, d.impresion.codigo_qr, M + ANCHO - 21, yq + 1, 20)
    pie(() => pieDePagina(d, 'Anexo de garantía · OT'))
  }
  return { blob: doc.output('blob'), nombre: nombreArchivo(d) }
}
