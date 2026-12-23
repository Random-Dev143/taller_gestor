'use strict';
// ─── REPUESTOS: reportes de gestión y devoluciones a proveedor ───
// Todo se calcula del kardex (movimientos_stock) y de los lotes, que son la fuente de verdad: el consumo es lo que salió a las OT
// (Salida_OT menos sus reversos); el valor del stock es lo que queda en los lotes por su costo. Nada de esto modifica datos,
// salvo las devoluciones, que bajan el stock como ajuste negativo del kardex.
const { run, all, get, withTransaction } = require('../../db/connection');
const rep = require('./repuestos.service');
const { normalizarTexto } = require('./normalizacion');

const err = rep.err;
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const dias = (v, defecto, max = 3650) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : defecto; };

// Consumo por pieza en los últimos N días (salidas a OT menos reversos), con la última salida de siempre.
const SQL_CONSUMO = `
    SELECT m.catalogo_id,
           SUM(CASE m.tipo_movimiento WHEN 'Salida_OT' THEN m.cantidad WHEN 'Reverso_Salida_OT' THEN -m.cantidad ELSE 0 END) AS consumo,
           SUM(CASE m.tipo_movimiento WHEN 'Salida_OT' THEN m.cantidad * m.costo_unitario WHEN 'Reverso_Salida_OT' THEN -m.cantidad * m.costo_unitario ELSE 0 END) AS consumo_valor
    FROM movimientos_stock m
    WHERE m.tipo_movimiento IN ('Salida_OT', 'Reverso_Salida_OT') AND m.fecha_movimiento >= datetime('now', ?)
    GROUP BY m.catalogo_id`;

// ───────────────────────── Reposición ─────────────────────────
// Qué comprar: lo que está en el mínimo o por debajo, o lo que no alcanza a cubrir `cobertura` días al ritmo de consumo de los
// últimos `dias`. Sugerido = lo que falta para llegar al mayor entre el mínimo y la cobertura pedida.
async function reposicion(q = {}) {
    const ventana = dias(q.dias, 90), cobertura = dias(q.cobertura, 30, 365);
    const filas = await all(`
        SELECT p.id, p.np, p.descripcion, p.marca, p.categoria, p.unidad_medida, p.stock_actual, p.stock_minimo, p.costo_actual, p.ubicacion_fisica,
               COALESCE(c.consumo, 0) AS consumo,
               COALESCE(p.proveedor_habitual, (SELECT r.proveedor_nombre FROM repuestos_recepcion_items i JOIN repuestos_recepciones r ON r.id = i.recepcion_id
                                               WHERE i.catalogo_id = p.id AND r.estado = 'confirmada' ORDER BY r.id DESC LIMIT 1), '') AS proveedor
        FROM catalogo_repuestos p LEFT JOIN (${SQL_CONSUMO}) c ON c.catalogo_id = p.id
        WHERE p.estado = 'Activo'`, [`-${ventana} days`]);
    const salida = [];
    for (const f of filas) {
        const consumo = Math.max(0, f.consumo);
        const diario = consumo / ventana;
        const objetivo = Math.max(f.stock_minimo || 0, diario * cobertura);
        const sugerido = Math.ceil(r3(objetivo - f.stock_actual));
        if (sugerido <= 0 || objetivo <= 0) continue;
        salida.push({
            id: f.id, np: f.np, descripcion: f.descripcion, marca: f.marca, categoria: f.categoria, unidad_medida: f.unidad_medida, proveedor: f.proveedor,
            stock_actual: f.stock_actual, stock_minimo: f.stock_minimo, consumo: r3(consumo), consumo_diario: r3(diario),
            dias_cobertura: diario > 0 ? Math.round(f.stock_actual / diario) : null,
            motivo: f.stock_actual <= (f.stock_minimo || 0) && f.stock_minimo > 0 ? 'Stock mínimo' : 'Cobertura',
            sugerido, costo_unitario: f.costo_actual, costo_estimado: r2(sugerido * f.costo_actual)
        });
    }
    salida.sort((a, b) => (a.proveedor || '~').localeCompare(b.proveedor || '~', 'es') || a.np.localeCompare(b.np));
    return { dias: ventana, cobertura, total_estimado: r2(salida.reduce((s, x) => s + x.costo_estimado, 0)), piezas: salida };
}

// ───────────────────────── Valorización ─────────────────────────
// Lo que hay en el depósito hoy: unidades × costo de cada lote (FIFO), y su valor de venta con el precio actual.
async function valorizacion(q = {}) {
    const filas = await all(`
        SELECT p.id, p.np, p.descripcion, p.categoria, p.stock_actual, p.precio_venta_actual,
               COALESCE(SUM(l.cantidad_disponible), 0) AS unidades, COALESCE(SUM(l.cantidad_disponible * l.costo_unitario), 0) AS valor_costo
        FROM catalogo_repuestos p JOIN inventario_lotes l ON l.catalogo_id = p.id AND l.cantidad_disponible > 0
        WHERE ${q.incluir_inactivos === 'true' || q.incluir_inactivos === '1' ? '1=1' : `p.estado = 'Activo'`}
        GROUP BY p.id ORDER BY valor_costo DESC, p.np`);
    const piezas = filas.map((f) => ({
        id: f.id, np: f.np, descripcion: f.descripcion, categoria: f.categoria || 'Sin categoría', unidades: r3(f.unidades),
        costo_promedio: f.unidades > 0 ? r2(f.valor_costo / f.unidades) : 0, valor_costo: r2(f.valor_costo), valor_venta: r2(f.unidades * (f.precio_venta_actual || 0))
    }));
    const porCat = new Map();
    for (const p of piezas) {
        const c = porCat.get(p.categoria) || { categoria: p.categoria, piezas: 0, unidades: 0, valor_costo: 0, valor_venta: 0 };
        c.piezas++; c.unidades = r3(c.unidades + p.unidades); c.valor_costo = r2(c.valor_costo + p.valor_costo); c.valor_venta = r2(c.valor_venta + p.valor_venta);
        porCat.set(p.categoria, c);
    }
    const totales = { piezas: piezas.length, unidades: r3(piezas.reduce((s, p) => s + p.unidades, 0)), valor_costo: r2(piezas.reduce((s, p) => s + p.valor_costo, 0)), valor_venta: r2(piezas.reduce((s, p) => s + p.valor_venta, 0)) };
    return { totales, categorias: [...porCat.values()].sort((a, b) => b.valor_costo - a.valor_costo), piezas };
}

// ───────────────────────── Rotación ─────────────────────────
// Qué se mueve y qué no: unidades que salieron a OT en el período, veces que rotó el stock y clasificación ABC por valor consumido
// (A = el 80 % del consumo, B = hasta el 95 %, C = el resto).
async function rotacion(q = {}) {
    const ventana = dias(q.dias, 365);
    const filas = await all(`
        SELECT p.id, p.np, p.descripcion, p.categoria, p.stock_actual, p.costo_actual, c.consumo, c.consumo_valor
        FROM catalogo_repuestos p JOIN (${SQL_CONSUMO}) c ON c.catalogo_id = p.id
        WHERE c.consumo > 0 ORDER BY c.consumo_valor DESC, p.np`, [`-${ventana} days`]);
    const total = filas.reduce((s, f) => s + f.consumo_valor, 0);
    let acum = 0;
    const piezas = filas.map((f) => {
        acum += f.consumo_valor;
        const antes = total > 0 ? (acum - f.consumo_valor) / total : 0;
        return {
            id: f.id, np: f.np, descripcion: f.descripcion, categoria: f.categoria || 'Sin categoría', consumo: r3(f.consumo), valor_consumido: r2(f.consumo_valor),
            stock_actual: f.stock_actual, rotaciones: f.stock_actual > 0 ? r2(f.consumo / f.stock_actual) : null,
            dias_inventario: f.consumo > 0 ? Math.round(f.stock_actual / (f.consumo / ventana)) : null,
            clase: antes < 0.8 ? 'A' : antes < 0.95 ? 'B' : 'C'
        };
    });
    return { dias: ventana, total_consumido: r2(total), piezas };
}

// ───────────────────────── Sin movimiento ─────────────────────────
// Piezas con stock que no salieron a ninguna OT hace más de `dias` (o nunca): capital parado.
async function sinMovimiento(q = {}) {
    const ventana = dias(q.dias, 180);
    const filas = await all(`
        SELECT p.id, p.np, p.descripcion, p.categoria, p.ubicacion_fisica, p.stock_actual,
               (SELECT MAX(fecha_movimiento) FROM movimientos_stock WHERE catalogo_id = p.id AND tipo_movimiento = 'Salida_OT') AS ultima_salida,
               (SELECT MAX(fecha_movimiento) FROM movimientos_stock WHERE catalogo_id = p.id AND tipo_movimiento IN ('Ingreso_Compra','Ingreso_Manual','Ingreso_Excel')) AS ultimo_ingreso,
               COALESCE(SUM(l.cantidad_disponible * l.costo_unitario), 0) AS valor_costo
        FROM catalogo_repuestos p JOIN inventario_lotes l ON l.catalogo_id = p.id AND l.cantidad_disponible > 0
        WHERE p.estado = 'Activo' GROUP BY p.id`);
    const hoy = Date.now();
    const edad = (f) => (f ? Math.floor((hoy - new Date(f.replace(' ', 'T') + 'Z').getTime()) / 86400000) : null);
    const piezas = filas.map((f) => ({ ...f, dias_sin_salida: edad(f.ultima_salida), dias_desde_ingreso: edad(f.ultimo_ingreso), valor_costo: r2(f.valor_costo) }))
        // Una pieza que acaba de entrar todavía no tuvo chance de salir: se cuenta desde el último movimiento.
        .filter((f) => (f.dias_sin_salida === null || f.dias_sin_salida >= ventana) && (f.dias_desde_ingreso === null || f.dias_desde_ingreso >= ventana))
        .sort((a, b) => b.valor_costo - a.valor_costo);
    return { dias: ventana, valor_inmovilizado: r2(piezas.reduce((s, p) => s + p.valor_costo, 0)), piezas };
}

// ───────────────────────── Devoluciones a proveedor ─────────────────────────

const nombreDe = (u) => u?.nombre_completo || u?.email || '';
const valorLotes = async (catalogoId) => (await get(`SELECT COALESCE(SUM(cantidad_disponible * costo_unitario), 0) AS v FROM inventario_lotes WHERE catalogo_id = ?`, [catalogoId])).v;

async function crearDevolucion(d = {}, usuario) {
    if (!usuario?.id) throw err(401, 'Hace falta un usuario autenticado.');
    await rep.exigirControlStock();
    const nombre = String(d.proveedor_nombre || '').trim();
    if (!nombre || nombre.length > 120) throw err(400, 'Indicá el proveedor (hasta 120 caracteres).');
    const motivo = String(d.motivo || '').trim();
    if (!motivo) throw err(400, 'La devolución necesita el motivo (ej. pieza equivocada, fallada).');
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length) throw err(400, 'Cargá al menos una pieza.');
    const vistos = new Set();
    for (const it of items) {
        if (!Number.isInteger(Number(it.catalogo_id)) || !(Number(it.cantidad) > 0)) throw err(400, 'Cada ítem necesita la pieza y una cantidad mayor a 0.');
        if (vistos.has(Number(it.catalogo_id))) throw err(400, 'Hay una pieza repetida: unificá las cantidades en una sola línea.');
        vistos.add(Number(it.catalogo_id));
    }
    return withTransaction(async () => {
        const prov = await get(`SELECT id FROM repuestos_proveedores WHERE nombre_norm = ?`, [normalizarTexto(nombre)]);
        const r = await run(`INSERT INTO repuestos_devoluciones (proveedor_id, proveedor_nombre, comprobante, motivo, observaciones, creado_por) VALUES (?, ?, ?, ?, ?, ?)`,
            [prov?.id || null, nombre, String(d.comprobante || '').trim().slice(0, 60), motivo, String(d.observaciones || '').trim(), nombreDe(usuario)]);
        const id = r.lastID; let total = 0;
        for (const it of items) {
            const antes = await valorLotes(Number(it.catalogo_id));
            await rep.ajustarNegativoDentro(Number(it.catalogo_id), { cantidad: Number(it.cantidad), motivo: `Devolución a proveedor: ${motivo}`, referencia: `Devolución #${id} · ${nombre}` }, usuario);
            const costo = r2(antes - await valorLotes(Number(it.catalogo_id)));
            total += costo;
            await run(`INSERT INTO repuestos_devolucion_items (devolucion_id, catalogo_id, cantidad, costo_total) VALUES (?, ?, ?, ?)`, [id, Number(it.catalogo_id), Number(it.cantidad), costo]);
        }
        await run(`UPDATE repuestos_devoluciones SET total_costo = ? WHERE id = ?`, [r2(total), id]);
        return obtenerDevolucion(id);
    });
}

async function listarDevoluciones({ q = '', limite = 100 } = {}) {
    const t = `%${normalizarTexto(q).replace(/[\\%_]/g, (c) => '\\' + c)}%`;
    const lim = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 500);
    return all(`SELECT d.*, (SELECT COUNT(*) FROM repuestos_devolucion_items i WHERE i.devolucion_id = d.id) AS items FROM repuestos_devoluciones d
                WHERE LOWER(d.proveedor_nombre) LIKE ? ESCAPE '\\' OR LOWER(d.comprobante) LIKE ? ESCAPE '\\' ORDER BY d.id DESC LIMIT ${lim}`, [t, t]);
}

async function obtenerDevolucion(id) {
    const d = await get(`SELECT * FROM repuestos_devoluciones WHERE id = ?`, [id]);
    if (!d) throw err(404, 'No existe esa devolución.');
    d.items = await all(`SELECT i.*, p.np, p.descripcion FROM repuestos_devolucion_items i JOIN catalogo_repuestos p ON p.id = i.catalogo_id WHERE i.devolucion_id = ? ORDER BY i.id`, [id]);
    return d;
}

module.exports = { reposicion, valorizacion, rotacion, sinMovimiento, crearDevolucion, listarDevoluciones, obtenerDevolucion };
