'use strict';
// ─── VENTA DE MOSTRADOR ─────────────────────────────────────────────
// Venta de repuestos sin OT. Descuenta stock por FIFO (queda el costo real), emite el comprobante (X interno por defecto, o una
// factura registrada con su número) y, si es de contado, registra el cobro en el mismo paso. A un cliente bloqueado por deuda
// no se le vende (igual que en OT y presupuestos). Anular devuelve el stock y anula comprobante y cobranza.
const { run, all, get, withTransaction } = require('../../config/database');
const configModulos = require('../../services/config-modulos');
const fin = require('./finanzas.service');
const rep = require('../repuestos/repuestos.service');
const conta = require('../contabilidad/contabilidad.service');

const { fail, r2 } = fin;
const txt = (v) => (v === undefined || v === null) ? '' : String(v).trim();
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const nombreDe = (u) => (u && (u.nombre_completo || u.nombre || u.email)) || '';

async function resolverCliente(d) {
    if (d.cliente_id) {
        const c = await get(`SELECT * FROM clientes WHERE id = ?`, [Number(d.cliente_id)]);
        if (!c) throw fail(404, 'El cliente no existe.');
        return c;
    }
    const nombre = txt(d.cliente_nombre).toUpperCase() || 'CONSUMIDOR FINAL';
    let c = await get(`SELECT * FROM clientes WHERE nombre = ?`, [nombre]);
    if (!c) { const r = await run(`INSERT INTO clientes (nombre, cuit) VALUES (?, ?)`, [nombre, txt(d.cuit)]); c = await get(`SELECT * FROM clientes WHERE id = ?`, [r.lastID]); }
    return c;
}

async function prepararItems(items, tipo, cfg) {
    if (!Array.isArray(items) || !items.length) throw fail(400, 'Cargá al menos un renglón.');
    if (items.length > 100) throw fail(400, 'Demasiados renglones (máximo 100).');
    const out = [];
    const pedido = new Map();
    for (const [i, it] of items.entries()) {
        const cantidad = Number(String(it.cantidad ?? '').replace(',', '.'));
        if (!(cantidad > 0)) throw fail(400, `La cantidad del renglón ${i + 1} tiene que ser mayor a 0.`);
        let precio = it.precio_unitario === undefined || it.precio_unitario === null || it.precio_unitario === '' ? null : Number(String(it.precio_unitario).replace(',', '.'));
        let descripcion = txt(it.descripcion), catalogo = null;
        if (it.catalogo_id) {
            catalogo = await get(`SELECT * FROM catalogo_repuestos WHERE id = ?`, [Number(it.catalogo_id)]);
            if (!catalogo) throw fail(400, `La pieza del renglón ${i + 1} no existe.`);
            if (catalogo.estado !== 'Activo') throw fail(409, `${catalogo.np} está inactiva.`);
            descripcion = descripcion || `${catalogo.np} ${catalogo.descripcion}`;
            if (precio === null) precio = catalogo.precio_venta_actual;
            pedido.set(catalogo.id, r3((pedido.get(catalogo.id) || 0) + cantidad));
        }
        if (!descripcion) throw fail(400, `Falta la descripción del renglón ${i + 1}.`);
        if (precio === null || !Number.isFinite(precio) || precio < 0) throw fail(400, `El precio del renglón ${i + 1} no es válido.`);
        out.push({ catalogo, catalogo_id: catalogo?.id || null, descripcion, cantidad, precio_unitario: r2(precio),
            alicuota: tipo === 'X' ? 0 : (it.alicuota === undefined || it.alicuota === null || it.alicuota === '' ? cfg.iva_defecto : Number(it.alicuota)) });
    }
    return { items: out, pedido };
}

// Saca el stock de cada pieza por FIFO; devuelve por renglón el costo y los lotes usados.
async function sacarStock(items, usuario, referencia, controlStock) {
    const salida = [];
    for (const it of items) {
        if (!it.catalogo) { salida.push({ costo: 0, lotes: [] }); continue; }
        const p = await rep.obtenerPieza(it.catalogo.id);
        if (!controlStock) { salida.push({ costo: r2(it.cantidad * p.costo_actual), lotes: [] }); continue; }
        const lotes = await consumirFIFO(it.catalogo.id, it.cantidad);
        let saldo = p.stock_actual, costo = 0;
        for (const u of lotes) {
            saldo = r3(saldo - u.cantidad);
            await rep.registrarMovimiento({ catalogo_id: it.catalogo.id, lote_id: u.lote_id, tipo: 'Salida_OT', cantidad: u.cantidad, costo_unitario: u.costo_unitario,
                precio_venta: it.precio_unitario, saldo, referencia, motivo: 'Venta de mostrador' }, usuario);
            costo += u.cantidad * u.costo_unitario;
        }
        await run(`UPDATE catalogo_repuestos SET stock_actual = ?, fecha_ultima_salida = CURRENT_TIMESTAMP, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`, [saldo, it.catalogo.id]);
        salida.push({ costo: r2(costo), lotes });
    }
    return salida;
}

async function consumirFIFO(catalogoId, cantidad) {
    const lotes = await all(`SELECT id, cantidad_disponible, costo_unitario FROM inventario_lotes WHERE catalogo_id = ? AND cantidad_disponible > 0 ORDER BY fecha_ingreso ASC, id ASC`, [catalogoId]);
    const disponible = r3(lotes.reduce((s, l) => s + l.cantidad_disponible, 0));
    if (cantidad > disponible + 1e-9) throw fail(409, `Stock insuficiente: hay ${disponible} y se piden ${cantidad}.`);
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

async function devolverStock(lotes, catalogoId, usuario, referencia, motivo, precio) {
    if (!lotes.length) return;
    let saldo = (await rep.obtenerPieza(catalogoId)).stock_actual;
    for (const l of lotes) {
        await run(`UPDATE inventario_lotes SET cantidad_disponible = cantidad_disponible + ? WHERE id = ?`, [l.cantidad, l.lote_id]);
        saldo = r3(saldo + l.cantidad);
        await rep.registrarMovimiento({ catalogo_id: catalogoId, lote_id: l.lote_id, tipo: 'Reverso_Salida_OT', cantidad: l.cantidad, costo_unitario: l.costo_unitario,
            precio_venta: precio ?? 0, saldo, referencia, motivo }, usuario);
    }
    await run(`UPDATE catalogo_repuestos SET stock_actual = ?, fecha_ultima_actualizacion = CURRENT_TIMESTAMP WHERE id = ?`, [saldo, catalogoId]);
}

async function vender(d = {}, usuario) {
    if (!usuario?.id) throw fail(401, 'Hace falta un usuario autenticado.');
    const cfg = await fin.leerConfig();
    const modulos = await configModulos.leer();
    const tipo = txt(d.tipo) || 'X';
    if (!fin.TIPOS[tipo] || ['NCA', 'NCB', 'NDA', 'NDB'].includes(tipo)) throw fail(400, 'En el mostrador se emite un comprobante X o una factura.');
    if (tipo !== 'X' && !txt(d.numero_texto)) throw fail(400, 'Para una factura indicá su número.');
    const formaPago = txt(d.forma_pago) || 'contado';
    if (!['contado', 'cta_cte'].includes(formaPago)) throw fail(400, 'Forma de pago inválida (contado o cuenta corriente).');
    const cliente = await resolverCliente(d);
    await fin.exigirClienteHabilitado({ cliente_id: cliente.id }, usuario);
    if (formaPago === 'cta_cte' && !cliente.cuenta_corriente) throw fail(409, 'Este cliente no tiene cuenta corriente habilitada.');
    const fecha = txt(d.fecha) || await fin.hoyAr();
    await conta.exigirPeriodoAbierto(fecha);
    const { items } = await prepararItems(d.items, tipo, cfg);
    if (items.some((i) => i.catalogo) && modulos.repuestos_modo === 'apagado') throw fail(409, 'El módulo de repuestos está desactivado en Configuración: no se puede vender del catálogo.');
    const controlStock = !!modulos.repuestos_control_stock;
    if (controlStock) {
        const pedido = new Map();
        for (const i of items) if (i.catalogo) pedido.set(i.catalogo.id, r3((pedido.get(i.catalogo.id) || 0) + i.cantidad));
        for (const [id, cant] of pedido) {
            const p = await rep.obtenerPieza(id);
            if (cant > p.stock_actual + 1e-9) throw fail(409, `Stock insuficiente de ${p.np}: hay ${p.stock_actual} y se piden ${cant}.`);
        }
    }
    const referencia = `Mostrador ${fecha}`;
    // 1) stock (transacción propia)  2) comprobante  3) registro de la venta  4) cobro. Si algo falla, se deshace lo anterior.
    const sacado = await withTransaction(() => sacarStock(items, usuario, referencia, controlStock));
    let comp = null;
    try {
        const b = await fin.crearComprobante({ cliente_id: cliente.id, tipo, fecha, origen: 'mostrador', origen_ref: '', observaciones: txt(d.observaciones),
            items: items.map((i) => ({ descripcion: i.descripcion, cantidad: i.cantidad, precio_unitario: i.precio_unitario, alicuota: i.alicuota })) }, usuario);
        comp = tipo === 'X' ? await fin.emitirX(b.id, usuario) : await fin.emitirExterno(b.id, { numero_texto: txt(d.numero_texto) }, usuario);
        const costoTotal = r2(sacado.reduce((s, x) => s + x.costo, 0));
        const id = await withTransaction(async () => {
            const r = await run(`INSERT INTO fin_mostrador (fecha, cliente_id, comprobante_id, forma_pago, total, costo_total, observaciones, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [fecha, cliente.id, comp.id, formaPago, comp.total, costoTotal, txt(d.observaciones), nombreDe(usuario)]);
            for (const [k, it] of items.entries()) {
                const ri = await run(`INSERT INTO fin_mostrador_items (mostrador_id, catalogo_id, descripcion, cantidad, precio_unitario, costo_total) VALUES (?, ?, ?, ?, ?, ?)`,
                    [r.lastID, it.catalogo_id, it.descripcion, it.cantidad, it.precio_unitario, sacado[k].costo]);
                for (const l of sacado[k].lotes) await run(`INSERT INTO fin_mostrador_lotes (item_id, lote_id, cantidad, costo_unitario, precio_venta_unitario) VALUES (?, ?, ?, ?, ?)`, [ri.lastID, l.lote_id, l.cantidad, l.costo_unitario, it.precio_unitario]);
            }
            return r.lastID;
        });
        if (formaPago === 'contado') {
            const medio = txt(d.medio) || 'efectivo';
            try {
                const cob = await fin.crearCobranza({ cliente_id: cliente.id, importe: comp.total, medio, fecha, tesoreria_id: d.tesoreria_id, cheque: d.cheque, referencia: `Mostrador #${id}`,
                    imputaciones: [{ comprobante_id: comp.id, importe: comp.total }] }, usuario);
                await run(`UPDATE fin_mostrador SET cobranza_id = ? WHERE id = ?`, [cob.id, id]);
            } catch (e) { await run(`DELETE FROM fin_mostrador WHERE id = ?`, [id]); throw e; }
        }
        return obtener(id);
    } catch (e) {
        // Deshace: el comprobante (si llegó a existir) y el stock.
        try { if (comp) await fin.anularComprobante(comp.id, { motivo: 'Se deshizo la venta de mostrador por un error' }, usuario); } catch { /* ya está anulado o no existe */ }
        await withTransaction(async () => { for (const [k, it] of items.entries()) if (it.catalogo) await devolverStock(sacado[k].lotes, it.catalogo.id, usuario, referencia, 'Se deshizo la venta de mostrador', it.precio_unitario); });
        throw e;
    }
}

async function obtener(id) {
    const v = await get(`SELECT m.*, c.nombre AS cliente_nombre, f.tipo AS comp_tipo, f.numero AS comp_numero, f.numero_texto AS comp_numero_texto, f.pto_vta AS comp_pto
                         FROM fin_mostrador m JOIN clientes c ON c.id = m.cliente_id JOIN fin_comprobantes f ON f.id = m.comprobante_id WHERE m.id = ?`, [id]);
    if (!v) throw fail(404, 'No existe esa venta de mostrador.');
    v.items = await all(`SELECT id, catalogo_id, descripcion, cantidad, precio_unitario, costo_total FROM fin_mostrador_items WHERE mostrador_id = ? ORDER BY id`, [id]);
    v.margen = r2(v.total - v.costo_total);
    return v;
}

async function listar({ desde, hasta, cliente_id, estado } = {}) {
    const w = [], p = [];
    if (desde) { w.push('m.fecha >= ?'); p.push(desde); }
    if (hasta) { w.push('m.fecha <= ?'); p.push(hasta); }
    if (cliente_id) { w.push('m.cliente_id = ?'); p.push(Number(cliente_id)); }
    if (estado) { w.push('m.estado = ?'); p.push(estado); }
    return all(`SELECT m.id, m.fecha, m.cliente_id, c.nombre AS cliente_nombre, m.forma_pago, m.total, m.costo_total, ROUND(m.total - m.costo_total, 2) AS margen, m.estado, m.comprobante_id, m.cobranza_id
                FROM fin_mostrador m JOIN clientes c ON c.id = m.cliente_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.fecha DESC, m.id DESC LIMIT 500`, p);
}

async function anular(id, d = {}, usuario) {
    const v = await get(`SELECT * FROM fin_mostrador WHERE id = ?`, [id]);
    if (!v) throw fail(404, 'No existe esa venta de mostrador.');
    if (v.estado === 'anulada') throw fail(409, 'La venta ya está anulada.');
    const motivo = txt(d.motivo);
    if (!motivo) throw fail(400, 'Anular una venta necesita el motivo.');
    await conta.exigirPeriodoAbierto(v.fecha);
    if (v.cobranza_id) await fin.anularCobranza(v.cobranza_id, { motivo: `Venta de mostrador #${id} anulada: ${motivo}` }, usuario);
    await fin.anularComprobante(v.comprobante_id, { motivo: `Venta de mostrador #${id} anulada: ${motivo}` }, usuario);
    const items = await all(`SELECT * FROM fin_mostrador_items WHERE mostrador_id = ?`, [id]);
    await withTransaction(async () => {
        for (const it of items) {
            if (!it.catalogo_id) continue;
            const lotes = await all(`SELECT * FROM fin_mostrador_lotes WHERE item_id = ?`, [it.id]);
            await devolverStock(lotes, it.catalogo_id, usuario, `Mostrador #${id}`, motivo, it.precio_unitario);
        }
        await run(`UPDATE fin_mostrador SET estado = 'anulada', anulado_motivo = ?, anulado_por = ?, anulado_en = CURRENT_TIMESTAMP WHERE id = ?`, [motivo, nombreDe(usuario), id]);
    });
    return obtener(id);
}

module.exports = { vender, obtener, listar, anular };
