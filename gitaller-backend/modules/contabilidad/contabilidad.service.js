'use strict';
// ─── CONTABILIDAD: plan de cuentas, libro diario, mayor, balance, resultados, Libro IVA y períodos ───
// Partida doble. Los asientos de los demás módulos (ventas, cobranzas, compras, pagos, caja, cheques) se generan SOLOS con
// `sincronizar()`: para cada operación que debería tener asiento y no lo tiene, lo crea; y si una operación se anuló o cambió de
// estado, genera el CONTRAASIENTO del que quedó vigente. Nada se borra ni se edita, y es idempotente (se puede correr las veces que haga falta).
// Un período cerrado no admite operaciones nuevas ni asientos con fecha en él.
const { run, all, get, withTransaction } = require('../../db/connection');

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const txt = (v) => (v === undefined || v === null ? '' : String(v).trim());
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status }, extra);
const nombreDe = (u) => u?.nombre_completo || u?.email || '';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;
const hoyAr = async () => (await get(`SELECT date('now', '-3 hours') AS d`)).d;

const TIPOS_CUENTA = ['activo', 'pasivo', 'patrimonio', 'ingreso', 'egreso'];
// Roles que usan los asientos automáticos. El contador puede cambiar qué cuenta cumple cada rol desde el plan de cuentas.
const ROLES = {
    caja: 'Caja en efectivo', banco: 'Banco', valores_depositar: 'Cheques en cartera', tarjetas: 'Tarjetas a cobrar', deudores: 'Deudores por ventas',
    iva_credito: 'IVA crédito fiscal', retenciones_sufridas: 'Retenciones y percepciones sufridas', percepciones_compras: 'Percepciones de compras a favor', mercaderias: 'Mercaderías',
    proveedores: 'Proveedores', iva_debito: 'IVA débito fiscal', cheques_emitidos: 'Cheques emitidos pendientes', retenciones_practicadas: 'Retenciones a depositar',
    sueldos_pagar: 'Sueldos a pagar', impuestos_pagar: 'Impuestos a pagar', capital: 'Capital', resultados_acumulados: 'Resultados acumulados',
    ventas: 'Ventas', ventas_x: 'Ventas pendientes de facturar (X)', otros_ingresos: 'Otros ingresos', compras: 'Compras de repuestos', gastos: 'Gastos generales',
    sueldos: 'Sueldos', gastos_bancarios: 'Gastos bancarios', diferencias_caja: 'Diferencias de caja'
};

// ───────────────────────── Plan de cuentas ─────────────────────────

async function listarCuentas({ incluir_inactivas = true } = {}) {
    const filas = await all(`SELECT c.*, (SELECT COUNT(*) FROM con_asiento_lineas l WHERE l.cuenta_id = c.id) AS movimientos FROM con_cuentas c ${incluir_inactivas ? '' : 'WHERE c.activa = 1'} ORDER BY c.codigo`);
    return filas.map((c) => ({ ...c, nivel: c.codigo.split('.').length, rol_nombre: c.rol ? ROLES[c.rol] || c.rol : '' }));
}

function limpiarCuenta(d, base = {}) {
    const codigo = d.codigo !== undefined ? txt(d.codigo) : base.codigo;
    if (!/^[0-9]+(\.[0-9]+)*$/.test(codigo || '')) throw fail(400, 'El código tiene que ser números separados por puntos (ej. 1.1.01.03).');
    const nombre = d.nombre !== undefined ? txt(d.nombre) : base.nombre;
    if (!nombre || nombre.length > 100) throw fail(400, 'La cuenta necesita un nombre (hasta 100 caracteres).');
    const tipo = d.tipo !== undefined ? txt(d.tipo) : base.tipo;
    if (!TIPOS_CUENTA.includes(tipo)) throw fail(400, 'Tipo de cuenta inválido.');
    const imputable = d.imputable !== undefined ? (d.imputable === true || d.imputable === 1 || d.imputable === '1' ? 1 : 0) : base.imputable ?? 1;
    const rol = d.rol !== undefined ? (txt(d.rol) || null) : base.rol ?? null;
    if (rol && !ROLES[rol]) throw fail(400, 'Rol de cuenta inválido.');
    const activa = d.activa !== undefined ? (d.activa === true || d.activa === 1 || d.activa === '1' ? 1 : 0) : base.activa ?? 1;
    return { codigo, nombre, tipo, imputable, rol, activa };
}

async function crearCuenta(d = {}) {
    const c = limpiarCuenta(d);
    if (await get(`SELECT 1 AS x FROM con_cuentas WHERE codigo = ?`, [c.codigo])) throw fail(409, 'Ya existe una cuenta con ese código.');
    if (c.rol && await get(`SELECT 1 AS x FROM con_cuentas WHERE rol = ?`, [c.rol])) throw fail(409, 'Ese rol ya lo cumple otra cuenta: sacáselo primero.');
    const r = await run(`INSERT INTO con_cuentas (codigo, nombre, tipo, imputable, rol, activa) VALUES (?, ?, ?, ?, ?, ?)`, [c.codigo, c.nombre, c.tipo, c.imputable, c.rol, c.activa]);
    return get(`SELECT * FROM con_cuentas WHERE id = ?`, [r.lastID]);
}

async function actualizarCuenta(id, d = {}) {
    const base = await get(`SELECT * FROM con_cuentas WHERE id = ?`, [id]);
    if (!base) throw fail(404, 'La cuenta no existe.');
    const c = limpiarCuenta(d, base);
    const mov = (await get(`SELECT COUNT(*) AS n FROM con_asiento_lineas WHERE cuenta_id = ?`, [id])).n;
    if (mov && (c.tipo !== base.tipo || (c.imputable === 0 && base.imputable === 1))) throw fail(409, 'La cuenta ya tiene movimientos: no se puede cambiar su tipo ni dejar de ser imputable.');
    if (c.codigo !== base.codigo && await get(`SELECT 1 AS x FROM con_cuentas WHERE codigo = ? AND id <> ?`, [c.codigo, id])) throw fail(409, 'Ya existe una cuenta con ese código.');
    if (c.rol && c.rol !== base.rol) {
        const otra = await get(`SELECT id FROM con_cuentas WHERE rol = ? AND id <> ?`, [c.rol, id]);
        if (otra) await run(`UPDATE con_cuentas SET rol = NULL WHERE id = ?`, [otra.id]);   // el rol se mueve a esta cuenta
    }
    if (c.rol && (!c.imputable || !c.activa)) throw fail(400, 'Una cuenta con rol tiene que ser imputable y estar activa.');
    if (!c.activa && await get(`SELECT 1 AS x FROM fin_tesorerias WHERE cuenta_id = ? AND activa = 1`, [id])) throw fail(409, 'La cuenta la usa una caja o banco activo.');
    await run(`UPDATE con_cuentas SET codigo = ?, nombre = ?, tipo = ?, imputable = ?, rol = ?, activa = ? WHERE id = ?`, [c.codigo, c.nombre, c.tipo, c.imputable, c.rol, c.activa, id]);
    return get(`SELECT * FROM con_cuentas WHERE id = ?`, [id]);
}

async function cuentaPorRol(rol) {
    const c = await get(`SELECT * FROM con_cuentas WHERE rol = ? AND activa = 1`, [rol]);
    if (!c) throw fail(500, `Falta una cuenta activa con el rol «${ROLES[rol] || rol}» en el plan de cuentas.`);
    return c;
}

// ───────────────────────── Períodos ─────────────────────────

async function periodoCerrado(fecha) {
    if (!FECHA.test(fecha || '')) return false;
    return !!(await get(`SELECT 1 AS x FROM con_periodos WHERE periodo = ? AND estado = 'cerrado'`, [fecha.slice(0, 7)]));
}
async function exigirPeriodoAbierto(fecha) {
    if (await periodoCerrado(fecha)) throw fail(409, `El período ${fecha.slice(0, 7)} está cerrado: no se pueden cargar ni modificar operaciones con esa fecha.`);
}
async function listarPeriodos() {
    const hoy = await hoyAr();
    const meses = await all(`SELECT DISTINCT substr(fecha, 1, 7) AS p FROM con_asientos UNION SELECT periodo FROM con_periodos UNION SELECT substr(?, 1, 7)`, [hoy]);
    const estados = new Map((await all(`SELECT * FROM con_periodos`)).map((p) => [p.periodo, p]));
    return meses.map((m) => m.p).sort().reverse().map((p) => ({ periodo: p, estado: estados.get(p)?.estado || 'abierto', cerrado_por: estados.get(p)?.cerrado_por || '', cerrado_en: estados.get(p)?.cerrado_en || null, motivo: estados.get(p)?.motivo || '' }));
}
async function cerrarPeriodo(periodo, usuario) {
    if (!PERIODO.test(periodo || '')) throw fail(400, 'El período tiene que ser AAAA-MM.');
    const hoy = await hoyAr();
    if (periodo >= hoy.slice(0, 7)) throw fail(409, 'Solo se puede cerrar un mes que ya terminó.');
    const res = await sincronizar();
    if (res.errores.length) throw fail(409, `Hay ${res.errores.length} operación(es) sin contabilizar: ${res.errores[0]}`);
    await run(`INSERT INTO con_periodos (periodo, estado, cerrado_por, cerrado_en) VALUES (?, 'cerrado', ?, CURRENT_TIMESTAMP)
               ON CONFLICT(periodo) DO UPDATE SET estado = 'cerrado', cerrado_por = excluded.cerrado_por, cerrado_en = CURRENT_TIMESTAMP`, [periodo, nombreDe(usuario)]);
    return (await listarPeriodos()).find((p) => p.periodo === periodo);
}
async function reabrirPeriodo(periodo, motivo, usuario) {
    if (!PERIODO.test(periodo || '')) throw fail(400, 'El período tiene que ser AAAA-MM.');
    if (!txt(motivo)) throw fail(400, 'Reabrir un período necesita el motivo.');
    const p = await get(`SELECT * FROM con_periodos WHERE periodo = ? AND estado = 'cerrado'`, [periodo]);
    if (!p) throw fail(409, 'Ese período no está cerrado.');
    await run(`UPDATE con_periodos SET estado = 'abierto', reabierto_por = ?, reabierto_en = CURRENT_TIMESTAMP, motivo = ? WHERE periodo = ?`, [nombreDe(usuario), txt(motivo), periodo]);
    return (await listarPeriodos()).find((x) => x.periodo === periodo);
}

// ───────────────────────── Asientos ─────────────────────────

// Valida y arma un asiento. Cada línea trae `cuenta_id` o `rol`. Devuelve las líneas listas para insertar.
async function armarLineas(lineas) {
    const out = [];
    for (const l of lineas || []) {
        const debe = r2(l.debe || 0), haber = r2(l.haber || 0);
        if (debe < 0 || haber < 0 || (debe > 0 && haber > 0)) throw fail(400, 'Cada línea del asiento va al debe o al haber, no a los dos.');
        if (debe === 0 && haber === 0) continue;
        const cuenta = l.cuenta_id ? await get(`SELECT * FROM con_cuentas WHERE id = ?`, [Number(l.cuenta_id)]) : await cuentaPorRol(l.rol);
        if (!cuenta) throw fail(400, `La cuenta ${l.cuenta_id} no existe.`);
        if (!cuenta.imputable || !cuenta.activa) throw fail(400, `La cuenta ${cuenta.codigo} ${cuenta.nombre} no admite movimientos.`);
        out.push({ cuenta_id: cuenta.id, debe, haber, detalle: txt(l.detalle).slice(0, 200) });
    }
    if (out.length < 2) throw fail(400, 'Un asiento necesita al menos dos líneas con importe.');
    const d = r2(out.reduce((s, x) => s + x.debe, 0)), h = r2(out.reduce((s, x) => s + x.haber, 0));
    if (Math.abs(d - h) > 0.004) throw fail(400, `El asiento no balancea: debe ${d} y haber ${h}.`);
    return out;
}

// Inserta un asiento ya validado. No abre transacción: quien llama decide.
async function insertarAsiento({ fecha, descripcion, origen = 'manual', origen_ref = null, contra_de = null, lineas }, usuario) {
    const numero = (await get(`SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM con_asientos`)).n;
    const r = await run(`INSERT INTO con_asientos (numero, fecha, descripcion, origen, origen_ref, contra_de, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [numero, fecha, txt(descripcion).slice(0, 250), origen, origen_ref, contra_de, typeof usuario === 'string' ? usuario : nombreDe(usuario)]);
    for (const l of lineas) await run(`INSERT INTO con_asiento_lineas (asiento_id, cuenta_id, debe, haber, detalle) VALUES (?, ?, ?, ?, ?)`, [r.lastID, l.cuenta_id, l.debe, l.haber, l.detalle]);
    return r.lastID;
}

async function crearAsientoManual(d = {}, usuario) {
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    const descripcion = txt(d.descripcion);
    if (!descripcion) throw fail(400, 'El asiento necesita una descripción.');
    await exigirPeriodoAbierto(fecha);
    const lineas = await armarLineas(d.lineas);
    const id = await withTransaction(() => insertarAsiento({ fecha, descripcion, lineas }, usuario));
    return obtenerAsiento(id);
}

async function contraasentar(id, d = {}, usuario) {
    const a = await get(`SELECT * FROM con_asientos WHERE id = ?`, [id]);
    if (!a) throw fail(404, 'El asiento no existe.');
    if (a.contra_de) throw fail(409, 'Ese asiento ya es un contraasiento.');
    if (a.estado === 'anulado') throw fail(409, 'Ese asiento ya fue contraasentado.');
    if (a.origen !== 'manual') throw fail(409, 'Un asiento automático se corrige anulando la operación que lo generó.');
    const motivo = txt(d.motivo);
    if (!motivo) throw fail(400, 'El contraasiento necesita el motivo.');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    await exigirPeriodoAbierto(fecha);
    const id2 = await withTransaction(async () => revertir(a, fecha, `Contraasiento del N.º ${a.numero}: ${motivo}`, usuario));
    return obtenerAsiento(id2);
}

async function revertir(a, fecha, descripcion, usuario) {
    const lineas = (await all(`SELECT cuenta_id, debe, haber, detalle FROM con_asiento_lineas WHERE asiento_id = ?`, [a.id])).map((l) => ({ cuenta_id: l.cuenta_id, debe: l.haber, haber: l.debe, detalle: l.detalle }));
    const nuevo = await insertarAsiento({ fecha, descripcion, origen: a.origen, origen_ref: a.origen_ref, contra_de: a.id, lineas }, usuario);
    await run(`UPDATE con_asientos SET estado = 'anulado' WHERE id = ?`, [a.id]);
    return nuevo;
}

async function obtenerAsiento(id) {
    const a = await get(`SELECT * FROM con_asientos WHERE id = ?`, [id]);
    if (!a) throw fail(404, 'El asiento no existe.');
    a.lineas = await all(`SELECT l.*, c.codigo, c.nombre AS cuenta FROM con_asiento_lineas l JOIN con_cuentas c ON c.id = l.cuenta_id WHERE l.asiento_id = ? ORDER BY l.id`, [id]);
    return a;
}

// ───────────────────────── Asientos automáticos ─────────────────────────

const NC_VENTA = ['NCA', 'NCB'];
const NC_COMPRA = ['NCA', 'NCB', 'NCC'];
const nroVenta = (c) => c.numero_texto || (c.numero ? `${String(c.pto_vta).padStart(4, '0')}-${String(c.numero).padStart(8, '0')}` : `#${c.id}`);
const invertir = (ls) => ls.map((l) => ({ ...l, debe: l.haber, haber: l.debe }));

// Cuenta de caja o banco de una operación: la tesorería elegida o, si no hay, la cuenta con rol caja/banco.
async function lineaTesoreria(tesoreriaId, rolDefecto) {
    if (tesoreriaId) { const t = await get(`SELECT cuenta_id FROM fin_tesorerias WHERE id = ?`, [tesoreriaId]); if (t) return { cuenta_id: t.cuenta_id }; }
    return { rol: rolDefecto };
}

const ORIGENES = [
    {
        origen: 'venta', tabla: 'fin_comprobantes', activo: `t.estado IN ('emitido','facturado') AND ABS(t.total) > 0`,
        async construir(c) {
            if (c.tipo === 'X') return { fecha: c.fecha, descripcion: `Comprobante X ${nroVenta(c)} · ${c.cliente_nombre}`, lineas: [{ rol: 'deudores', debe: c.total }, { rol: 'ventas_x', haber: c.total }] };
            let ls = [{ rol: 'deudores', debe: c.total }, { rol: 'ventas', haber: r2(c.neto + c.no_gravado) }, { rol: 'iva_debito', haber: c.iva }];
            if (NC_VENTA.includes(c.tipo)) ls = invertir(ls);
            return { fecha: c.fecha, descripcion: `${c.tipo} ${nroVenta(c)} · ${c.cliente_nombre}`, lineas: ls };
        }
    },
    {
        origen: 'xfact', tabla: 'fin_comprobantes', activo: `t.tipo = 'X' AND t.estado = 'facturado'`,
        async construir(c) {
            const f = await get(`SELECT fecha, numero_texto, numero, pto_vta, id FROM fin_comprobantes WHERE id = ?`, [c.facturado_en_id]);
            return { fecha: f?.fecha || c.fecha, descripcion: `X ${nroVenta(c)} incluido en la factura ${f ? nroVenta(f) : ''} · ${c.cliente_nombre}`, lineas: [{ rol: 'ventas_x', debe: c.total }, { rol: 'deudores', haber: c.total }] };
        }
    },
    {
        origen: 'cobranza', tabla: 'fin_cobranzas', activo: `t.estado = 'registrada'`,
        async construir(c) {
            const debe = c.medio === 'cheque' ? { rol: 'valores_depositar' } : c.medio === 'tarjeta' ? { rol: 'tarjetas' } : c.medio === 'retencion' ? { rol: 'retenciones_sufridas' }
                : await lineaTesoreria(c.tesoreria_id, c.medio === 'transferencia' ? 'banco' : 'caja');
            return { fecha: c.fecha, descripcion: `Recibo R-${String(c.numero).padStart(8, '0')} (${c.medio}) · ${c.cliente_nombre}`, lineas: [{ ...debe, debe: c.importe }, { rol: 'deudores', haber: c.importe }] };
        }
    },
    {
        origen: 'chdep', tabla: 'fin_cheques', activo: `t.tipo = 'recibido' AND t.estado = 'depositado'`,
        async construir(c) {
            return { fecha: c.fecha_estado, descripcion: `Depósito del cheque ${c.banco} ${c.numero}`, lineas: [{ ...(await lineaTesoreria(c.tesoreria_id, 'banco')), debe: c.importe }, { rol: 'valores_depositar', haber: c.importe }] };
        }
    },
    {
        origen: 'chdeb', tabla: 'fin_cheques', activo: `t.tipo = 'emitido' AND t.estado = 'debitado'`,
        async construir(c) {
            return { fecha: c.fecha_estado, descripcion: `Débito del cheque propio ${c.banco} ${c.numero}`, lineas: [{ rol: 'cheques_emitidos', debe: c.importe }, { ...(await lineaTesoreria(c.tesoreria_id, 'banco')), haber: c.importe }] };
        }
    },
    {
        origen: 'compra', tabla: 'fin_compras', activo: `t.estado = 'emitido'`,
        async construir(c) {
            const gasto = c.cuenta_id ? { cuenta_id: c.cuenta_id } : { rol: 'compras' };
            let ls = [{ ...gasto, debe: r2(c.neto + c.no_gravado + c.otros_tributos) }, { rol: 'iva_credito', debe: c.iva }, { rol: 'percepciones_compras', debe: r2(c.perc_iva + c.perc_iibb) }, { rol: 'proveedores', haber: c.total }];
            if (NC_COMPRA.includes(c.tipo)) ls = invertir(ls);
            return { fecha: c.fecha, descripcion: `${c.tipo} ${c.numero_texto} · ${c.proveedor_nombre}`, lineas: ls };
        }
    },
    {
        origen: 'pago', tabla: 'fin_pagos', activo: `t.estado = 'registrado'`,
        async construir(p) {
            const sale = p.medio === 'cheque_propio' ? { rol: 'cheques_emitidos' } : p.medio === 'cheque_tercero' ? { rol: 'valores_depositar' } : await lineaTesoreria(p.tesoreria_id, p.medio === 'transferencia' ? 'banco' : 'caja');
            return { fecha: p.fecha, descripcion: `Orden de pago OP-${String(p.numero).padStart(8, '0')} (${p.medio}) · ${p.proveedor_nombre}`,
                lineas: [{ rol: 'proveedores', debe: p.importe }, { ...sale, haber: r2(p.importe - p.retenciones) }, { rol: 'retenciones_practicadas', haber: p.retenciones }] };
        }
    },
    {
        origen: 'mov', tabla: 'fin_caja_movimientos', activo: `t.estado = 'registrado'`,
        async construir(m) {
            const tes = await lineaTesoreria(m.tesoreria_id, 'caja');
            if (m.tipo === 'transferencia') return { fecha: m.fecha, descripcion: `Transferencia: ${m.concepto}`, lineas: [{ ...(await lineaTesoreria(m.tesoreria_destino_id, 'banco')), debe: m.importe }, { ...tes, haber: m.importe }] };
            const contra = { cuenta_id: m.cuenta_id };
            return { fecha: m.fecha, descripcion: m.concepto, lineas: m.tipo === 'ingreso' ? [{ ...tes, debe: m.importe }, { ...contra, haber: m.importe }] : [{ ...contra, debe: m.importe }, { ...tes, haber: m.importe }] };
        }
    }
];

let cola = Promise.resolve();
let ultimoResultado = { creados: 0, revertidos: 0, errores: [] };

// Pone al día el libro diario con todo lo que pasó en los demás módulos. Se ejecuta de a una vez (en serie).
function sincronizar() {
    const p = cola.then(ejecutarSincronizacion);
    cola = p.catch(() => {});
    return p;
}

async function ejecutarSincronizacion() {
    const res = { creados: 0, revertidos: 0, errores: [] };
    const hoy = await hoyAr();
    // La fecha efectiva de un asiento nuevo: la de la operación, salvo que su período esté cerrado (entonces va con la fecha de hoy).
    const fechaEfectiva = async (f) => ((await periodoCerrado(f)) ? hoy : f);
    await withTransaction(async () => {
        for (const o of ORIGENES) {
            // 1) operaciones que deberían tener asiento y no lo tienen
            const faltan = await all(`SELECT t.* FROM ${o.tabla} t WHERE ${o.activo}
                AND NOT EXISTS (SELECT 1 FROM con_asientos a WHERE a.origen = ? AND a.origen_ref = t.id AND a.estado = 'registrado' AND a.contra_de IS NULL) ORDER BY t.id`, [o.origen]);
            for (const t of faltan) {
                try {
                    const a = await o.construir(t);
                    const lineas = await armarLineas(a.lineas);
                    await insertarAsiento({ fecha: await fechaEfectiva(a.fecha || hoy), descripcion: a.descripcion, origen: o.origen, origen_ref: t.id, lineas }, 'Sistema');
                    res.creados++;
                } catch (e) { res.errores.push(`${o.origen} #${t.id}: ${e.message}`); }
            }
            // 2) asientos vigentes cuya operación ya no corresponde (se anuló o cambió de estado): contraasiento
            const sobran = await all(`SELECT a.* FROM con_asientos a WHERE a.origen = ? AND a.estado = 'registrado' AND a.contra_de IS NULL
                AND NOT EXISTS (SELECT 1 FROM ${o.tabla} t WHERE t.id = a.origen_ref AND ${o.activo}) ORDER BY a.id`, [o.origen]);
            for (const a of sobran) {
                try { await revertir(a, await fechaEfectiva(hoy), `Anulación del asiento N.º ${a.numero} (${a.descripcion})`, 'Sistema'); res.revertidos++; }
                catch (e) { res.errores.push(`${o.origen} #${a.origen_ref}: ${e.message}`); }
            }
        }
    });
    ultimoResultado = res;
    return res;
}
const estadoSincronizacion = () => ultimoResultado;

// ───────────────────────── Libros y reportes ─────────────────────────

async function diario({ desde = '', hasta = '', origen = '', q = '', limite = 500 } = {}) {
    await sincronizar();
    const cond = ['1=1']; const p = [];
    if (FECHA.test(desde)) { cond.push('a.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('a.fecha <= ?'); p.push(hasta); }
    if (origen) { cond.push('a.origen = ?'); p.push(origen); }
    if (txt(q)) { cond.push(`(LOWER(a.descripcion) LIKE ? OR CAST(a.numero AS TEXT) = ?)`); p.push(`%${txt(q).toLowerCase()}%`, txt(q)); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 500, 1), 5000);
    const asientos = await all(`SELECT a.* FROM con_asientos a WHERE ${cond.join(' AND ')} ORDER BY a.fecha, a.numero LIMIT ${lim}`, p);
    if (!asientos.length) return [];
    const ids = asientos.map((a) => a.id);
    const lineas = await all(`SELECT l.*, c.codigo, c.nombre AS cuenta FROM con_asiento_lineas l JOIN con_cuentas c ON c.id = l.cuenta_id WHERE l.asiento_id IN (${ids.map(() => '?').join(',')}) ORDER BY l.id`, ids);
    const por = new Map(); for (const l of lineas) { if (!por.has(l.asiento_id)) por.set(l.asiento_id, []); por.get(l.asiento_id).push(l); }
    return asientos.map((a) => ({ ...a, lineas: por.get(a.id) || [] }));
}

// Saldo = debe − haber (positivo deudor, negativo acreedor). `lado` lo ajusta al signo natural de la cuenta.
const natural = (tipo, s) => ((tipo === 'pasivo' || tipo === 'patrimonio' || tipo === 'ingreso') ? -s : s);

async function mayor({ cuenta_id, desde = '', hasta = '' } = {}) {
    await sincronizar();
    const c = await get(`SELECT * FROM con_cuentas WHERE id = ?`, [Number(cuenta_id)]);
    if (!c) throw fail(404, 'La cuenta no existe.');
    const sub = `(c.codigo = ? OR c.codigo LIKE ? || '.%')`;
    const base = [c.codigo, c.codigo];
    const ini = FECHA.test(desde) ? await get(`SELECT COALESCE(SUM(l.debe - l.haber), 0) AS s FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id JOIN con_cuentas c ON c.id = l.cuenta_id WHERE ${sub} AND a.fecha < ?`, [...base, desde]) : { s: 0 };
    const cond = [sub]; const p = [...base];
    if (FECHA.test(desde)) { cond.push('a.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('a.fecha <= ?'); p.push(hasta); }
    const filas = await all(`SELECT l.id AS linea_id, a.id AS asiento_id, a.numero, a.fecha, a.descripcion, a.origen, c.codigo, c.nombre AS cuenta, l.debe, l.haber, l.detalle
        FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id JOIN con_cuentas c ON c.id = l.cuenta_id WHERE ${cond.join(' AND ')} ORDER BY a.fecha, a.numero, l.id`, p);
    let saldo = r2(ini.s);
    for (const f of filas) { saldo = r2(saldo + f.debe - f.haber); f.saldo = natural(c.tipo, saldo); }
    return { cuenta: c, saldo_inicial: natural(c.tipo, r2(ini.s)), movimientos: filas, debe: r2(filas.reduce((s, f) => s + f.debe, 0)), haber: r2(filas.reduce((s, f) => s + f.haber, 0)), saldo_final: natural(c.tipo, saldo) };
}

async function sumasYSaldos({ desde = '', hasta = '' } = {}) {
    await sincronizar();
    const ini = FECHA.test(desde) ? await all(`SELECT l.cuenta_id, SUM(l.debe - l.haber) AS s FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id WHERE a.fecha < ? GROUP BY l.cuenta_id`, [desde]) : [];
    const cond = ['1=1']; const p = [];
    if (FECHA.test(desde)) { cond.push('a.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('a.fecha <= ?'); p.push(hasta); }
    const per = await all(`SELECT l.cuenta_id, SUM(l.debe) AS debe, SUM(l.haber) AS haber FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id WHERE ${cond.join(' AND ')} GROUP BY l.cuenta_id`, p);
    const mi = new Map(ini.map((x) => [x.cuenta_id, x.s])); const mp = new Map(per.map((x) => [x.cuenta_id, x]));
    const cuentas = await all(`SELECT * FROM con_cuentas ORDER BY codigo`);
    const filas = cuentas.map((c) => {
        const i = r2(mi.get(c.id) || 0), d = r2(mp.get(c.id)?.debe || 0), h = r2(mp.get(c.id)?.haber || 0);
        return { id: c.id, codigo: c.codigo, nombre: c.nombre, tipo: c.tipo, imputable: c.imputable, nivel: c.codigo.split('.').length, inicial: i, debe: d, haber: h, final: r2(i + d - h) };
    });
    // Los rubros suman a sus cuentas de abajo (por código)
    for (const f of filas) if (!f.imputable) {
        const hijas = filas.filter((x) => x.imputable && (x.codigo === f.codigo || x.codigo.startsWith(f.codigo + '.')));
        f.inicial = r2(hijas.reduce((s, x) => s + x.inicial, 0)); f.debe = r2(hijas.reduce((s, x) => s + x.debe, 0)); f.haber = r2(hijas.reduce((s, x) => s + x.haber, 0)); f.final = r2(hijas.reduce((s, x) => s + x.final, 0));
    }
    const hojas = filas.filter((f) => f.imputable);
    const visibles = filas.filter((f) => f.inicial || f.debe || f.haber || f.final);
    for (const f of visibles) { f.saldo_deudor = f.final > 0 ? f.final : 0; f.saldo_acreedor = f.final < 0 ? -f.final : 0; }
    return { filas: visibles, total_debe: r2(hojas.reduce((s, x) => s + x.debe, 0)), total_haber: r2(hojas.reduce((s, x) => s + x.haber, 0)),
        total_deudor: r2(hojas.reduce((s, x) => s + (x.final > 0 ? x.final : 0), 0)), total_acreedor: r2(hojas.reduce((s, x) => s + (x.final < 0 ? -x.final : 0), 0)) };
}

async function estadoResultados({ desde = '', hasta = '' } = {}) {
    const b = await sumasYSaldos({ desde, hasta });
    const hojas = b.filas.filter((f) => f.imputable && (f.tipo === 'ingreso' || f.tipo === 'egreso'));
    const ingresos = hojas.filter((f) => f.tipo === 'ingreso').map((f) => ({ ...f, importe: r2(f.haber - f.debe) }));
    const egresos = hojas.filter((f) => f.tipo === 'egreso').map((f) => ({ ...f, importe: r2(f.debe - f.haber) }));
    const ti = r2(ingresos.reduce((s, x) => s + x.importe, 0)), te = r2(egresos.reduce((s, x) => s + x.importe, 0));
    return { ingresos, egresos, total_ingresos: ti, total_egresos: te, resultado: r2(ti - te) };
}

// ── Libro IVA ──
async function libroIvaVentas(periodo) {
    if (!PERIODO.test(periodo || '')) throw fail(400, 'El período tiene que ser AAAA-MM.');
    const comp = await all(`SELECT * FROM fin_comprobantes WHERE estado = 'emitido' AND tipo <> 'X' AND substr(fecha, 1, 7) = ? ORDER BY fecha, id`, [periodo]);
    const alic = new Set(); const filas = [];
    for (const c of comp) {
        const s = NC_VENTA.includes(c.tipo) ? -1 : 1;
        const items = await all(`SELECT alicuota, SUM(neto) AS neto, SUM(iva) AS iva FROM fin_comprobante_items WHERE comprobante_id = ? GROUP BY alicuota`, [c.id]);
        const neto_por = {}, iva_por = {};
        for (const i of items) { alic.add(i.alicuota); neto_por[i.alicuota] = r2(s * i.neto); iva_por[i.alicuota] = r2(s * i.iva); }
        filas.push({ id: c.id, fecha: c.fecha, tipo: c.tipo, numero: nroVenta(c), cliente: c.cliente_nombre, cuit: c.cuit, condicion_iva: c.condicion_iva, cae: c.cae || '', neto_por, iva_por,
            neto: r2(s * c.neto), iva: r2(s * c.iva), no_gravado: r2(s * c.no_gravado), total: r2(s * c.total) });
    }
    const alicuotas = [...alic].sort((a, b) => a - b);
    const sum = (k) => r2(filas.reduce((t, f) => t + f[k], 0));
    return { periodo, alicuotas, filas, totales: { neto: sum('neto'), iva: sum('iva'), no_gravado: sum('no_gravado'), total: sum('total'),
        neto_por: Object.fromEntries(alicuotas.map((a) => [a, r2(filas.reduce((t, f) => t + (f.neto_por[a] || 0), 0))])), iva_por: Object.fromEntries(alicuotas.map((a) => [a, r2(filas.reduce((t, f) => t + (f.iva_por[a] || 0), 0))])) } };
}

async function libroIvaCompras(periodo) {
    if (!PERIODO.test(periodo || '')) throw fail(400, 'El período tiene que ser AAAA-MM.');
    const comp = await all(`SELECT * FROM fin_compras WHERE estado = 'emitido' AND substr(fecha_imputacion, 1, 7) = ? ORDER BY fecha_imputacion, id`, [periodo]);
    const alic = new Set(); const filas = [];
    for (const c of comp) {
        const s = NC_COMPRA.includes(c.tipo) ? -1 : 1;
        const items = await all(`SELECT alicuota, neto, iva FROM fin_compra_alicuotas WHERE compra_id = ?`, [c.id]);
        const neto_por = {}, iva_por = {};
        for (const i of items) { alic.add(i.alicuota); neto_por[i.alicuota] = r2(s * i.neto); iva_por[i.alicuota] = r2(s * i.iva); }
        filas.push({ id: c.id, fecha: c.fecha, tipo: c.tipo, numero: c.numero_texto, proveedor: c.proveedor_nombre, cuit: c.cuit, neto_por, iva_por, neto: r2(s * c.neto), iva: r2(s * c.iva), no_gravado: r2(s * c.no_gravado),
            perc_iva: r2(s * c.perc_iva), perc_iibb: r2(s * c.perc_iibb), otros_tributos: r2(s * c.otros_tributos), total: r2(s * c.total) });
    }
    const alicuotas = [...alic].sort((a, b) => a - b);
    const sum = (k) => r2(filas.reduce((t, f) => t + f[k], 0));
    return { periodo, alicuotas, filas, totales: { neto: sum('neto'), iva: sum('iva'), no_gravado: sum('no_gravado'), perc_iva: sum('perc_iva'), perc_iibb: sum('perc_iibb'), otros_tributos: sum('otros_tributos'), total: sum('total'),
        neto_por: Object.fromEntries(alicuotas.map((a) => [a, r2(filas.reduce((t, f) => t + (f.neto_por[a] || 0), 0))])), iva_por: Object.fromEntries(alicuotas.map((a) => [a, r2(filas.reduce((t, f) => t + (f.iva_por[a] || 0), 0))])) } };
}

async function posicionIva(periodo) {
    const v = await libroIvaVentas(periodo), c = await libroIvaCompras(periodo);
    const saldo = r2(v.totales.iva - c.totales.iva);
    return { periodo, debito_fiscal: v.totales.iva, credito_fiscal: c.totales.iva, saldo_tecnico: saldo, percepciones_iva: c.totales.perc_iva,
        a_pagar: saldo > 0 ? r2(Math.max(0, saldo - c.totales.perc_iva)) : 0, a_favor: saldo < 0 ? r2(-saldo + c.totales.perc_iva) : (c.totales.perc_iva > saldo ? r2(c.totales.perc_iva - saldo) : 0) };
}

module.exports = {
    ROLES, TIPOS_CUENTA, listarCuentas, crearCuenta, actualizarCuenta, cuentaPorRol,
    periodoCerrado, exigirPeriodoAbierto, listarPeriodos, cerrarPeriodo, reabrirPeriodo,
    armarLineas, insertarAsiento, crearAsientoManual, contraasentar, obtenerAsiento, sincronizar, estadoSincronizacion,
    diario, mayor, sumasYSaldos, estadoResultados, libroIvaVentas, libroIvaCompras, posicionIva, natural
};
