'use strict';
// ─── REPUESTOS SUGERIDOS PARA EL PRÓXIMO SERVICIO ─────────────────────────────────────────────
// Con lo que ya se usó en los servicios anteriores de unidades del mismo modelo (o, si hay pocos, de toda la flota; y siempre
// lo del último servicio de la propia unidad) arma la lista de repuestos que conviene tener listos antes de llamar al cliente:
// cuántas veces se usó, cantidad habitual, stock y precio de hoy. Sólo mira entregas de piezas del catálogo.
const { all, get } = require('../../config/database');
const proximo = require('./proximo-servicio.service');

const MIN_OTS_MODELO = 3;      // con menos servicios del modelo se usa toda la flota
const MIN_FRECUENCIA = 0.4;    // una pieza se sugiere si estuvo en al menos el 40 % de esos servicios
const MAX = 25;

async function sugerir(patente) {
    const u = await get(`SELECT u.patente, u.unidad, u.cliente_id FROM unidades u WHERE u.patente = ?`, [String(patente || '').toUpperCase()]);
    if (!u) return { patente, error: 'No existe esa unidad.', repuestos: [] };
    const servicios = await proximo.serviciosDetectados();
    const prox = (await proximo.calcular({ patente: u.patente }))[0] || null;
    const esPdi = prox?.tipo === 'pdi';
    const candidatos = servicios.filter((s) => !!s.pre_entrega === esPdi);
    const modelos = new Map((await all(`SELECT patente, unidad FROM unidades`)).map((x) => [x.patente, (x.unidad || '').trim().toUpperCase()]));
    const miModelo = (u.unidad || '').trim().toUpperCase();
    let base = miModelo ? candidatos.filter((s) => modelos.get(s.patente) === miModelo) : [];
    let alcance = 'modelo';
    if (base.length < MIN_OTS_MODELO) { base = candidatos; alcance = 'flota'; }
    const propia = candidatos.filter((s) => s.patente === u.patente).sort((a, b) => b.fecha.localeCompare(a.fecha))[0] || null;
    const ots = new Set(base.map((s) => s.ot));
    if (propia) ots.add(propia.ot);
    if (!ots.size) return { patente: u.patente, unidad: u.unidad, tipo: prox?.tipo || null, alcance, ots_base: 0, repuestos: [] };

    const lista = [...ots];
    const filas = [];
    for (let i = 0; i < lista.length; i += 500) {
        const trozo = lista.slice(i, i + 500);
        filas.push(...await all(
            `SELECT c.ot, c.catalogo_id, SUM(c.cantidad_entregada) AS cantidad FROM ot_cargos c
             WHERE c.ot IN (${trozo.map(() => '?').join(',')}) AND c.tipo_cargo = 'Catalogo' AND c.catalogo_id IS NOT NULL AND c.estado IN ('parcial', 'entregado') AND c.cantidad_entregada > 0 AND c.es_garantia = 0
             GROUP BY c.ot, c.catalogo_id`, trozo));
    }
    const piezas = new Map();
    for (const r of filas) {
        const p = piezas.get(r.catalogo_id) || { catalogo_id: r.catalogo_id, veces: 0, total: 0, ultima_ot: null };
        p.veces += 1; p.total += r.cantidad;
        if (propia && r.ot === propia.ot) p.ultima_ot = r.ot;
        piezas.set(r.catalogo_id, p);
    }
    const detalle = new Map((await all(`SELECT id, np, descripcion, stock_actual, precio_venta_actual, estado FROM catalogo_repuestos WHERE id IN (${[...piezas.keys()].map(() => '?').join(',') || 'NULL'})`, [...piezas.keys()])).map((x) => [x.id, x]));
    const repuestos = [...piezas.values()]
        .filter((p) => detalle.get(p.catalogo_id)?.estado === 'Activo' && (p.veces / ots.size >= MIN_FRECUENCIA || p.ultima_ot))
        .map((p) => {
            const d = detalle.get(p.catalogo_id);
            const cantidad = Math.max(1, Math.round(p.total / p.veces));
            return { catalogo_id: p.catalogo_id, np: d.np, descripcion: d.descripcion, cantidad_sugerida: cantidad, veces: p.veces, de: ots.size,
                porcentaje: Math.round(p.veces / ots.size * 100), en_ultimo_servicio: !!p.ultima_ot, stock_actual: d.stock_actual, hay_stock: d.stock_actual >= cantidad,
                precio_venta: d.precio_venta_actual, importe: Math.round(cantidad * d.precio_venta_actual * 100) / 100 };
        })
        .sort((a, b) => b.porcentaje - a.porcentaje || b.veces - a.veces).slice(0, MAX);
    return { patente: u.patente, unidad: u.unidad, tipo: prox?.tipo || null, alcance, ots_base: ots.size, repuestos,
        total_estimado: Math.round(repuestos.reduce((s, r) => s + r.importe, 0) * 100) / 100, faltantes: repuestos.filter((r) => !r.hay_stock).length };
}

module.exports = { sugerir };
