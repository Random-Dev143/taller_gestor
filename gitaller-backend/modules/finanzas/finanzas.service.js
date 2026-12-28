'use strict';
// ─── FINANZAS: comprobantes de venta, cobranzas y cuenta corriente de clientes ───
// Un comprobante nace como BORRADOR (items con precio sin IVA), se EMITE (por ARCA o registrando uno hecho en otro sistema) y recién
// ahí entra a la cuenta corriente del cliente. Las cobranzas (recibos internos) se imputan a facturas; lo que sobra queda a cuenta.
// Nada se borra: lo emitido se corrige con notas de crédito (con CAE) o se anula (si fue cargado a mano y no tiene cobranzas).
// Todos los importes son en pesos y se redondean a 2 decimales. Las reglas fiscales (alícuotas, condición del receptor) son configurables.
const { run, all, get, withTransaction } = require('../../db/connection');
const conta = require('../contabilidad/contabilidad.service');

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const txt = (v) => (v === undefined || v === null ? '' : String(v).trim());
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status }, extra);
const nombreDe = (u) => u?.nombre_completo || u?.email || '';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const hoyAr = async () => (await get(`SELECT date('now', '-3 hours') AS d`)).d;
const sumarDias = async (f, n) => (await get(`SELECT date(?, ?) AS d`, [f, `${Math.round(n)} days`])).d;

// Tipos de comprobante. `arca` es el código de WSFEv1; `signo` +1 suma a la deuda del cliente y −1 la reduce.
const TIPOS = {
    FA: { nombre: 'Factura A', arca: 1, clase: 'A', signo: 1 }, FB: { nombre: 'Factura B', arca: 6, clase: 'B', signo: 1 },
    NDA: { nombre: 'Nota de débito A', arca: 2, clase: 'A', signo: 1 }, NDB: { nombre: 'Nota de débito B', arca: 7, clase: 'B', signo: 1 },
    NCA: { nombre: 'Nota de crédito A', arca: 3, clase: 'A', signo: -1 }, NCB: { nombre: 'Nota de crédito B', arca: 8, clase: 'B', signo: -1 },
    // X: comprobante interno, NO fiscal y sin ARCA. Sirve para ventas de menudeo o para clientes en cuenta corriente que después se facturan juntos.
    X: { nombre: 'Comprobante X (no fiscal)', arca: null, clase: 'X', signo: 1 }
};
const DEBITOS = ['FA', 'FB', 'NDA', 'NDB', 'X'];
const SQL_DEBITOS = `('FA','FB','NDA','NDB','X')`;
const ES_CREDITO = (t) => TIPOS[t]?.signo === -1;
// Condición frente al IVA del receptor (códigos de WSFEv1, RG 5616). A: responsable inscripto y monotributistas; B: el resto.
const CONDICIONES_IVA = {
    1: 'IVA Responsable Inscripto', 4: 'IVA Sujeto Exento', 5: 'Consumidor Final', 6: 'Responsable Monotributo', 7: 'Sujeto No Categorizado',
    8: 'Proveedor del Exterior', 9: 'Cliente del Exterior', 10: 'IVA Liberado - Ley 19.640', 13: 'Monotributista Social', 15: 'IVA No Alcanzado', 16: 'Monotributo Trabajador Independiente Promovido'
};
const CONDICIONES_A = [1, 6, 13, 16];
const claseSugerida = (condicion) => (condicion === null || condicion === undefined || condicion === '' ? 'A' : (CONDICIONES_A.includes(Number(condicion)) ? 'A' : 'B'));
const MEDIOS = ['efectivo', 'transferencia', 'cheque', 'tarjeta', 'retencion', 'otro'];

// ───────────────────────── Configuración (todo editable desde la pantalla de Facturación) ─────────────────────────

const CONFIG_DEFECTO = {
    emisor: { razon_social: '', cuit: '', condicion_iva: 1, iibb: '', inicio_actividades: '', domicilio: '' },
    puntos_venta: [{ nro: 1, descripcion: 'Principal', activo: true }],
    pto_vta_defecto: 1,
    iva_defecto: 21,
    alicuotas: [0, 10.5, 21, 27],
    plazo_dias: 30,                 // plazo de pago por defecto (se puede cambiar por cliente)
    dias_gracia: 15,                // días de atraso antes de avisar por deuda
    avisar_por_deuda: true,
    costo_hora: 0,                  // costo interno de una hora de mano de obra (para la rentabilidad de cada OT)
    exigir_permiso_bloqueo: true    // un cliente bloqueado solo se atiende con permiso de gestionar bloqueos
};
const entero = (v, def, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : def; };

function normalizarConfig(d = {}, base = CONFIG_DEFECTO) {
    const c = JSON.parse(JSON.stringify(base));
    if (d.emisor && typeof d.emisor === 'object') {
        const e = d.emisor;
        const cuit = txt(e.cuit).replace(/[^0-9-]/g, '');
        if (cuit && !/^\d{2}-?\d{8}-?\d$/.test(cuit)) throw fail(400, 'El CUIT del emisor no es válido (11 números).');
        if (e.condicion_iva !== undefined && !CONDICIONES_IVA[Number(e.condicion_iva)]) throw fail(400, 'Condición frente al IVA del emisor inválida.');
        if (txt(e.inicio_actividades) && !FECHA.test(txt(e.inicio_actividades))) throw fail(400, 'La fecha de inicio de actividades tiene que ser AAAA-MM-DD.');
        c.emisor = { razon_social: txt(e.razon_social).slice(0, 120), cuit, condicion_iva: e.condicion_iva !== undefined ? Number(e.condicion_iva) : c.emisor.condicion_iva,
            iibb: txt(e.iibb).slice(0, 40), inicio_actividades: txt(e.inicio_actividades), domicilio: txt(e.domicilio).slice(0, 200) };
    }
    if (Array.isArray(d.puntos_venta)) {
        const vistos = new Set();
        c.puntos_venta = d.puntos_venta.map((p) => {
            const nro = entero(p.nro, 0, 1, 99999);
            if (!nro || vistos.has(nro)) throw fail(400, 'Los puntos de venta necesitan un número entre 1 y 99999, sin repetir.');
            vistos.add(nro);
            return { nro, descripcion: txt(p.descripcion).slice(0, 60), activo: p.activo !== false };
        });
        if (!c.puntos_venta.length) throw fail(400, 'Tiene que haber al menos un punto de venta.');
    }
    if (d.pto_vta_defecto !== undefined) c.pto_vta_defecto = entero(d.pto_vta_defecto, c.pto_vta_defecto, 1, 99999);
    if (!c.puntos_venta.some((p) => p.nro === c.pto_vta_defecto && p.activo)) c.pto_vta_defecto = (c.puntos_venta.find((p) => p.activo) || c.puntos_venta[0]).nro;
    if (d.alicuotas !== undefined) {
        const lista = (Array.isArray(d.alicuotas) ? d.alicuotas : String(d.alicuotas).split(',')).map((x) => Number(String(x).replace(',', '.')));
        if (!lista.length || lista.some((x) => !Number.isFinite(x) || x < 0 || x > 100)) throw fail(400, 'Las alícuotas de IVA tienen que ser números entre 0 y 100.');
        c.alicuotas = [...new Set(lista)].sort((a, b) => a - b);
    }
    if (d.iva_defecto !== undefined) {
        const n = Number(String(d.iva_defecto).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0 || n > 100) throw fail(400, 'La alícuota de IVA por defecto tiene que estar entre 0 y 100.');
        c.iva_defecto = n;
    }
    if (!c.alicuotas.includes(c.iva_defecto)) c.alicuotas = [...c.alicuotas, c.iva_defecto].sort((a, b) => a - b);
    if (d.plazo_dias !== undefined) c.plazo_dias = entero(d.plazo_dias, c.plazo_dias, 0, 365);
    if (d.dias_gracia !== undefined) c.dias_gracia = entero(d.dias_gracia, c.dias_gracia, 0, 365);
    if (d.costo_hora !== undefined) {
        const n = Number(String(d.costo_hora).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0 || n > 1e9) throw fail(400, 'El costo de la hora de mano de obra tiene que ser un número mayor o igual a 0.');
        c.costo_hora = Math.round(n * 100) / 100;
    }
    if (d.avisar_por_deuda !== undefined) c.avisar_por_deuda = d.avisar_por_deuda === true || d.avisar_por_deuda === 1 || d.avisar_por_deuda === '1';
    if (d.exigir_permiso_bloqueo !== undefined) c.exigir_permiso_bloqueo = d.exigir_permiso_bloqueo === true || d.exigir_permiso_bloqueo === 1 || d.exigir_permiso_bloqueo === '1';
    return c;
}

async function leerConfig() {
    const f = await get(`SELECT valor FROM fin_config WHERE clave = 'config'`);
    if (!f) return JSON.parse(JSON.stringify(CONFIG_DEFECTO));
    try { return normalizarConfig(JSON.parse(f.valor)); } catch { return JSON.parse(JSON.stringify(CONFIG_DEFECTO)); }
}
async function guardarConfig(d = {}) {
    const nueva = normalizarConfig(d, await leerConfig());
    await run(`INSERT INTO fin_config (clave, valor) VALUES ('config', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [JSON.stringify(nueva)]);
    return nueva;
}
// Configuración suelta (ARCA, etc.): una clave por tema, para que otros módulos no pisen la de Finanzas.
async function leerClave(clave, defecto = {}) {
    const f = await get(`SELECT valor FROM fin_config WHERE clave = ?`, [clave]);
    try { return f ? { ...defecto, ...JSON.parse(f.valor) } : { ...defecto }; } catch { return { ...defecto }; }
}
async function guardarClave(clave, valor) {
    await run(`INSERT INTO fin_config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [clave, JSON.stringify(valor)]);
}

// ───────────────────────── Cálculo de items ─────────────────────────

function calcularItems(items, cfg) {
    if (!Array.isArray(items) || !items.length) throw fail(400, 'El comprobante necesita al menos un ítem.');
    if (items.length > 200) throw fail(400, 'Demasiados ítems (máximo 200).');
    const out = [];
    for (const [i, it] of items.entries()) {
        const descripcion = txt(it.descripcion);
        if (!descripcion || descripcion.length > 300) throw fail(400, `El ítem ${i + 1} necesita una descripción (hasta 300 caracteres).`);
        const cantidad = Number(it.cantidad), precio = Number(it.precio_unitario);
        const alicuota = it.alicuota === undefined || it.alicuota === null || it.alicuota === '' ? cfg.iva_defecto : Number(it.alicuota);
        if (!(cantidad > 0) || !Number.isFinite(precio) || precio < 0) throw fail(400, `El ítem ${i + 1} necesita cantidad mayor a 0 y precio sin IVA mayor o igual a 0.`);
        if (!cfg.alicuotas.includes(alicuota)) throw fail(400, `La alícuota ${alicuota} % no está entre las habilitadas en Configuración.`);
        const neto = r2(cantidad * precio), iva = r2(neto * alicuota / 100);
        out.push({ orden: i, descripcion, cantidad, precio_unitario: precio, alicuota, neto, iva, catalogo_id: it.catalogo_id ? Number(it.catalogo_id) : null });
    }
    const neto = r2(out.reduce((s, x) => s + x.neto, 0)), iva = r2(out.reduce((s, x) => s + x.iva, 0));
    return { items: out, neto, iva, total: r2(neto + iva) };
}

// ───────────────────────── Comprobantes ─────────────────────────

async function resolverCliente(d) {
    let c = null;
    if (d.cliente_id) c = await get(`SELECT * FROM clientes WHERE id = ?`, [Number(d.cliente_id)]);
    else if (txt(d.cliente_nombre)) c = await get(`SELECT * FROM clientes WHERE nombre = ?`, [txt(d.cliente_nombre).toUpperCase()]);
    if (!c && d.cliente_id) throw fail(404, 'El cliente no existe.');
    if (!c) {
        const nombre = txt(d.cliente_nombre).toUpperCase();
        if (!nombre) throw fail(400, 'Indicá el cliente.');
        const r = await run(`INSERT INTO clientes (nombre, cuit) VALUES (?, ?)`, [nombre, txt(d.cuit)]);
        c = await get(`SELECT * FROM clientes WHERE id = ?`, [r.lastID]);
    }
    return c;
}

async function guardarItems(id, items) {
    await run(`DELETE FROM fin_comprobante_items WHERE comprobante_id = ?`, [id]);
    for (const it of items) {
        await run(`INSERT INTO fin_comprobante_items (comprobante_id, orden, descripcion, cantidad, precio_unitario, alicuota, neto, iva, catalogo_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, it.orden, it.descripcion, it.cantidad, it.precio_unitario, it.alicuota, it.neto, it.iva, it.catalogo_id]);
    }
}

const SQL_SALDO = `(c.total - COALESCE((SELECT SUM(i.importe) FROM fin_imputaciones i WHERE i.comprobante_id = c.id AND i.anulada = 0), 0))`;

// Saldo a mostrar: lo emitido deja su saldo real; un borrador debe su total; lo anulado/facturado y las notas de crédito no deben nada.
const saldoVisible = (c) => (c.estado === 'emitido' ? (ES_CREDITO(c.tipo) ? 0 : c.saldo) : c.estado === 'borrador' && !ES_CREDITO(c.tipo) ? c.total : 0);

async function validarAsociado(d, tipo, cliente, total) {
    if (tipo === 'X' || tipo === 'FA' || tipo === 'FB') return null;
    if (!d.comprobante_asoc_id) {
        if (ES_CREDITO(tipo)) throw fail(400, 'Una nota de crédito tiene que indicar la factura que corrige.');
        return null;
    }
    const a = await get(`SELECT c.*, ${SQL_SALDO} AS saldo FROM fin_comprobantes c WHERE c.id = ?`, [Number(d.comprobante_asoc_id)]);
    if (!a || a.estado !== 'emitido') throw fail(400, 'El comprobante a corregir tiene que existir y estar emitido.');
    if (TIPOS[a.tipo].clase !== TIPOS[tipo].clase) throw fail(400, `La nota tiene que ser de clase ${TIPOS[a.tipo].clase}, igual que el comprobante que corrige.`);
    if (a.cliente_id !== cliente.id) throw fail(400, 'El comprobante a corregir es de otro cliente.');
    if (ES_CREDITO(tipo) && total > a.total + 0.005) throw fail(400, 'La nota de crédito no puede superar el total del comprobante que corrige.');
    return a;
}

async function crearComprobante(d = {}, usuario) {
    if (!usuario?.id) throw fail(401, 'Hace falta un usuario autenticado.');
    const cfg = await leerConfig();
    const cliente = await resolverCliente(d);
    const tipo = txt(d.tipo) || `F${claseSugerida(d.condicion_iva ?? cliente.condicion_iva)}`;
    if (tipo === 'X' && d.comprobante_asoc_id) throw fail(400, 'Un comprobante X no corrige otro comprobante.');
    if (!TIPOS[tipo]) throw fail(400, 'Tipo de comprobante inválido.');
    const calc = calcularItems(d.items, cfg);
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    const pto = d.pto_vta ? entero(d.pto_vta, 0, 1, 99999) : cfg.pto_vta_defecto;
    if (!pto || !cfg.puntos_venta.some((p) => p.nro === pto)) throw fail(400, 'Ese punto de venta no está configurado.');
    const asociado = await validarAsociado(d, tipo, cliente, calc.total);
    const plazo = cliente.plazo_dias ?? cfg.plazo_dias;
    const venc = txt(d.vencimiento) || await sumarDias(fecha, plazo);
    if (!FECHA.test(venc)) throw fail(400, 'El vencimiento tiene que ser AAAA-MM-DD.');
    const cond = d.condicion_iva !== undefined && d.condicion_iva !== null && d.condicion_iva !== '' ? Number(d.condicion_iva) : cliente.condicion_iva;
    if (cond !== null && cond !== undefined && !CONDICIONES_IVA[cond]) throw fail(400, 'Condición frente al IVA inválida.');
    return withTransaction(async () => {
        const r = await run(`INSERT INTO fin_comprobantes (tipo, pto_vta, fecha, vencimiento, cliente_id, cliente_nombre, cuit, condicion_iva, domicilio, neto, iva, total, origen, origen_ref, comprobante_asoc_id, observaciones, creado_por)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [tipo, pto, fecha, venc, cliente.id, cliente.nombre, txt(d.cuit) || cliente.cuit || '', cond ?? null, txt(d.domicilio) || cliente.domicilio || '', calc.neto, calc.iva, calc.total,
                ['ot', 'presupuesto', 'mostrador'].includes(d.origen) ? d.origen : 'manual', txt(d.origen_ref), asociado?.id || null, txt(d.observaciones), nombreDe(usuario)]);
        await guardarItems(r.lastID, calc.items);
        return obtenerComprobante(r.lastID);
    });
}

async function actualizarBorrador(id, d = {}, usuario) {
    const c = await get(`SELECT * FROM fin_comprobantes WHERE id = ?`, [id]);
    if (!c) throw fail(404, 'No existe ese comprobante.');
    if (c.estado !== 'borrador') throw fail(409, 'Solo se puede editar un borrador.');
    const cfg = await leerConfig();
    const calc = d.items !== undefined ? calcularItems(d.items, cfg) : null;
    const fecha = d.fecha !== undefined ? txt(d.fecha) : c.fecha, venc = d.vencimiento !== undefined ? txt(d.vencimiento) : c.vencimiento;
    if (!FECHA.test(fecha) || !FECHA.test(venc)) throw fail(400, 'Las fechas tienen que ser AAAA-MM-DD.');
    const cond = d.condicion_iva !== undefined ? (d.condicion_iva === '' || d.condicion_iva === null ? null : Number(d.condicion_iva)) : c.condicion_iva;
    if (cond !== null && !CONDICIONES_IVA[cond]) throw fail(400, 'Condición frente al IVA inválida.');
    return withTransaction(async () => {
        await run(`UPDATE fin_comprobantes SET fecha = ?, vencimiento = ?, cuit = ?, condicion_iva = ?, domicilio = ?, observaciones = ?,
                   neto = ?, iva = ?, total = ? WHERE id = ?`,
            [fecha, venc, d.cuit !== undefined ? txt(d.cuit) : c.cuit, cond, d.domicilio !== undefined ? txt(d.domicilio) : c.domicilio, d.observaciones !== undefined ? txt(d.observaciones) : c.observaciones,
                calc ? calc.neto : c.neto, calc ? calc.iva : c.iva, calc ? calc.total : c.total, id]);
        if (calc) await guardarItems(id, calc.items);
        return obtenerComprobante(id);
    });
}

// Aplica una nota de crédito emitida contra la factura que corrige (hasta el saldo de esa factura).
async function aplicarNotaCredito(nc) {
    if (!ES_CREDITO(nc.tipo) || !nc.comprobante_asoc_id) return;
    const a = await get(`SELECT c.id, ${SQL_SALDO} AS saldo FROM fin_comprobantes c WHERE c.id = ?`, [nc.comprobante_asoc_id]);
    const importe = r2(Math.min(nc.total, Math.max(0, a?.saldo || 0)));
    if (importe > 0) await run(`INSERT INTO fin_imputaciones (comprobante_id, origen, origen_id, importe) VALUES (?, 'nc', ?, ?)`, [a.id, nc.id, importe]);
}

// Comprobante X: se emite en el acto con numeración interna correlativa (por punto de venta). No va a ARCA ni al Libro IVA.
async function emitirX(id, usuario) {
    const c = await get(`SELECT * FROM fin_comprobantes WHERE id = ?`, [id]);
    if (!c) throw fail(404, 'No existe ese comprobante.');
    if (c.tipo !== 'X') throw fail(400, 'Solo un comprobante X se emite de forma interna.');
    if (c.estado !== 'borrador') throw fail(409, 'Ese comprobante ya no es un borrador.');
    await conta.exigirPeriodoAbierto(c.fecha);
    return withTransaction(async () => {
        const n = (await get(`SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM fin_comprobantes WHERE tipo = 'X' AND pto_vta = ?`, [c.pto_vta])).n;
        await run(`UPDATE fin_comprobantes SET estado = 'emitido', modo = 'interno', numero = ?, emitido_por = ?, emitido_en = CURRENT_TIMESTAMP WHERE id = ?`, [n, nombreDe(usuario), id]);
        return obtenerComprobante(id);
    });
}
async function registrarX(d = {}, usuario) {
    const b = await crearComprobante({ ...d, tipo: 'X' }, usuario);
    return emitirX(b.id, usuario);
}

// Facturar "todo junto": junta varios X emitidos del MISMO cliente en un borrador de factura (A o B). Los X quedan reservados;
// cuando la factura se emite, pasan a "facturado" y sus cobranzas se trasladan a la factura. El total no cambia.
async function consolidarX(d = {}, usuario) {
    const ids = [...new Set((Array.isArray(d.ids) ? d.ids : []).map(Number))];
    if (!ids.length || ids.some((x) => !Number.isInteger(x))) throw fail(400, 'Elegí al menos un comprobante X.');
    const xs = [];
    for (const id of ids) {
        const x = await get(`SELECT * FROM fin_comprobantes WHERE id = ?`, [id]);
        if (!x || x.tipo !== 'X') throw fail(400, `El comprobante ${id} no es un X.`);
        if (x.estado !== 'emitido') throw fail(409, `El X ${x.numero_texto || x.numero || x.id} no está emitido o ya fue facturado.`);
        if (x.facturado_en_id) throw fail(409, `El X ${x.numero || x.id} ya está incluido en la factura borrador #${x.facturado_en_id}.`);
        xs.push(x);
    }
    if (new Set(xs.map((x) => x.cliente_id)).size !== 1) throw fail(400, 'Todos los X tienen que ser del mismo cliente.');
    const cliente = await get(`SELECT * FROM clientes WHERE id = ?`, [xs[0].cliente_id]);
    const items = [];
    for (const x of xs) for (const it of await all(`SELECT * FROM fin_comprobante_items WHERE comprobante_id = ? ORDER BY orden, id`, [x.id])) items.push({ descripcion: it.descripcion, cantidad: it.cantidad, precio_unitario: it.precio_unitario, alicuota: it.alicuota, catalogo_id: it.catalogo_id });
    const tipo = txt(d.tipo) || `F${claseSugerida(cliente.condicion_iva)}`;
    if (tipo !== 'FA' && tipo !== 'FB') throw fail(400, 'Los X se facturan con una Factura A o B.');
    const refs = xs.map((x) => `X ${String(x.pto_vta).padStart(4, '0')}-${String(x.numero).padStart(8, '0')}`).join(', ');
    const borrador = await crearComprobante({ cliente_id: cliente.id, tipo, fecha: d.fecha, pto_vta: d.pto_vta, items, observaciones: txt(d.observaciones) || `Incluye: ${refs}` }, usuario);
    await run(`UPDATE fin_comprobantes SET facturado_en_id = ? WHERE id IN (${xs.map(() => '?').join(',')})`, [borrador.id, ...xs.map((x) => x.id)]);
    return obtenerComprobante(borrador.id);
}

// Al emitir una factura (a mano o por ARCA) que incluye X: los X pasan a "facturado" y sus cobranzas se trasladan a la factura.
async function cerrarConsolidacion(facturaId) {
    const f = await get(`SELECT id, total FROM fin_comprobantes WHERE id = ?`, [facturaId]);
    const xs = await all(`SELECT id FROM fin_comprobantes WHERE facturado_en_id = ? AND estado = 'emitido' AND tipo = 'X'`, [facturaId]);
    let cupo = f.total;
    for (const x of xs) {
        for (const imp of await all(`SELECT id, importe FROM fin_imputaciones WHERE comprobante_id = ? AND anulada = 0 ORDER BY id`, [x.id])) {
            if (cupo <= 0.004) break;
            const t = r2(Math.min(imp.importe, cupo));
            if (t < imp.importe) { await run(`UPDATE fin_imputaciones SET importe = ? WHERE id = ?`, [r2(imp.importe - t), imp.id]); await run(`INSERT INTO fin_imputaciones (comprobante_id, origen, origen_id, importe) VALUES (?, 'cobranza', (SELECT origen_id FROM fin_imputaciones WHERE id = ?), ?)`, [facturaId, imp.id, t]); }
            else await run(`UPDATE fin_imputaciones SET comprobante_id = ? WHERE id = ?`, [facturaId, imp.id]);
            cupo = r2(cupo - t);
        }
        await run(`UPDATE fin_comprobantes SET estado = 'facturado' WHERE id = ?`, [x.id]);
    }
}

// Emite un comprobante cargado a mano: el número viene de otro sistema (ej. el que ya emitió el contador). El emitido por ARCA
// lo marca el módulo de ARCA con `marcarEmitidoArca`.
async function emitirExterno(id, d = {}, usuario) {
    const c = await get(`SELECT * FROM fin_comprobantes WHERE id = ?`, [id]);
    if (!c) throw fail(404, 'No existe ese comprobante.');
    if (c.estado !== 'borrador') throw fail(409, 'Ese comprobante ya no es un borrador.');
    if (c.tipo === 'X') throw fail(400, 'Un comprobante X se emite con numeración interna, no con número de otro sistema.');
    const numero = txt(d.numero_texto);
    if (!numero || numero.length > 40) throw fail(400, 'Indicá el número del comprobante (hasta 40 caracteres).');
    const rep = await get(`SELECT id FROM fin_comprobantes WHERE tipo = ? AND numero_texto = ? AND estado <> 'anulado' AND id <> ?`, [c.tipo, numero, id]);
    if (rep && !(d.forzar === true)) throw fail(409, `Ya hay un ${TIPOS[c.tipo].nombre} con ese número (#${rep.id}).`, { duplicado: rep.id });
    await conta.exigirPeriodoAbierto(c.fecha);
    return withTransaction(async () => {
        await run(`UPDATE fin_comprobantes SET estado = 'emitido', modo = 'externo', numero_texto = ?, emitido_por = ?, emitido_en = CURRENT_TIMESTAMP WHERE id = ?`, [numero, nombreDe(usuario), id]);
        await aplicarNotaCredito({ ...c, id });
        await cerrarConsolidacion(id);
        return obtenerComprobante(id);
    });
}

// Un comprobante que ya fue emitido en otro sistema: se crea y se emite de una vez.
async function registrarExterno(d = {}, usuario) {
    const borrador = await crearComprobante(d, usuario);
    try { return await emitirExterno(borrador.id, d, usuario); }
    catch (e) { await run(`DELETE FROM fin_comprobantes WHERE id = ? AND estado = 'borrador'`, [borrador.id]); throw e; }
}

async function anularComprobante(id, d = {}, usuario) {
    const c = await get(`SELECT * FROM fin_comprobantes WHERE id = ?`, [id]);
    if (!c) throw fail(404, 'No existe ese comprobante.');
    if (c.estado === 'anulado') throw fail(409, 'Ya está anulado.');
    if (c.estado === 'facturado') throw fail(409, `Este X ya se incluyó en la factura #${c.facturado_en_id}: se corrige desde esa factura.`);
    const motivo = txt(d.motivo);
    if (c.estado === 'emitido') {
        if (c.tipo === 'X' && c.facturado_en_id) throw fail(409, `Este X está reservado en la factura borrador #${c.facturado_en_id}: primero anulá ese borrador.`);
        if (c.modo === 'arca' || c.cae) throw fail(409, 'Un comprobante con CAE no se anula: se corrige con una nota de crédito.');
        if (!motivo) throw fail(400, 'Anular un comprobante emitido necesita el motivo.');
        await conta.exigirPeriodoAbierto(c.fecha);
        const usado = await get(`SELECT 1 AS x FROM fin_imputaciones WHERE comprobante_id = ? AND anulada = 0 AND origen = 'cobranza' LIMIT 1`, [id]);
        if (usado) throw fail(409, 'Tiene cobranzas imputadas: primero anulá esas cobranzas.');
        const nc = await get(`SELECT 1 AS x FROM fin_comprobantes WHERE comprobante_asoc_id = ? AND estado = 'emitido' LIMIT 1`, [id]);
        if (nc) throw fail(409, 'Tiene notas emitidas que lo corrigen.');
    }
    return withTransaction(async () => {
        await run(`UPDATE fin_imputaciones SET anulada = 1 WHERE (comprobante_id = ? ) OR (origen = 'nc' AND origen_id = ?)`, [id, id]);
        await run(`UPDATE fin_comprobantes SET facturado_en_id = NULL WHERE facturado_en_id = ? AND tipo = 'X' AND estado = 'emitido'`, [id]);   // libera los X que estaban reservados
        await run(`UPDATE fin_comprobantes SET estado = 'anulado', anulado_por = ?, anulado_en = CURRENT_TIMESTAMP, anulado_motivo = ? WHERE id = ?`, [nombreDe(usuario), motivo, id]);
        return obtenerComprobante(id);
    });
}

async function obtenerComprobante(id) {
    const c = await get(`SELECT c.*, ${SQL_SALDO} AS saldo FROM fin_comprobantes c WHERE c.id = ?`, [id]);
    if (!c) throw fail(404, 'No existe ese comprobante.');
    c.items = await all(`SELECT * FROM fin_comprobante_items WHERE comprobante_id = ? ORDER BY orden, id`, [id]);
    c.imputaciones = await all(`SELECT * FROM fin_imputaciones WHERE comprobante_id = ? AND anulada = 0 ORDER BY id`, [id]);
    c.nombre_tipo = TIPOS[c.tipo].nombre;
    c.saldo = saldoVisible(c);
    c.numero_mostrar = c.numero_texto || (c.numero ? `${String(c.pto_vta).padStart(4, '0')}-${String(c.numero).padStart(8, '0')}` : '');
    return c;
}

async function listarComprobantes({ q = '', estado = '', tipo = '', cliente_id = '', desde = '', hasta = '', origen = '', ref = '', limite = 200 } = {}) {
    const cond = ['1=1']; const p = [];
    if (estado) { cond.push('c.estado = ?'); p.push(estado); }
    if (tipo) { cond.push('c.tipo = ?'); p.push(tipo); }
    if (cliente_id) { cond.push('c.cliente_id = ?'); p.push(Number(cliente_id)); }
    if (FECHA.test(desde)) { cond.push('c.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('c.fecha <= ?'); p.push(hasta); }
    if (origen) { cond.push('c.origen = ?'); p.push(origen); }
    if (ref) { cond.push('c.origen_ref = ?'); p.push(String(ref)); }
    const t = txt(q).toLowerCase();
    if (t) { cond.push(`(LOWER(c.cliente_nombre) LIKE ? OR c.cuit LIKE ? OR LOWER(c.numero_texto) LIKE ? OR CAST(c.numero AS TEXT) LIKE ?)`); const l = `%${t.replace(/[\\%_]/g, (x) => '\\' + x)}%`.replace(/%/g, '%'); p.push(l, l, l, l); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 200, 1), 1000);
    const filas = await all(`SELECT c.*, ${SQL_SALDO} AS saldo FROM fin_comprobantes c WHERE ${cond.join(' AND ')} ORDER BY c.fecha DESC, c.id DESC LIMIT ${lim}`, p);
    return filas.map((c) => ({ ...c, nombre_tipo: TIPOS[c.tipo].nombre, numero_mostrar: c.numero_texto || (c.numero ? `${String(c.pto_vta).padStart(4, '0')}-${String(c.numero).padStart(8, '0')}` : ''),
        saldo: saldoVisible(c) }));
}

// ───────────────────────── Cobranzas (recibos internos) ─────────────────────────

async function abiertos(clienteId) {
    return all(`SELECT c.id, c.tipo, c.numero_texto, c.numero, c.pto_vta, c.fecha, c.vencimiento, c.total, ${SQL_SALDO} AS saldo FROM fin_comprobantes c
                WHERE c.cliente_id = ? AND c.estado = 'emitido' AND c.tipo IN ${SQL_DEBITOS} AND ${SQL_SALDO} > 0.004 ORDER BY c.fecha, c.id`, [clienteId]);
}

async function crearCobranza(d = {}, usuario) {
    if (!usuario?.id) throw fail(401, 'Hace falta un usuario autenticado.');
    const cliente = await get(`SELECT id, nombre FROM clientes WHERE id = ?`, [Number(d.cliente_id)]);
    if (!cliente) throw fail(404, 'El cliente no existe.');
    const importe = r2(Number(d.importe));
    if (!(importe > 0) || importe > 1e11) throw fail(400, 'El importe tiene que ser mayor a 0.');
    const medio = txt(d.medio) || 'efectivo';
    if (!MEDIOS.includes(medio)) throw fail(400, 'Medio de cobro inválido.');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    await conta.exigirPeriodoAbierto(fecha);
    let tes = null;
    if (d.tesoreria_id) {
        tes = await get(`SELECT * FROM fin_tesorerias WHERE id = ? AND activa = 1`, [Number(d.tesoreria_id)]);
        if (!tes) throw fail(400, 'La caja o el banco elegido no existe o está inactivo.');
        if (medio === 'transferencia' && tes.tipo !== 'banco') throw fail(400, 'Una transferencia se acredita en una cuenta bancaria.');
    }
    let cheque = null;
    if (medio === 'cheque') {
        const ch = d.cheque || {};
        if (!txt(ch.numero)) throw fail(400, 'Cargá el número del cheque.');
        cheque = { numero: txt(ch.numero).slice(0, 30), banco: txt(ch.banco).slice(0, 60), librador: txt(ch.librador).slice(0, 100) || cliente.nombre, fecha_pago: FECHA.test(txt(ch.fecha_pago)) ? txt(ch.fecha_pago) : fecha };
    }
    return withTransaction(async () => {
        const abiertas = await abiertos(cliente.id);
        let imputar = [];
        if (Array.isArray(d.imputaciones) && d.imputaciones.length) {
            const vistos = new Set();
            for (const i of d.imputaciones) {
                const imp = r2(Number(i.importe)); const cid = Number(i.comprobante_id);
                const ab = abiertas.find((x) => x.id === cid);
                if (!ab) throw fail(400, `El comprobante ${cid} no está abierto para este cliente.`);
                if (vistos.has(cid)) throw fail(400, 'Hay un comprobante repetido en la imputación.');
                vistos.add(cid);
                if (!(imp > 0) || imp > ab.saldo + 0.005) throw fail(400, `El importe imputado al comprobante ${cid} supera su saldo (${ab.saldo}).`);
                imputar.push({ comprobante_id: cid, importe: Math.min(imp, ab.saldo) });
            }
        } else if (d.auto !== false) {
            let resto = importe;
            for (const ab of abiertas) { if (resto <= 0.004) break; const t = r2(Math.min(resto, ab.saldo)); imputar.push({ comprobante_id: ab.id, importe: t }); resto = r2(resto - t); }
        }
        const total = r2(imputar.reduce((s, x) => s + x.importe, 0));
        if (total > importe + 0.005) throw fail(400, 'Lo imputado supera el importe cobrado.');
        const sig = (await get(`SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM fin_cobranzas`)).n;
        const r = await run(`INSERT INTO fin_cobranzas (numero, fecha, cliente_id, cliente_nombre, medio, importe, referencia, observaciones, tesoreria_id, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [sig, fecha, cliente.id, cliente.nombre, medio, importe, txt(d.referencia).slice(0, 80), txt(d.observaciones), tes?.id || null, nombreDe(usuario)]);
        if (cheque) {
            try { await run(`INSERT INTO fin_cheques (tipo, numero, banco, librador, importe, fecha_emision, fecha_pago, estado, cobranza_id, fecha_estado) VALUES ('recibido', ?, ?, ?, ?, ?, ?, 'cartera', ?, ?)`, [cheque.numero, cheque.banco, cheque.librador, importe, fecha, cheque.fecha_pago, r.lastID, fecha]); }
            catch (e) { if (/UNIQUE/i.test(e.message || '')) throw fail(409, 'Ya cargaste un cheque con ese número y banco.'); throw e; }
        }
        for (const i of imputar) await run(`INSERT INTO fin_imputaciones (comprobante_id, origen, origen_id, importe) VALUES (?, 'cobranza', ?, ?)`, [i.comprobante_id, r.lastID, i.importe]);
        return obtenerCobranza(r.lastID);
    });
}

async function obtenerCobranza(id) {
    const c = await get(`SELECT * FROM fin_cobranzas WHERE id = ?`, [id]);
    if (!c) throw fail(404, 'No existe esa cobranza.');
    c.imputaciones = await all(`SELECT i.id, i.comprobante_id, i.importe, i.anulada, f.tipo, f.numero_texto, f.numero, f.pto_vta, f.fecha FROM fin_imputaciones i JOIN fin_comprobantes f ON f.id = i.comprobante_id WHERE i.origen = 'cobranza' AND i.origen_id = ? ORDER BY i.id`, [id]);
    c.imputado = r2(c.imputaciones.filter((i) => !i.anulada).reduce((s, i) => s + i.importe, 0));
    c.a_cuenta = r2(c.importe - c.imputado);
    c.numero_mostrar = `R-${String(c.numero).padStart(8, '0')}`;
    return c;
}

async function listarCobranzas({ q = '', cliente_id = '', desde = '', hasta = '', limite = 200 } = {}) {
    const cond = ['1=1']; const p = [];
    if (cliente_id) { cond.push('cliente_id = ?'); p.push(Number(cliente_id)); }
    if (FECHA.test(desde)) { cond.push('fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('fecha <= ?'); p.push(hasta); }
    const t = txt(q).toLowerCase();
    if (t) { cond.push(`(LOWER(cliente_nombre) LIKE ? OR LOWER(referencia) LIKE ?)`); p.push(`%${t}%`, `%${t}%`); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 200, 1), 1000);
    const filas = await all(`SELECT * FROM fin_cobranzas WHERE ${cond.join(' AND ')} ORDER BY fecha DESC, id DESC LIMIT ${lim}`, p);
    return filas.map((c) => ({ ...c, numero_mostrar: `R-${String(c.numero).padStart(8, '0')}` }));
}

async function anularCobranza(id, d = {}, usuario) {
    const c = await get(`SELECT * FROM fin_cobranzas WHERE id = ?`, [id]);
    if (!c) throw fail(404, 'No existe esa cobranza.');
    if (c.estado === 'anulada') throw fail(409, 'Ya está anulada.');
    const motivo = txt(d.motivo);
    if (!motivo) throw fail(400, 'Anular una cobranza necesita el motivo.');
    await conta.exigirPeriodoAbierto(c.fecha);
    const ch = await get(`SELECT * FROM fin_cheques WHERE cobranza_id = ? ORDER BY id DESC LIMIT 1`, [id]);
    if (ch && !d._cheque_ya_rechazado && ch.estado !== 'cartera' && ch.estado !== 'rechazado') throw fail(409, `El cheque ${ch.numero} ya está ${ch.estado}: si rebotó, rechazalo desde Tesorería → Cheques.`);
    return withTransaction(async () => {
        if (ch && ch.estado === 'cartera') await run(`UPDATE fin_cheques SET estado = 'anulado', fecha_estado = date('now', '-3 hours') WHERE id = ?`, [ch.id]);
        await run(`UPDATE fin_imputaciones SET anulada = 1 WHERE origen = 'cobranza' AND origen_id = ?`, [id]);
        await run(`UPDATE fin_cobranzas SET estado = 'anulada', anulado_por = ?, anulado_en = CURRENT_TIMESTAMP, anulado_motivo = ? WHERE id = ?`, [nombreDe(usuario), motivo, id]);
        return obtenerCobranza(id);
    });
}

// ───────────────────────── Cuenta corriente, antigüedad y deuda ─────────────────────────

const BUCKETS = [{ id: 'a_vencer', t: 'A vencer', desde: -99999, hasta: 0 }, { id: 'd1_30', t: '1 a 30 días', desde: 1, hasta: 30 }, { id: 'd31_60', t: '31 a 60 días', desde: 31, hasta: 60 }, { id: 'd61_90', t: '61 a 90 días', desde: 61, hasta: 90 }, { id: 'd90_mas', t: 'Más de 90 días', desde: 91, hasta: 99999 }];
const diasEntre = async (a, b) => (await get(`SELECT CAST(julianday(?) - julianday(?) AS INTEGER) AS n`, [a, b])).n;

async function cuentaCorriente(clienteId, { desde = '', hasta = '' } = {}) {
    const cliente = await get(`SELECT id, nombre, cuit, cuenta_corriente, condicion_iva, plazo_dias, limite_credito, bloqueado, bloqueo_motivo FROM clientes WHERE id = ?`, [clienteId]);
    if (!cliente) throw fail(404, 'El cliente no existe.');
    const comp = await all(`SELECT id, tipo, numero_texto, numero, pto_vta, fecha, total, origen, origen_ref FROM fin_comprobantes WHERE cliente_id = ? AND estado = 'emitido' ORDER BY fecha, id`, [clienteId]);
    const cobr = await all(`SELECT id, numero, fecha, importe, medio, referencia FROM fin_cobranzas WHERE cliente_id = ? AND estado = 'registrada' ORDER BY fecha, id`, [clienteId]);
    const movs = [
        ...comp.map((c) => ({ clase: 'comprobante', id: c.id, fecha: c.fecha, orden: 0, detalle: `${TIPOS[c.tipo].nombre} ${c.numero_texto || (c.numero ? `${String(c.pto_vta).padStart(4, '0')}-${String(c.numero).padStart(8, '0')}` : '')}`.trim() + (c.origen === 'ot' ? ` · OT ${c.origen_ref}` : ''),
            debe: TIPOS[c.tipo].signo === 1 ? c.total : 0, haber: TIPOS[c.tipo].signo === -1 ? c.total : 0 })),
        ...cobr.map((c) => ({ clase: 'cobranza', id: c.id, fecha: c.fecha, orden: 1, detalle: `Recibo R-${String(c.numero).padStart(8, '0')} · ${c.medio}${c.referencia ? ' · ' + c.referencia : ''}`, debe: 0, haber: c.importe }))
    ].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.orden - b.orden || a.id - b.id));
    let saldo = 0;
    for (const m of movs) { saldo = r2(saldo + m.debe - m.haber); m.saldo = saldo; }
    const visibles = movs.filter((m) => (!FECHA.test(desde) || m.fecha >= desde) && (!FECHA.test(hasta) || m.fecha <= hasta));
    return { cliente, saldo, movimientos: visibles, ...(await antiguedad(clienteId)), deuda: await estadoDeuda(clienteId) };
}

async function antiguedad(clienteId) {
    const hoy = await hoyAr();
    const ab = await abiertos(clienteId);
    const buckets = BUCKETS.map((b) => ({ id: b.id, t: b.t, importe: 0, comprobantes: 0 }));
    for (const c of ab) {
        const dias = await diasEntre(hoy, c.vencimiento || c.fecha);
        c.dias_atraso = Math.max(0, dias);
        const b = BUCKETS.findIndex((x) => dias >= x.desde && dias <= x.hasta);
        buckets[b].importe = r2(buckets[b].importe + c.saldo); buckets[b].comprobantes++;
    }
    const aFavor = r2(Math.max(0, -(await saldoCliente(clienteId))));
    return { abiertos: ab, antiguedad: buckets, saldo_a_favor: aFavor };
}

async function saldoCliente(clienteId) {
    const d = (await get(`SELECT COALESCE(SUM(CASE WHEN tipo IN ${SQL_DEBITOS} THEN total ELSE -total END), 0) AS s FROM fin_comprobantes WHERE cliente_id = ? AND estado = 'emitido'`, [clienteId])).s;
    const c = (await get(`SELECT COALESCE(SUM(importe), 0) AS s FROM fin_cobranzas WHERE cliente_id = ? AND estado = 'registrada'`, [clienteId])).s;
    return r2(d - c);
}

// Estado de deuda de un cliente: el aviso es automático (atraso mayor a los días de gracia, o límite de crédito superado);
// el bloqueo es manual. Alimenta los avisos en OT, presupuestos, ficha del cliente y CRM.
async function estadoDeuda(clienteId, cfgPrevia) {
    const cfg = cfgPrevia || await leerConfig();
    const cli = await get(`SELECT id, nombre, limite_credito, bloqueado, bloqueo_motivo FROM clientes WHERE id = ?`, [clienteId]);
    if (!cli) return null;
    const hoy = await hoyAr();
    const ab = await abiertos(clienteId);
    let vencido = 0, atraso = 0;
    for (const c of ab) { const d = await diasEntre(hoy, c.vencimiento || c.fecha); if (d > 0) { vencido = r2(vencido + c.saldo); atraso = Math.max(atraso, d); } }
    const saldo = await saldoCliente(clienteId);
    const excede = cli.limite_credito > 0 && saldo > cli.limite_credito;
    const motivos = [];
    if (cfg.avisar_por_deuda && vencido > 0 && atraso > cfg.dias_gracia) motivos.push(`Deuda vencida de $ ${vencido.toLocaleString('es-AR')} con ${atraso} días de atraso.`);
    if (cfg.avisar_por_deuda && excede) motivos.push(`Supera el límite de crédito ($ ${cli.limite_credito.toLocaleString('es-AR')}).`);
    return { cliente_id: cli.id, saldo, vencido, dias_atraso: atraso, limite_credito: cli.limite_credito, excede_limite: excede, aviso: motivos.length > 0, motivos,
        bloqueado: !!cli.bloqueado, bloqueo_motivo: cli.bloqueo_motivo || '' };
}

async function deudores({ solo_alertas = false } = {}) {
    const cfg = await leerConfig();
    const ids = await all(`SELECT DISTINCT cliente_id AS id FROM fin_comprobantes WHERE cliente_id IS NOT NULL AND estado = 'emitido'
                           UNION SELECT id FROM clientes WHERE bloqueado = 1`);
    const out = [];
    for (const { id } of ids) {
        const e = await estadoDeuda(id, cfg);
        if (!e || (Math.abs(e.saldo) < 0.005 && !e.bloqueado)) continue;
        const c = await get(`SELECT nombre, cuit, cuenta_corriente FROM clientes WHERE id = ?`, [id]);
        out.push({ ...e, nombre: c.nombre, cuit: c.cuit, cuenta_corriente: !!c.cuenta_corriente });
    }
    out.sort((a, b) => (b.aviso - a.aviso) || (b.bloqueado - a.bloqueado) || b.vencido - a.vencido || b.saldo - a.saldo);
    return solo_alertas ? out.filter((x) => x.aviso || x.bloqueado) : out;
}

async function resumen() {
    const d = await deudores();
    const hoy = await hoyAr();
    const mes = hoy.slice(0, 7);
    const facturado = (await get(`SELECT COALESCE(SUM(CASE WHEN tipo IN ('FA','FB','NDA','NDB') THEN neto ELSE -neto END), 0) AS n FROM fin_comprobantes WHERE estado = 'emitido' AND tipo <> 'X' AND substr(fecha, 1, 7) = ?`, [mes])).n;
    const xPendiente = (await get(`SELECT COALESCE(SUM(total), 0) AS n FROM fin_comprobantes WHERE tipo = 'X' AND estado = 'emitido'`)).n;
    const cobrado = (await get(`SELECT COALESCE(SUM(importe), 0) AS n FROM fin_cobranzas WHERE estado = 'registrada' AND substr(fecha, 1, 7) = ?`, [mes])).n;
    return {
        por_cobrar: r2(d.filter((x) => x.saldo > 0).reduce((s, x) => s + x.saldo, 0)), vencido: r2(d.reduce((s, x) => s + x.vencido, 0)),
        a_favor: r2(d.filter((x) => x.saldo < 0).reduce((s, x) => s - x.saldo, 0)), con_aviso: d.filter((x) => x.aviso).length, bloqueados: d.filter((x) => x.bloqueado).length,
        facturado_mes: r2(facturado), cobrado_mes: r2(cobrado), x_sin_facturar: r2(xPendiente), mes
    };
}

// ───────────────────────── Bloqueo por deuda (manual) ─────────────────────────

async function bloquearCliente(clienteId, { bloqueado, motivo } = {}, usuario) {
    const c = await get(`SELECT id FROM clientes WHERE id = ?`, [clienteId]);
    if (!c) throw fail(404, 'El cliente no existe.');
    const bloq = bloqueado === true || bloqueado === 1 || bloqueado === '1';
    if (bloq && !txt(motivo)) throw fail(400, 'Bloquear un cliente necesita el motivo.');
    await run(`UPDATE clientes SET bloqueado = ?, bloqueo_motivo = ?, bloqueado_por = ?, bloqueado_en = CURRENT_TIMESTAMP WHERE id = ?`, [bloq ? 1 : 0, bloq ? txt(motivo) : '', nombreDe(usuario), clienteId]);
    return estadoDeuda(clienteId);
}

async function buscarClientes(q) {
    const t = txt(q).toUpperCase();
    if (t.length < 2) return [];
    const l = `%${t.replace(/[\\%_]/g, (x) => '\\' + x)}%`;
    return all(`SELECT id, nombre, cuit, domicilio, cuenta_corriente, condicion_iva, plazo_dias, limite_credito, bloqueado FROM clientes
                WHERE nombre LIKE ? ESCAPE '\\' OR cuit LIKE ? ESCAPE '\\' ORDER BY nombre LIMIT 12`, [l, l]);
}

async function actualizarClienteFinanzas(clienteId, d = {}) {
    const c = await get(`SELECT * FROM clientes WHERE id = ?`, [clienteId]);
    if (!c) throw fail(404, 'El cliente no existe.');
    const cond = d.condicion_iva !== undefined ? (d.condicion_iva === '' || d.condicion_iva === null ? null : Number(d.condicion_iva)) : c.condicion_iva;
    if (cond !== null && cond !== undefined && !CONDICIONES_IVA[cond]) throw fail(400, 'Condición frente al IVA inválida.');
    const plazo = d.plazo_dias !== undefined ? (d.plazo_dias === '' || d.plazo_dias === null ? null : entero(d.plazo_dias, -1, 0, 365)) : c.plazo_dias;
    if (plazo === -1) throw fail(400, 'El plazo de pago tiene que estar entre 0 y 365 días.');
    const limite = d.limite_credito !== undefined ? Number(String(d.limite_credito).replace(',', '.')) : c.limite_credito;
    if (!Number.isFinite(limite) || limite < 0) throw fail(400, 'El límite de crédito tiene que ser 0 (sin límite) o un importe positivo.');
    const cc = d.cuenta_corriente !== undefined ? (d.cuenta_corriente === true || d.cuenta_corriente === 1 ? 1 : 0) : c.cuenta_corriente;
    await run(`UPDATE clientes SET condicion_iva = ?, plazo_dias = ?, limite_credito = ?, cuenta_corriente = ?, cuit = ? WHERE id = ?`, [cond ?? null, plazo ?? null, limite, cc, d.cuit !== undefined ? txt(d.cuit) : c.cuit, clienteId]);
    return get(`SELECT id, nombre, cuit, cuenta_corriente, condicion_iva, plazo_dias, limite_credito, bloqueado, bloqueo_motivo FROM clientes WHERE id = ?`, [clienteId]);
}

// Ficha para los formularios (OT, presupuesto, mostrador): ¿se puede atender a este cliente? Devuelve el estado de deuda; si está
// bloqueado y quien opera no tiene permiso de gestionar bloqueos, lanza 409.
async function exigirClienteHabilitado({ cliente_id, cliente_nombre, patente } = {}, usuario) {
    let id = cliente_id ? Number(cliente_id) : null;
    if (!id && txt(patente)) id = (await get(`SELECT cliente_id AS id FROM unidades WHERE patente = ?`, [txt(patente).toUpperCase()]))?.id || null;
    if (!id && txt(cliente_nombre)) id = (await get(`SELECT id FROM clientes WHERE nombre = ?`, [txt(cliente_nombre).toUpperCase()]))?.id || null;
    if (!id) return null;
    const e = await estadoDeuda(id);
    if (e?.bloqueado) {
        const cfg = await leerConfig();
        const puede = (usuario?.permisos || []).includes('finanzas_bloquear');
        if (cfg.exigir_permiso_bloqueo && !puede) throw fail(409, `Cliente bloqueado por deuda${e.bloqueo_motivo ? ': ' + e.bloqueo_motivo : ''}. Consultá con administración.`, { bloqueado: true });
    }
    return e;
}

// ───────────────────────── Puente con la Facturación por OT (carga manual del N.º de factura) ─────────────────────────

// Cuando en Facturación se carga el N.º de factura de una OT, queda registrada en la cuenta corriente del cliente (a mano, sin ARCA).
async function registrarFacturaOt({ ot, factura_nro, neto }, usuario) {
    const o = await get(`SELECT u.cliente_id, c.nombre, c.cuit, c.condicion_iva, c.domicilio FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id WHERE o.ot = ?`, [ot]);
    if (!o?.cliente_id) return null;
    const previa = await get(`SELECT * FROM fin_comprobantes WHERE origen = 'ot' AND origen_ref = ? AND estado = 'emitido' AND tipo IN ('FA','FB') ORDER BY id DESC LIMIT 1`, [ot]);
    if (previa) {
        if (previa.modo === 'arca') return previa;           // ya tiene CAE: no se toca
        const usado = await get(`SELECT 1 AS x FROM fin_imputaciones WHERE comprobante_id = ? AND anulada = 0 LIMIT 1`, [previa.id]);
        const cfg = await leerConfig();
        if (usado) await run(`UPDATE fin_comprobantes SET numero_texto = ? WHERE id = ?`, [factura_nro, previa.id]);
        else {
            const iva = r2(neto * cfg.iva_defecto / 100);
            await run(`UPDATE fin_comprobantes SET numero_texto = ?, neto = ?, iva = ?, total = ? WHERE id = ?`, [factura_nro, r2(neto), iva, r2(neto + iva), previa.id]);
            await run(`UPDATE fin_comprobante_items SET precio_unitario = ?, neto = ?, iva = ?, alicuota = ? WHERE comprobante_id = ?`, [r2(neto), r2(neto), iva, cfg.iva_defecto, previa.id]);
        }
        return obtenerComprobante(previa.id);
    }
    const cfg = await leerConfig();
    const fecha = await hoyAr();
    const b = await crearComprobante({ cliente_id: o.cliente_id, tipo: `F${claseSugerida(o.condicion_iva)}`, fecha, origen: 'ot', origen_ref: String(ot),
        items: [{ descripcion: `Orden de trabajo ${ot}`, cantidad: 1, precio_unitario: r2(neto), alicuota: cfg.iva_defecto }] }, usuario || { id: 'sistema', nombre_completo: 'Facturación' });
    return emitirExterno(b.id, { numero_texto: factura_nro, forzar: true }, usuario || { nombre_completo: 'Facturación' });
}

async function quitarFacturaOt(ot, usuario) {
    const previa = await get(`SELECT id, modo, cae FROM fin_comprobantes WHERE origen = 'ot' AND origen_ref = ? AND estado = 'emitido' AND tipo IN ('FA','FB') ORDER BY id DESC LIMIT 1`, [ot]);
    if (!previa || previa.modo === 'arca' || previa.cae) return null;
    const usado = await get(`SELECT 1 AS x FROM fin_imputaciones WHERE comprobante_id = ? AND anulada = 0 LIMIT 1`, [previa.id]);
    if (usado) throw fail(409, 'Esa factura ya tiene cobranzas imputadas: primero anulá las cobranzas.');
    return anularComprobante(previa.id, { motivo: 'Se quitó la factura de la OT' }, usuario || { nombre_completo: 'Facturación' });
}

// Facturas ADICIONALES al cliente de una misma OT (facturación por partes): cada una es su propio comprobante en la cuenta corriente.
async function registrarFacturaExtraOt({ ot, id, factura_nro, neto }, usuario) {
    const o = await get(`SELECT u.cliente_id, c.condicion_iva FROM ordenes o LEFT JOIN unidades u ON u.patente = o.patente LEFT JOIN clientes c ON c.id = u.cliente_id WHERE o.ot = ?`, [ot]);
    if (!o?.cliente_id) return null;
    const cfg = await leerConfig();
    const b = await crearComprobante({ cliente_id: o.cliente_id, tipo: `F${claseSugerida(o.condicion_iva)}`, fecha: await hoyAr(), origen: 'ot', origen_ref: `${ot}#${id}`,
        items: [{ descripcion: `Orden de trabajo ${ot} (factura adicional)`, cantidad: 1, precio_unitario: r2(neto), alicuota: cfg.iva_defecto }] }, usuario || { id: 'sistema', nombre_completo: 'Facturación' });
    return emitirExterno(b.id, { numero_texto: factura_nro, forzar: true }, usuario || { nombre_completo: 'Facturación' });
}

async function quitarFacturaExtraOt(ot, id, usuario) {
    const previa = await get(`SELECT id, modo, cae FROM fin_comprobantes WHERE origen = 'ot' AND origen_ref = ? AND estado = 'emitido' ORDER BY id DESC LIMIT 1`, [`${ot}#${id}`]);
    if (!previa || previa.modo === 'arca' || previa.cae) return null;
    const usado = await get(`SELECT 1 AS x FROM fin_imputaciones WHERE comprobante_id = ? AND anulada = 0 LIMIT 1`, [previa.id]);
    if (usado) throw fail(409, 'Esa factura ya tiene cobranzas imputadas: primero anulá las cobranzas.');
    return anularComprobante(previa.id, { motivo: 'Se quitó la factura adicional de la OT' }, usuario || { nombre_completo: 'Facturación' });
}

module.exports = {
    registrarFacturaExtraOt, quitarFacturaExtraOt,
    TIPOS, CONDICIONES_IVA, MEDIOS, BUCKETS, CONFIG_DEFECTO, claseSugerida, fail, r2, hoyAr,
    leerConfig, guardarConfig, leerClave, guardarClave, calcularItems,
    crearComprobante, actualizarBorrador, emitirExterno, registrarExterno, emitirX, registrarX, consolidarX, cerrarConsolidacion, anularComprobante, obtenerComprobante, listarComprobantes,
    crearCobranza, obtenerCobranza, listarCobranzas, anularCobranza,
    buscarClientes, cuentaCorriente, estadoDeuda, deudores, resumen, bloquearCliente, actualizarClienteFinanzas, exigirClienteHabilitado,
    registrarFacturaOt, quitarFacturaOt
};
