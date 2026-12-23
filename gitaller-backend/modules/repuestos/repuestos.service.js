'use strict';
// ─── REPUESTOS: catálogo, stock (FIFO) y cargos de piezas a las OT ───
//
// Flujo de una pieza en una OT (decisión del taller: se carga a medida que se usa):
//   1. El asesor de servicio o el jefe de taller la SOLICITA a la OT (estado 'solicitado'). No toca el stock.
//   2. Repuestos la CONFIRMA: ahí recién sale del stock (FIFO por lote), total o parcialmente
//      ('parcial' hasta completar, 'entregado' al completar), o la RECHAZA con motivo.
//   3. Una entrega confirmada se corrige ANULÁNDOLA: el stock vuelve a sus lotes con un movimiento contrario
//      ('Reverso_Salida_OT'); el kardex nunca se edita ni se borra.
// Todo queda a nombre del usuario autenticado (no existe un "usuario por defecto").
//
// El módulo es configurable (Configuración → Módulos, ver services/config-modulos.js):
//   · repuestos_modo = 'apagado' (por defecto): el módulo no responde (409).
//   · 'directo': el asesor/jefe registra la pieza usada y queda confirmada en el acto (sin paso de repuestos).
//   · 'con_confirmacion': el flujo de arriba (pedir → confirmar).
//   · repuestos_control_stock = 0 (por defecto): el catálogo se arma de a poco y NO hay stock: confirmar una pieza
//     solo registra qué se usó y a qué precio (costo y precio del catálogo); no se tocan lotes ni kardex, y no se
//     permiten ingresos ni ajustes. Con 1 se descuenta del stock por FIFO como se describe arriba.
const { run, all, get, withTransaction } = require('../../db/connection');
const configModulos = require('../../services/config-modulos');
const { normalizarCodigo, escaparLike, textoBusquedaPieza, condicionPalabras } = require('./normalizacion');

const err = (status, message) => Object.assign(new Error(message), { status });
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const num = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v));
const quien = (u) => ({ id: u?.id ?? null, nombre: u?.nombre_completo || u?.email || '', legajo: u?.legajo || null });
const exigirUsuario = (u) => { if (!u?.id) throw err(401, 'Hace falta un usuario autenticado.'); };
const tienePermiso = (u, clave) => (u?.permisos || []).includes(clave);

const TIPOS_INGRESO = ['Ingreso_Manual', 'Ingreso_Compra', 'Ingreso_Excel', 'Ajuste_Positivo'];

// ───────────────────────── Catálogo ─────────────────────────

const precioDesde = (costo, margen) => r2(Number(costo || 0) * (1 + Number(margen ?? 40) / 100));

async function buscar({ q = '', limite = 30, con_stock = false, incluir_inactivos = false, todo = false } = {}) {
    // `todo` (exportaciones): trae el catálogo completo con los mismos filtros, hasta 50.000 filas.
    const lim = (todo === true || todo === 'true' || todo === '1') ? 50000 : Math.min(Math.max(parseInt(limite, 10) || 30, 1), 100);
    const codigo = normalizarCodigo(q);
    const { cond, params } = condicionPalabras(q);
    if (!incluir_inactivos) cond.push(`estado = 'Activo'`);
    if (con_stock === true || con_stock === 'true' || con_stock === '1') cond.push('stock_actual > 0');
    // Ranking: NP exacto, NP que empieza igual, y después el resto por NP.
    const orden = codigo
        ? `CASE WHEN np_norm = ? THEN 0 WHEN np_norm LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, np`
        : `np`;
    const ordenParams = codigo ? [codigo, `${escaparLike(codigo)}%`] : [];
    return all(`SELECT id, np, np_alternativo, descripcion, marca, categoria, unidad_medida, ubicacion_fisica,
                       costo_actual, margen_ganancia, precio_venta_actual, stock_actual, stock_minimo, estado
                FROM catalogo_repuestos ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
                ORDER BY ${orden} LIMIT ${lim}`, [...params, ...ordenParams]);
}

async function obtenerPieza(id) {
    const p = await get(`SELECT * FROM catalogo_repuestos WHERE id = ?`, [id]);
    if (!p) throw err(404, 'La pieza no existe.');
    return p;
}

async function crearPieza(d = {}, usuario) {
    exigirUsuario(usuario);
    const np = String(d.np || '').trim();
    const descripcion = String(d.descripcion || '').trim();
    if (!np) throw err(400, 'El número de parte (NP) es obligatorio.');
    if (!descripcion) throw err(400, 'La descripción es obligatoria.');
    const norm = normalizarCodigo(np);
    if (!norm) throw err(400, 'El número de parte no tiene caracteres válidos.');
    if (await get(`SELECT id FROM catalogo_repuestos WHERE np_norm = ? OR UPPER(np) = UPPER(?)`, [norm, np])) throw err(409, `Ya existe una pieza con el NP ${np}.`);
    const costo = Number.isFinite(num(d.costo_actual)) ? num(d.costo_actual) : 0;
    const margen = Number.isFinite(num(d.margen_ganancia)) ? num(d.margen_ganancia) : 40;
    if (costo < 0 || margen < 0) throw err(400, 'El costo y el margen no pueden ser negativos.');
    const precio = Number.isFinite(num(d.precio_venta_actual)) ? num(d.precio_venta_actual) : precioDesde(costo, margen);
    const pieza = { np, np_alternativo: d.np_alternativo?.trim() || null, descripcion, marca: d.marca?.trim() || null, categoria: d.categoria?.trim() || null };
    const res = await run(`INSERT INTO catalogo_repuestos (np, np_alternativo, descripcion, marca, categoria, costo_actual, margen_ganancia, precio_venta_actual, stock_minimo, unidad_medida, ubicacion_fisica, proveedor_habitual, np_norm, busqueda)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [np, pieza.np_alternativo, descripcion, pieza.marca, pieza.categoria, costo, margen, precio, Math.max(0, num(d.stock_minimo) || 0), d.unidad_medida?.trim() || 'Unidad', d.ubicacion_fisica?.trim() || null, d.proveedor_habitual?.trim() || null, norm, textoBusquedaPieza(pieza)]);
    return obtenerPieza(res.lastID);
}

async function actualizarPieza(id, d = {}, usuario) {
    exigirUsuario(usuario);
    const p = await obtenerPieza(id);
    const np = d.np !== undefined ? String(d.np).trim() : p.np;
    if (!np) throw err(400, 'El número de parte (NP) es obligatorio.');
    const norm = normalizarCodigo(np);
    if (norm !== p.np_norm && await get(`SELECT id FROM catalogo_repuestos WHERE np_norm = ? AND id <> ?`, [norm, id])) throw err(409, `Ya existe una pieza con el NP ${np}.`);
    const descripcion = d.descripcion !== undefined ? String(d.descripcion).trim() : p.descripcion;
    if (!descripcion) throw err(400, 'La descripción es obligatoria.');
    const costo = d.costo_actual !== undefined ? num(d.costo_actual) : p.costo_actual;
    const margen = d.margen_ganancia !== undefined ? num(d.margen_ganancia) : p.margen_ganancia;
    if (!(costo >= 0) || !(margen >= 0)) throw err(400, 'El costo y el margen tienen que ser números no negativos.');
    let precio = p.precio_venta_actual;
    if (d.precio_venta_actual !== undefined && Number.isFinite(num(d.precio_venta_actual))) precio = num(d.precio_venta_actual);
    else if (d.costo_actual !== undefined || d.margen_ganancia !== undefined) precio = precioDesde(costo, margen);
    const estado = d.estado !== undefined ? d.estado : p.estado;
    if (!['Activo', 'Inactivo'].includes(estado)) throw err(400, 'Estado inválido.');
    const m = {
        np, np_alternativo: d.np_alternativo !== undefined ? (String(d.np_alternativo).trim() || null) : p.np_alternativo, descripcion,
        marca: d.marca !== undefined ? (String(d.marca).trim() || null) : p.marca,
        categoria: d.categoria !== undefined ? (String(d.categoria).trim() || null) : p.categoria
    };
    await run(`UPDATE catalogo_repuestos SET np = ?, np_alternativo = ?, descripcion = ?, marca = ?, categoria = ?, costo_actual = ?, margen_ganancia = ?, precio_venta_actual = ?,
               stock_minimo = ?, unidad_medida = ?, ubicacion_fisica = ?, proveedor_habitual = ?, estado = ?, np_norm = ?, busqueda = ?, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`,
        [m.np, m.np_alternativo, m.descripcion, m.marca, m.categoria, costo, margen, precio,
         d.stock_minimo !== undefined ? Math.max(0, num(d.stock_minimo) || 0) : p.stock_minimo,
         d.unidad_medida !== undefined ? (String(d.unidad_medida).trim() || 'Unidad') : p.unidad_medida,
         d.ubicacion_fisica !== undefined ? (String(d.ubicacion_fisica).trim() || null) : p.ubicacion_fisica,
         d.proveedor_habitual !== undefined ? (String(d.proveedor_habitual).trim() || null) : p.proveedor_habitual,
         estado, norm, textoBusquedaPieza(m), id]);
    return obtenerPieza(id);
}

// ───────────────────────── Stock ─────────────────────────

// Registra un movimiento en el kardex (cantidad siempre positiva; el tipo dice si entra o sale).
async function registrarMovimiento(m, u) {
    const w = quien(u);
    const res = await run(`INSERT INTO movimientos_stock (catalogo_id, lote_id, tipo_movimiento, cantidad, costo_unitario, precio_venta, saldo_stock, referencia, cargo_id, motivo, legajo_usuario, usuario_id, usuario_nombre)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [m.catalogo_id, m.lote_id ?? null, m.tipo, m.cantidad, m.costo_unitario, m.precio_venta, m.saldo, m.referencia ?? null, m.cargo_id ?? null, m.motivo ?? null, w.legajo, w.id, w.nombre]);
    return res.lastID;
}

// Entrada de mercadería: crea un lote y suma al stock. Si el costo cambió, actualiza costo y precio de venta del catálogo.
async function exigirControlStock() {
    if (!(await configModulos.leer()).repuestos_control_stock) throw err(409, 'El control de stock está desactivado en Configuración: no se pueden cargar ni ajustar existencias.');
}

// Núcleo del ingreso: sin transacción propia, para poder usarlo dentro de otra (recepciones, inventario físico).
// Devuelve { pieza, lote_id, movimiento_id }.
async function ingresarDentro(catalogoId, d = {}, usuario) {
    const cantidad = num(d.cantidad);
    if (!(cantidad > 0)) throw err(400, 'La cantidad tiene que ser mayor a 0.');
    const tipo = d.tipo || 'Ingreso_Manual';
    if (!TIPOS_INGRESO.includes(tipo)) throw err(400, `Tipo de ingreso inválido. Permitidos: ${TIPOS_INGRESO.join(', ')}.`);
    if (tipo === 'Ajuste_Positivo' && !String(d.motivo || '').trim()) throw err(400, 'Un ajuste de stock necesita el motivo.');
    const p = await obtenerPieza(catalogoId);
    if (p.estado !== 'Activo') throw err(409, 'La pieza está inactiva.');
    const costo = Number.isFinite(num(d.costo_unitario)) ? num(d.costo_unitario) : p.costo_actual;
    if (!(costo >= 0)) throw err(400, 'El costo no puede ser negativo.');
    const precio = costo === p.costo_actual ? p.precio_venta_actual : precioDesde(costo, p.margen_ganancia);
    const saldo = r3(p.stock_actual + cantidad);
    const lote = await run(`INSERT INTO inventario_lotes (catalogo_id, movimiento_ingreso_id, cantidad_inicial, cantidad_disponible, costo_unitario) VALUES (?, 0, ?, ?, ?)`, [catalogoId, cantidad, cantidad, costo]);
    const mov = await registrarMovimiento({ catalogo_id: catalogoId, lote_id: lote.lastID, tipo, cantidad, costo_unitario: costo, precio_venta: precio, saldo, referencia: d.referencia?.trim() || null, motivo: d.motivo?.trim() || null }, usuario);
    await run(`UPDATE inventario_lotes SET movimiento_ingreso_id = ? WHERE id = ?`, [mov, lote.lastID]);
    await run(`UPDATE catalogo_repuestos SET stock_actual = ?, costo_actual = ?, precio_venta_actual = ?, fecha_ultimo_ingreso = CURRENT_TIMESTAMP, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`, [saldo, costo, precio, catalogoId]);
    return { pieza: await obtenerPieza(catalogoId), lote_id: lote.lastID, movimiento_id: mov };
}

async function ingresar(catalogoId, d = {}, usuario) {
    exigirUsuario(usuario);
    await exigirControlStock();
    return withTransaction(async () => (await ingresarDentro(catalogoId, d, usuario)).pieza);
}

// Saca `cantidad` de los lotes más viejos primero. Devuelve de qué lotes salió. Debe correr dentro de una transacción.
async function consumirFIFO(catalogoId, cantidad) {
    const lotes = await all(`SELECT id, cantidad_disponible, costo_unitario FROM inventario_lotes WHERE catalogo_id = ? AND cantidad_disponible > 0 ORDER BY fecha_ingreso ASC, id ASC`, [catalogoId]);
    const disponible = r3(lotes.reduce((s, l) => s + l.cantidad_disponible, 0));
    if (cantidad > disponible + 1e-9) throw err(409, `Stock insuficiente: hay ${disponible} y se piden ${cantidad}.`);
    let falta = cantidad; const usados = [];
    for (const l of lotes) {
        if (falta <= 1e-9) break;
        const toma = r3(Math.min(l.cantidad_disponible, falta));
        await run(`UPDATE inventario_lotes SET cantidad_disponible = ? WHERE id = ?`, [r3(l.cantidad_disponible - toma), l.id]);
        usados.push({ lote_id: l.id, cantidad: toma, costo_unitario: l.costo_unitario });
        falta = r3(falta - toma);
    }
    return usados;
}

// Baja de stock que no va a una OT (rotura, vencimiento, diferencia de inventario). Siempre con motivo.
async function ajustarNegativoDentro(catalogoId, d = {}, usuario) {
    const cantidad = num(d.cantidad);
    if (!(cantidad > 0)) throw err(400, 'La cantidad tiene que ser mayor a 0.');
    if (!String(d.motivo || '').trim()) throw err(400, 'Un ajuste de stock necesita el motivo.');
    const p = await obtenerPieza(catalogoId);
    const usados = await consumirFIFO(catalogoId, cantidad);
    let saldo = p.stock_actual;
    for (const u of usados) {
        saldo = r3(saldo - u.cantidad);
        await registrarMovimiento({ catalogo_id: catalogoId, lote_id: u.lote_id, tipo: 'Ajuste_Negativo', cantidad: u.cantidad, costo_unitario: u.costo_unitario, precio_venta: p.precio_venta_actual, saldo, referencia: d.referencia?.trim() || null, motivo: d.motivo.trim() }, usuario);
    }
    await run(`UPDATE catalogo_repuestos SET stock_actual = ?, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`, [saldo, catalogoId]);
    return obtenerPieza(catalogoId);
}

async function ajustarNegativo(catalogoId, d = {}, usuario) {
    exigirUsuario(usuario);
    await exigirControlStock();
    return withTransaction(() => ajustarNegativoDentro(catalogoId, d, usuario));
}

async function kardex(catalogoId, { limite = 100 } = {}) {
    await obtenerPieza(catalogoId);
    const lim = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 500);
    return all(`SELECT * FROM movimientos_stock WHERE catalogo_id = ? ORDER BY id DESC LIMIT ${lim}`, [catalogoId]);
}

async function stockBajo() {
    return all(`SELECT id, np, np_alternativo, descripcion, marca, categoria, unidad_medida, ubicacion_fisica, costo_actual, margen_ganancia, precio_venta_actual, stock_actual, stock_minimo, estado
                FROM catalogo_repuestos WHERE estado = 'Activo' AND stock_minimo > 0 AND stock_actual <= stock_minimo ORDER BY (stock_actual - stock_minimo) ASC, np`);
}

// ───────────────────────── Cargos a las OT ─────────────────────────

const SELECT_CARGO = `SELECT c.*, cr.stock_actual, cr.ubicacion_fisica, cr.unidad_medida, cr.np AS np_catalogo, a.descripcion AS actividad_descripcion
    FROM ot_cargos c LEFT JOIN catalogo_repuestos cr ON cr.id = c.catalogo_id LEFT JOIN actividades a ON a.id = c.actividad_id`;

async function obtenerCargo(id) {
    const c = await get(`${SELECT_CARGO} WHERE c.id = ?`, [id]);
    if (!c) throw err(404, 'El pedido de repuesto no existe.');
    return c;
}

// El monto de repuestos de la OT sigue siendo editable a mano; lo que aportan los cargos entregados se lleva aparte
// (monto_cargos_aplicado) y se ajusta por diferencia, así lo tipeado a mano no se pisa.
async function recalcularMontosOT(ot) {
    const o = await get(`SELECT ot, monto_repuestos, monto_repuestos_garantia, monto_cargos_aplicado, monto_cargos_garantia_aplicado FROM ordenes WHERE ot = ?`, [ot]);
    if (!o) return null;
    const s = await get(`SELECT COALESCE(SUM(CASE WHEN es_garantia = 0 THEN venta_total END), 0) AS normal, COALESCE(SUM(CASE WHEN es_garantia = 1 THEN venta_total END), 0) AS garantia
                         FROM ot_cargos WHERE ot = ? AND estado IN ('parcial', 'entregado')`, [ot]);
    // Las compras cargadas desde Facturación (ot_compras) también suman al monto de repuestos: las de garantía al monto de garantía.
    const k = await get(`SELECT COALESCE(SUM(CASE WHEN c.es_garantia = 0 THEN i.venta_total END), 0) AS normal, COALESCE(SUM(CASE WHEN c.es_garantia = 1 THEN i.venta_total END), 0) AS garantia
                         FROM ot_compra_items i JOIN ot_compras c ON c.id = i.compra_id WHERE c.ot = ? AND c.anulada_en IS NULL`, [ot]);
    const nuevoNormal = r2(s.normal + k.normal), nuevoGarantia = r2(s.garantia + k.garantia);
    const monto = r2(Math.max(0, (o.monto_repuestos || 0) - (o.monto_cargos_aplicado || 0) + nuevoNormal));
    const montoG = r2(Math.max(0, (o.monto_repuestos_garantia || 0) - (o.monto_cargos_garantia_aplicado || 0) + nuevoGarantia));
    await run(`UPDATE ordenes SET monto_repuestos = ?, monto_repuestos_garantia = ?, monto_cargos_aplicado = ?, monto_cargos_garantia_aplicado = ? WHERE ot = ?`, [monto, montoG, nuevoNormal, nuevoGarantia, ot]);
    return { monto_repuestos: monto, monto_repuestos_garantia: montoG };
}

// Asesor / jefe de taller: pide una pieza (o un gasto de terceros) para una OT. No toca el stock.
async function solicitar(ot, d = {}, usuario) {
    exigirUsuario(usuario);
    const cfg = await configModulos.leer();
    if (cfg.repuestos_modo !== 'directo') return insertarPedido(ot, d, usuario);
    // Modo directo: lo que registra el asesor/jefe queda confirmado en el mismo paso (todo o nada).
    return withTransaction(async () => {
        const nuevo = await insertarPedido(ot, d, usuario);
        // Un pedido en texto libre todavía no tiene pieza: repuestos le pone el código y recién ahí se entrega.
        if (!nuevo.catalogo_id && nuevo.tipo_cargo === 'Catalogo') return nuevo;
        return confirmarDentro(nuevo.id, {}, usuario, cfg.repuestos_control_stock);
    });
}

async function insertarPedido(ot, d, usuario) {
    const orden = await get(`SELECT ot, estado_actual, es_garantia, COALESCE(anulada,0) AS anulada FROM ordenes WHERE ot = ?`, [ot]);
    if (!orden) throw err(404, 'La OT no existe.');
    if (orden.anulada) throw err(409, 'La OT está anulada: no se le pueden cargar repuestos ni servicios.');
    if (orden.estado_actual === 'Finalizada') throw err(409, 'La OT está finalizada: no se le pueden cargar repuestos.');
    const tipo = d.tipo_cargo || 'Catalogo';
    if (!['Catalogo', 'Compra_Directa', 'Servicio_Tercero'].includes(tipo)) throw err(400, 'Tipo de cargo inválido.');
    const cantidad = num(d.cantidad);
    if (!(cantidad > 0)) throw err(400, 'La cantidad tiene que ser mayor a 0.');
    const esGarantia = d.es_garantia === undefined ? (orden.es_garantia ? 1 : 0) : (d.es_garantia ? 1 : 0);
    let actividadId = null;
    if (d.actividad_id !== undefined && d.actividad_id !== null && d.actividad_id !== '') {
        const act = await get(`SELECT id FROM actividades WHERE id = ? AND ot = ?`, [Number(d.actividad_id), ot]);
        if (!act) throw err(400, 'La actividad indicada no pertenece a esta OT.');
        actividadId = act.id;
    }
    const w = quien(usuario);
    let fila;
    if (tipo === 'Catalogo' && d.sin_codigo) {
        // "En criollo": el asesor o el jefe escribe lo que necesita y repuestos completa el código (completarCodigo).
        const desc = String(d.descripcion_cargo || '').trim();
        if (!desc) throw err(400, 'Escribí qué repuesto necesitás.');
        fila = { catalogo_id: null, np: null, desc, precio: 0, costo: 0 };
    } else if (tipo === 'Catalogo') {
        const p = await get(`SELECT * FROM catalogo_repuestos WHERE id = ?`, [Number(d.catalogo_id)]);
        if (!p) throw err(400, 'Elegí una pieza del catálogo.');
        if (p.estado !== 'Activo') throw err(409, 'La pieza está inactiva.');
        fila = { catalogo_id: p.id, np: p.np, desc: p.descripcion, precio: p.precio_venta_actual, costo: 0 };
    } else {
        const desc = String(d.descripcion_cargo || '').trim();
        if (!desc) throw err(400, 'Falta la descripción del gasto.');
        const costo = num(d.costo_interno_total), venta = num(d.venta_total);
        if (!(costo >= 0) || !(venta >= 0)) throw err(400, 'El costo y el precio de venta son obligatorios y no pueden ser negativos.');
        fila = { catalogo_id: null, np: d.np_referencia?.trim() || null, desc, precio: r2(venta / cantidad), costo, venta };
    }
    const res = await run(`INSERT INTO ot_cargos (ot, tipo_cargo, catalogo_id, np_referencia, descripcion_cargo, cantidad, estado, costo_interno_total, venta_total, precio_venta_unitario, es_garantia,
            nro_factura_tercero, monto_total_factura, actividad_id, nota, legajo_cargo, solicitado_por_id, solicitado_por)
        VALUES (?, ?, ?, ?, ?, ?, 'solicitado', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [ot, tipo, fila.catalogo_id, fila.np, fila.desc, cantidad, fila.costo, fila.precio, esGarantia,
         d.nro_factura_tercero?.trim() || null, Number.isFinite(num(d.monto_total_factura)) ? num(d.monto_total_factura) : null, actividadId, d.nota?.trim() || null, w.legajo, w.id, w.nombre]);
    return obtenerCargo(res.lastID);
}

// Repuestos: entrega lo pedido (todo o una parte). Para piezas de catálogo descuenta del stock por FIFO.
async function confirmar(cargoId, d = {}, usuario) {
    exigirUsuario(usuario);
    const { repuestos_control_stock } = await configModulos.leer();
    return withTransaction(() => confirmarDentro(cargoId, d, usuario, repuestos_control_stock));
}

async function confirmarDentro(cargoId, d, usuario, controlStock) {
    {
        const c = await obtenerCargo(cargoId);
        if (!['solicitado', 'parcial'].includes(c.estado)) throw err(409, `El pedido está ${c.estado}: ya no se puede confirmar.`);
        if (c.tipo_cargo === 'Catalogo' && !c.catalogo_id) throw err(409, 'Al pedido le falta el código de la pieza: completalo antes de entregar.');
        const pendiente = r3(c.cantidad - c.cantidad_entregada);
        const entregar = d.cantidad === undefined || d.cantidad === null || d.cantidad === '' ? pendiente : num(d.cantidad);
        if (!(entregar > 0)) throw err(400, 'La cantidad a entregar tiene que ser mayor a 0.');
        if (entregar > pendiente + 1e-9) throw err(400, `Solo quedan ${pendiente} por entregar.`);
        const w = quien(usuario);
        let costoEntrega = 0, ventaEntrega = 0;
        if (c.tipo_cargo === 'Catalogo' && !controlStock) {
            // Sin control de stock: solo se registra lo usado, al costo y precio vigentes del catálogo.
            if (Math.abs(entregar - pendiente) > 1e-9) throw err(400, 'Sin control de stock las piezas se registran completas.');
            const p = await obtenerPieza(c.catalogo_id);
            costoEntrega = entregar * p.costo_actual; ventaEntrega = entregar * p.precio_venta_actual;
            await run(`UPDATE ot_cargos SET precio_venta_unitario = ? WHERE id = ?`, [p.precio_venta_actual, cargoId]);
        } else if (c.tipo_cargo === 'Catalogo') {
            const p = await obtenerPieza(c.catalogo_id);
            const usados = await consumirFIFO(c.catalogo_id, entregar);
            const precio = p.precio_venta_actual;
            let saldo = p.stock_actual;
            for (const u of usados) {
                saldo = r3(saldo - u.cantidad);
                await run(`INSERT INTO ot_cargos_lotes (cargo_id, lote_id, cantidad, costo_unitario, precio_venta_unitario) VALUES (?, ?, ?, ?, ?)`, [cargoId, u.lote_id, u.cantidad, u.costo_unitario, precio]);
                await registrarMovimiento({ catalogo_id: c.catalogo_id, lote_id: u.lote_id, tipo: 'Salida_OT', cantidad: u.cantidad, costo_unitario: u.costo_unitario, precio_venta: precio, saldo, referencia: `OT ${c.ot}`, cargo_id: cargoId }, usuario);
                costoEntrega += u.cantidad * u.costo_unitario; ventaEntrega += u.cantidad * precio;
            }
            await run(`UPDATE catalogo_repuestos SET stock_actual = ?, fecha_ultima_salida = CURRENT_TIMESTAMP, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`, [saldo, c.catalogo_id]);
            await run(`UPDATE ot_cargos SET precio_venta_unitario = ? WHERE id = ?`, [precio, cargoId]);
        } else {
            // Compra directa / servicio de terceros: no hay stock y se confirma completo (el costo y el precio ya vienen cargados).
            if (Math.abs(entregar - pendiente) > 1e-9) throw err(400, 'Las compras directas y los servicios de terceros se confirman completos.');
            ventaEntrega = c.precio_venta_unitario * entregar;
        }
        const nuevaEntregada = r3(c.cantidad_entregada + entregar);
        const estado = nuevaEntregada >= c.cantidad - 1e-9 ? 'entregado' : 'parcial';
        const costoTotal = c.tipo_cargo === 'Catalogo' ? r2(c.costo_interno_total + costoEntrega) : r2(c.costo_interno_total);
        const ventaTotal = r2(c.venta_total + ventaEntrega);
        await run(`UPDATE ot_cargos SET cantidad_entregada = ?, estado = ?, costo_interno_total = ?, venta_total = ?, confirmado_por_id = ?, confirmado_por = ?, confirmado_en = CURRENT_TIMESTAMP WHERE id = ?`,
            [nuevaEntregada, estado, costoTotal, ventaTotal, w.id, w.nombre, cargoId]);
        await recalcularMontosOT(c.ot);
        return obtenerCargo(cargoId);
    }
}

// Repuestos: le pone la pieza del catálogo a un pedido que llegó en texto libre ("en criollo"). Lo escrito queda en la nota.
async function completarCodigo(cargoId, d = {}, usuario) {
    exigirUsuario(usuario);
    return withTransaction(async () => {
        const c = await obtenerCargo(cargoId);
        if (c.tipo_cargo !== 'Catalogo' || c.catalogo_id) throw err(409, 'Este pedido ya tiene su código.');
        if (c.estado !== 'solicitado') throw err(409, `El pedido está ${c.estado}: ya no se puede completar.`);
        const p = await get(`SELECT * FROM catalogo_repuestos WHERE id = ?`, [Number(d.catalogo_id)]);
        if (!p) throw err(400, 'Elegí la pieza del catálogo.');
        if (p.estado !== 'Activo') throw err(409, 'La pieza está inactiva.');
        let cantidad = c.cantidad;
        if (d.cantidad !== undefined && d.cantidad !== null && d.cantidad !== '') {
            cantidad = num(d.cantidad);
            if (!(cantidad > 0)) throw err(400, 'La cantidad tiene que ser mayor a 0.');
        }
        const nota = [`Pedido original: «${c.descripcion_cargo}»`, c.nota].filter(Boolean).join(' · ');
        await run(`UPDATE ot_cargos SET catalogo_id = ?, np_referencia = ?, descripcion_cargo = ?, precio_venta_unitario = ?, cantidad = ?, nota = ? WHERE id = ?`,
            [p.id, p.np, p.descripcion, p.precio_venta_actual, cantidad, nota, cargoId]);
        return obtenerCargo(cargoId);
    });
}

// Repuestos: no lo entrega. Un pedido sin entregar pasa a 'rechazado'; si ya se entregó una parte, se cierra el faltante.
async function rechazar(cargoId, d = {}, usuario) {
    exigirUsuario(usuario);
    const motivo = String(d.motivo || '').trim();
    if (!motivo) throw err(400, 'Indicá el motivo (por ejemplo: sin stock, discontinuado).');
    return withTransaction(async () => {
        const c = await obtenerCargo(cargoId);
        if (!['solicitado', 'parcial'].includes(c.estado)) throw err(409, `El pedido está ${c.estado}.`);
        const w = quien(usuario);
        if (c.estado === 'solicitado') {
            await run(`UPDATE ot_cargos SET estado = 'rechazado', motivo_cierre = ?, cerrado_por = ?, cerrado_en = CURRENT_TIMESTAMP WHERE id = ?`, [motivo, w.nombre, cargoId]);
        } else {
            const faltante = r3(c.cantidad - c.cantidad_entregada);
            await run(`UPDATE ot_cargos SET cantidad = cantidad_entregada, estado = 'entregado', motivo_cierre = ?, cerrado_por = ?, cerrado_en = CURRENT_TIMESTAMP WHERE id = ?`,
                [`Faltante sin entregar (${faltante} de ${c.cantidad}): ${motivo}`, w.nombre, cargoId]);
        }
        await recalcularMontosOT(c.ot);
        return obtenerCargo(cargoId);
    });
}

// Anula un cargo. Sin entregas, solo cierra el pedido. Con entregas, devuelve las piezas a sus lotes con un
// movimiento contrario en el kardex (solo quien confirma repuestos).
async function anular(cargoId, d = {}, usuario) {
    exigirUsuario(usuario);
    const motivo = String(d.motivo || '').trim();
    if (!motivo) throw err(400, 'Indicá el motivo de la anulación.');
    return withTransaction(async () => {
        const c = await obtenerCargo(cargoId);
        if (['anulado', 'rechazado'].includes(c.estado)) throw err(409, `El pedido ya está ${c.estado}.`);
        const conEntregas = c.cantidad_entregada > 0;
        if (conEntregas && !tienePermiso(usuario, 'repuesto_confirmar')) throw err(403, 'Solo repuestos puede anular una pieza que ya se entregó.');
        if (!conEntregas && c.solicitado_por_id !== usuario.id && !tienePermiso(usuario, 'repuesto_confirmar')) throw err(403, 'Solo quien lo pidió o repuestos puede anular este pedido.');
        const w = quien(usuario);
        const lotes = conEntregas && c.tipo_cargo === 'Catalogo' ? await all(`SELECT * FROM ot_cargos_lotes WHERE cargo_id = ? ORDER BY id`, [cargoId]) : [];
        if (lotes.length) {
            let saldo = (await obtenerPieza(c.catalogo_id)).stock_actual;
            for (const l of lotes) {
                await run(`UPDATE inventario_lotes SET cantidad_disponible = cantidad_disponible + ? WHERE id = ?`, [l.cantidad, l.lote_id]);
                saldo = r3(saldo + l.cantidad);
                await registrarMovimiento({ catalogo_id: c.catalogo_id, lote_id: l.lote_id, tipo: 'Reverso_Salida_OT', cantidad: l.cantidad, costo_unitario: l.costo_unitario, precio_venta: l.precio_venta_unitario, saldo, referencia: `OT ${c.ot}`, cargo_id: cargoId, motivo }, usuario);
            }
            await run(`UPDATE catalogo_repuestos SET stock_actual = ?, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`, [saldo, c.catalogo_id]);
        }
        await run(`UPDATE ot_cargos SET estado = 'anulado', motivo_cierre = ?, cerrado_por = ?, cerrado_en = CURRENT_TIMESTAMP WHERE id = ?`, [motivo, w.nombre, cargoId]);
        await recalcularMontosOT(c.ot);
        return obtenerCargo(cargoId);
    });
}

async function listarPorOt(ot) {
    const cargos = await all(`${SELECT_CARGO} WHERE c.ot = ? ORDER BY c.id`, [ot]);
    const vigentes = cargos.filter(c => ['parcial', 'entregado'].includes(c.estado));
    return {
        cargos,
        totales: {
            pendientes: cargos.filter(c => ['solicitado', 'parcial'].includes(c.estado)).length,
            venta: r2(vigentes.filter(c => !c.es_garantia).reduce((s, c) => s + c.venta_total, 0)),
            venta_garantia: r2(vigentes.filter(c => c.es_garantia).reduce((s, c) => s + c.venta_total, 0)),
            costo: r2(vigentes.reduce((s, c) => s + c.costo_interno_total, 0))
        }
    };
}

// Cola de repuestos: lo que está esperando que se entregue.
async function pendientes() {
    return all(`SELECT c.*, cr.stock_actual, cr.ubicacion_fisica, cr.unidad_medida, cr.np AS np_catalogo, a.descripcion AS actividad_descripcion,
                       o.patente, u.unidad, o.estado_actual AS ot_estado
                FROM ot_cargos c
                JOIN ordenes o ON o.ot = c.ot
                JOIN unidades u ON u.patente = o.patente
                LEFT JOIN catalogo_repuestos cr ON cr.id = c.catalogo_id
                LEFT JOIN actividades a ON a.id = c.actividad_id
                WHERE c.estado IN ('solicitado', 'parcial') AND COALESCE(o.anulada,0) = 0
                ORDER BY c.fecha_cargo ASC, c.id ASC`);
}

async function resumenPendientes() {
    const r = await get(`SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN estado = 'solicitado' THEN 1 ELSE 0 END), 0) AS sin_atender, COALESCE(SUM(CASE WHEN estado = 'parcial' THEN 1 ELSE 0 END), 0) AS parciales FROM ot_cargos WHERE estado IN ('solicitado', 'parcial')`);
    return r;
}

module.exports = {
    buscar, obtenerPieza, crearPieza, actualizarPieza, ingresar, ingresarDentro, ajustarNegativo, ajustarNegativoDentro, exigirControlStock, registrarMovimiento, kardex, stockBajo, err,
    solicitar, confirmar, completarCodigo, rechazar, anular, listarPorOt, pendientes, resumenPendientes, recalcularMontosOT
};
