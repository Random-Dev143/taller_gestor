'use strict';
// ─── TESORERÍA: cajas, bancos, movimientos, arqueos, conciliación bancaria y cheques ───
// El saldo de una caja o un banco NO se guarda: es la suma de las líneas de los asientos de su cuenta contable. Así la caja siempre
// coincide con el libro mayor. Los movimientos propios de la tesorería (ingresos, egresos, transferencias) generan sus asientos solos.
const { run, all, get, withTransaction } = require('../../db/connection');
const conta = require('../contabilidad/contabilidad.service');
const finanzas = require('../finanzas/finanzas.service');

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const txt = (v) => (v === undefined || v === null ? '' : String(v).trim());
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status }, extra);
const nombreDe = (u) => u?.nombre_completo || u?.email || '';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const hoyAr = async () => (await get(`SELECT date('now', '-3 hours') AS d`)).d;

// ───────────────────────── Cajas y bancos ─────────────────────────

async function saldoDe(tesoreria, hasta) {
    const cond = ['l.cuenta_id = ?']; const p = [tesoreria.cuenta_id];
    if (FECHA.test(hasta || '')) { cond.push('a.fecha <= ?'); p.push(hasta); }
    return r2((await get(`SELECT COALESCE(SUM(l.debe - l.haber), 0) AS s FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id WHERE ${cond.join(' AND ')}`, p)).s);
}

async function listarTesorerias({ incluir_inactivas = false } = {}) {
    await conta.sincronizar();
    const filas = await all(`SELECT t.*, c.codigo AS cuenta_codigo FROM fin_tesorerias t JOIN con_cuentas c ON c.id = t.cuenta_id ${incluir_inactivas ? '' : 'WHERE t.activa = 1'} ORDER BY t.tipo, t.nombre`);
    for (const t of filas) t.saldo = await saldoDe(t);
    return filas;
}

async function obtenerTesoreria(id, soloActiva = true) {
    const t = await get(`SELECT * FROM fin_tesorerias WHERE id = ?`, [Number(id)]);
    if (!t || (soloActiva && !t.activa)) throw fail(404, 'La caja o el banco no existe o está inactivo.');
    return t;
}

// Cada caja o banco tiene su propia cuenta en el plan: 1.1.01.NN
async function crearTesoreria(d = {}) {
    const tipo = txt(d.tipo); const nombre = txt(d.nombre);
    if (!['caja', 'banco'].includes(tipo)) throw fail(400, 'El tipo tiene que ser caja o banco.');
    if (!nombre || nombre.length > 80) throw fail(400, 'Poné un nombre (hasta 80 caracteres).');
    if (await get(`SELECT 1 AS x FROM fin_tesorerias WHERE tipo = ? AND LOWER(nombre) = LOWER(?)`, [tipo, nombre])) throw fail(409, 'Ya existe una caja o banco con ese nombre.');
    const cbu = txt(d.cbu).replace(/\s/g, '');
    if (cbu && !/^\d{22}$/.test(cbu)) throw fail(400, 'El CBU tiene 22 números.');
    return withTransaction(async () => {
        const n = (await all(`SELECT codigo FROM con_cuentas WHERE codigo LIKE '1.1.01.%'`)).map((c) => parseInt(c.codigo.split('.')[3], 10) || 0);
        const codigo = `1.1.01.${String((n.length ? Math.max(...n) : 0) + 1).padStart(2, '0')}`;
        const c = await run(`INSERT INTO con_cuentas (codigo, nombre, tipo, imputable) VALUES (?, ?, 'activo', 1)`, [codigo, tipo === 'caja' ? `Caja ${nombre}` : `Banco ${nombre}`]);
        const r = await run(`INSERT INTO fin_tesorerias (tipo, nombre, banco, nro_cuenta, cbu, cuenta_id) VALUES (?, ?, ?, ?, ?, ?)`, [tipo, nombre, txt(d.banco), txt(d.nro_cuenta), cbu, c.lastID]);
        return get(`SELECT * FROM fin_tesorerias WHERE id = ?`, [r.lastID]);
    });
}

async function actualizarTesoreria(id, d = {}) {
    const t = await obtenerTesoreria(id, false);
    const nombre = d.nombre !== undefined ? txt(d.nombre) : t.nombre;
    if (!nombre || nombre.length > 80) throw fail(400, 'Poné un nombre (hasta 80 caracteres).');
    const activa = d.activa !== undefined ? (d.activa === true || d.activa === 1 || d.activa === '1' ? 1 : 0) : t.activa;
    if (!activa && t.activa) {
        await conta.sincronizar();
        if (Math.abs(await saldoDe(t)) > 0.004) throw fail(409, 'Tiene saldo: pasalo a otra caja o banco antes de desactivarla.');
    }
    const cbu = d.cbu !== undefined ? txt(d.cbu).replace(/\s/g, '') : t.cbu;
    if (cbu && !/^\d{22}$/.test(cbu)) throw fail(400, 'El CBU tiene 22 números.');
    await run(`UPDATE fin_tesorerias SET nombre = ?, banco = ?, nro_cuenta = ?, cbu = ?, activa = ? WHERE id = ?`,
        [nombre, d.banco !== undefined ? txt(d.banco) : t.banco, d.nro_cuenta !== undefined ? txt(d.nro_cuenta) : t.nro_cuenta, cbu, activa, id]);
    return obtenerTesoreria(id, false);
}

// ───────────────────────── Movimientos de caja y banco ─────────────────────────

async function crearMovimiento(d = {}, usuario) {
    const tipo = txt(d.tipo);
    if (!['ingreso', 'egreso', 'transferencia'].includes(tipo)) throw fail(400, 'El tipo tiene que ser ingreso, egreso o transferencia.');
    const t = await obtenerTesoreria(d.tesoreria_id);
    const importe = r2(Number(d.importe));
    if (!(importe > 0) || importe > 1e11) throw fail(400, 'El importe tiene que ser mayor a 0.');
    const concepto = txt(d.concepto);
    if (!concepto || concepto.length > 200) throw fail(400, 'Poné el concepto (hasta 200 caracteres).');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    await conta.exigirPeriodoAbierto(fecha);
    let destino = null, cuenta = null;
    if (tipo === 'transferencia') {
        destino = await obtenerTesoreria(d.tesoreria_destino_id);
        if (destino.id === t.id) throw fail(400, 'El origen y el destino tienen que ser distintos.');
    } else {
        cuenta = await get(`SELECT * FROM con_cuentas WHERE id = ?`, [Number(d.cuenta_id)]);
        if (!cuenta || !cuenta.imputable || !cuenta.activa) throw fail(400, 'Elegí la cuenta contable de contrapartida (gasto, ingreso, etc.).');
        if (await get(`SELECT 1 AS x FROM fin_tesorerias WHERE cuenta_id = ?`, [cuenta.id])) throw fail(400, 'Para mover plata entre cajas o bancos usá una transferencia.');
        if (['deudores', 'proveedores'].includes(cuenta.rol)) throw fail(400, 'Los cobros y pagos a clientes y proveedores se registran desde sus cuentas corrientes.');
    }
    // Una caja de efectivo no puede quedar en negativo
    if (t.tipo === 'caja' && (tipo === 'egreso' || tipo === 'transferencia')) {
        await conta.sincronizar();
        const s = await saldoDe(t, fecha);
        if (s < importe - 0.004) throw fail(409, `La caja «${t.nombre}» tiene $ ${s} al ${fecha}: no alcanza para sacar $ ${importe}.`);
    }
    const r = await run(`INSERT INTO fin_caja_movimientos (fecha, tipo, tesoreria_id, tesoreria_destino_id, cuenta_id, importe, concepto, referencia, creado_por) VALUES (?,?,?,?,?,?,?,?,?)`,
        [fecha, tipo, t.id, destino?.id || null, cuenta?.id || null, importe, concepto, txt(d.referencia).slice(0, 80), nombreDe(usuario)]);
    return get(`SELECT * FROM fin_caja_movimientos WHERE id = ?`, [r.lastID]);
}

async function listarMovimientos({ tesoreria_id = '', desde = '', hasta = '', limite = 200 } = {}) {
    const cond = ['1=1']; const p = [];
    if (tesoreria_id) { cond.push('(m.tesoreria_id = ? OR m.tesoreria_destino_id = ?)'); p.push(Number(tesoreria_id), Number(tesoreria_id)); }
    if (FECHA.test(desde)) { cond.push('m.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('m.fecha <= ?'); p.push(hasta); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 200, 1), 1000);
    return all(`SELECT m.*, t.nombre AS tesoreria, d.nombre AS destino, c.codigo AS cuenta_codigo, c.nombre AS cuenta FROM fin_caja_movimientos m JOIN fin_tesorerias t ON t.id = m.tesoreria_id
        LEFT JOIN fin_tesorerias d ON d.id = m.tesoreria_destino_id LEFT JOIN con_cuentas c ON c.id = m.cuenta_id WHERE ${cond.join(' AND ')} ORDER BY m.fecha DESC, m.id DESC LIMIT ${lim}`, p);
}

async function anularMovimiento(id, d = {}, usuario) {
    const m = await get(`SELECT * FROM fin_caja_movimientos WHERE id = ?`, [id]);
    if (!m) throw fail(404, 'No existe ese movimiento.');
    if (m.estado === 'anulado') throw fail(409, 'Ya está anulado.');
    const motivo = txt(d.motivo);
    if (!motivo) throw fail(400, 'Anular un movimiento necesita el motivo.');
    await conta.exigirPeriodoAbierto(m.fecha);
    if (await get(`SELECT 1 AS x FROM fin_extractos e JOIN con_asiento_lineas l ON l.id = e.linea_id JOIN con_asientos a ON a.id = l.asiento_id WHERE a.origen = 'mov' AND a.origen_ref = ? LIMIT 1`, [id])) throw fail(409, 'Está conciliado con el extracto del banco: primero desconcilialo.');
    await run(`UPDATE fin_caja_movimientos SET estado = 'anulado', anulado_por = ?, anulado_en = CURRENT_TIMESTAMP, anulado_motivo = ? WHERE id = ?`, [nombreDe(usuario), motivo, id]);
    return get(`SELECT * FROM fin_caja_movimientos WHERE id = ?`, [id]);
}

// ───────────────────────── Arqueos de caja ─────────────────────────

async function crearArqueo(d = {}, usuario) {
    const t = await obtenerTesoreria(d.tesoreria_id);
    if (t.tipo !== 'caja') throw fail(400, 'El arqueo es de cajas de efectivo. Los bancos se concilian con el extracto.');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    if (fecha > await hoyAr()) throw fail(400, 'No se puede hacer un arqueo con fecha futura.');
    const contado = r2(Number(d.contado));
    if (!Number.isFinite(contado) || contado < 0 || contado > 1e11) throw fail(400, 'Cargá cuánto efectivo contaste.');
    await conta.exigirPeriodoAbierto(fecha);
    await conta.sincronizar();
    const sistema = await saldoDe(t, fecha);
    const dif = r2(contado - sistema);
    let detalle = '';
    if (d.detalle !== undefined) { try { detalle = JSON.stringify(d.detalle).slice(0, 2000); } catch { detalle = ''; } }
    return withTransaction(async () => {
        let movId = null;
        if (d.ajustar === true && Math.abs(dif) > 0.004) {
            const cuenta = await conta.cuentaPorRol('diferencias_caja');
            const m = await run(`INSERT INTO fin_caja_movimientos (fecha, tipo, tesoreria_id, cuenta_id, importe, concepto, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [fecha, dif < 0 ? 'egreso' : 'ingreso', t.id, cuenta.id, Math.abs(dif), `Ajuste por arqueo ${dif < 0 ? '(faltante)' : '(sobrante)'}`, nombreDe(usuario)]);
            movId = m.lastID;
        }
        const r = await run(`INSERT INTO fin_arqueos (tesoreria_id, fecha, saldo_sistema, contado, diferencia, detalle, observaciones, movimiento_id, creado_por) VALUES (?,?,?,?,?,?,?,?,?)`,
            [t.id, fecha, sistema, contado, dif, detalle, txt(d.observaciones), movId, nombreDe(usuario)]);
        return get(`SELECT a.*, t.nombre AS tesoreria FROM fin_arqueos a JOIN fin_tesorerias t ON t.id = a.tesoreria_id WHERE a.id = ?`, [r.lastID]);
    });
}

async function listarArqueos({ tesoreria_id = '', desde = '', hasta = '', limite = 100 } = {}) {
    const cond = ['1=1']; const p = [];
    if (tesoreria_id) { cond.push('a.tesoreria_id = ?'); p.push(Number(tesoreria_id)); }
    if (FECHA.test(desde)) { cond.push('a.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('a.fecha <= ?'); p.push(hasta); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 100, 1), 1000);
    return all(`SELECT a.*, t.nombre AS tesoreria FROM fin_arqueos a JOIN fin_tesorerias t ON t.id = a.tesoreria_id WHERE ${cond.join(' AND ')} ORDER BY a.fecha DESC, a.id DESC LIMIT ${lim}`, p);
}

// ───────────────────────── Conciliación bancaria ─────────────────────────

async function importarExtracto(tesoreriaId, filas = []) {
    const t = await obtenerTesoreria(tesoreriaId);
    if (t.tipo !== 'banco') throw fail(400, 'El extracto es de una cuenta bancaria.');
    if (!Array.isArray(filas) || !filas.length) throw fail(400, 'No hay movimientos para importar.');
    if (filas.length > 5000) throw fail(400, 'Demasiados movimientos de una vez (máximo 5000).');
    let nuevos = 0, repetidos = 0;
    await withTransaction(async () => {
        for (const [i, f] of filas.entries()) {
            const fecha = txt(f.fecha); const importe = r2(Number(f.importe));
            if (!FECHA.test(fecha)) throw fail(400, `La fila ${i + 1} no tiene una fecha válida (AAAA-MM-DD).`);
            if (!Number.isFinite(importe) || importe === 0) throw fail(400, `La fila ${i + 1} no tiene un importe válido.`);
            const desc = txt(f.descripcion).slice(0, 200), ref = txt(f.referencia).slice(0, 80);
            // Se considera repetida si ya hay tantas filas iguales como las que trae esta importación hasta acá
            const yaEnLote = filas.slice(0, i).filter((g) => txt(g.fecha) === fecha && r2(Number(g.importe)) === importe && txt(g.descripcion).slice(0, 200) === desc && txt(g.referencia).slice(0, 80) === ref).length;
            const enBase = (await get(`SELECT COUNT(*) AS n FROM fin_extractos WHERE tesoreria_id = ? AND fecha = ? AND importe = ? AND descripcion = ? AND referencia = ?`, [t.id, fecha, importe, desc, ref])).n;
            if (enBase > yaEnLote) { repetidos++; continue; }
            await run(`INSERT INTO fin_extractos (tesoreria_id, fecha, descripcion, referencia, importe) VALUES (?,?,?,?,?)`, [t.id, fecha, desc, ref, importe]); nuevos++;
        }
    });
    return { nuevos, repetidos };
}

async function listarExtracto({ tesoreria_id, estado = '', desde = '', hasta = '', limite = 500 } = {}) {
    const t = await obtenerTesoreria(tesoreria_id);
    const cond = ['e.tesoreria_id = ?']; const p = [t.id];
    if (estado === 'pendiente') cond.push('e.linea_id IS NULL'); else if (estado === 'conciliado') cond.push('e.linea_id IS NOT NULL');
    if (FECHA.test(desde)) { cond.push('e.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('e.fecha <= ?'); p.push(hasta); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 500, 1), 5000);
    return all(`SELECT e.*, a.numero AS asiento_numero, a.descripcion AS asiento_descripcion FROM fin_extractos e LEFT JOIN con_asiento_lineas l ON l.id = e.linea_id LEFT JOIN con_asientos a ON a.id = l.asiento_id
        WHERE ${cond.join(' AND ')} ORDER BY e.fecha, e.id LIMIT ${lim}`, p);
}

// Líneas del libro (asientos) de esa cuenta bancaria que todavía no se vincularon a ningún renglón del extracto
async function lineasLibroPendientes(t, { desde = '', hasta = '' } = {}) {
    const cond = ['l.cuenta_id = ?', 'NOT EXISTS (SELECT 1 FROM fin_extractos e WHERE e.linea_id = l.id)']; const p = [t.cuenta_id];
    if (FECHA.test(desde)) { cond.push('a.fecha >= ?'); p.push(desde); }
    if (FECHA.test(hasta)) { cond.push('a.fecha <= ?'); p.push(hasta); }
    return all(`SELECT l.id AS linea_id, a.id AS asiento_id, a.numero, a.fecha, a.descripcion, (l.debe - l.haber) AS importe FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id WHERE ${cond.join(' AND ')} ORDER BY a.fecha, a.numero`, p);
}

async function candidatos(extractoId) {
    const e = await get(`SELECT * FROM fin_extractos WHERE id = ?`, [extractoId]);
    if (!e) throw fail(404, 'No existe ese renglón del extracto.');
    const t = await obtenerTesoreria(e.tesoreria_id, false);
    await conta.sincronizar();
    const lineas = await lineasLibroPendientes(t);
    const dias = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);
    return lineas.filter((l) => Math.abs(l.importe - e.importe) < 0.005).map((l) => ({ ...l, dias: dias(l.fecha, e.fecha) })).sort((a, b) => a.dias - b.dias).slice(0, 20);
}

async function conciliar(extractoId, lineaId, usuario) {
    const e = await get(`SELECT * FROM fin_extractos WHERE id = ?`, [extractoId]);
    if (!e) throw fail(404, 'No existe ese renglón del extracto.');
    if (e.linea_id) throw fail(409, 'Ese renglón ya está conciliado.');
    const t = await obtenerTesoreria(e.tesoreria_id, false);
    const l = await get(`SELECT l.*, a.fecha FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id WHERE l.id = ?`, [Number(lineaId)]);
    if (!l || l.cuenta_id !== t.cuenta_id) throw fail(400, 'Ese asiento no es de esta cuenta bancaria.');
    if (Math.abs((l.debe - l.haber) - e.importe) > 0.005) throw fail(400, 'Los importes no coinciden.');
    if (await get(`SELECT 1 AS x FROM fin_extractos WHERE linea_id = ?`, [l.id])) throw fail(409, 'Ese asiento ya está conciliado con otro renglón.');
    await run(`UPDATE fin_extractos SET linea_id = ?, conciliado_por = ?, conciliado_en = CURRENT_TIMESTAMP WHERE id = ?`, [l.id, nombreDe(usuario), extractoId]);
    return get(`SELECT * FROM fin_extractos WHERE id = ?`, [extractoId]);
}

async function desconciliar(extractoId) {
    const e = await get(`SELECT * FROM fin_extractos WHERE id = ?`, [extractoId]);
    if (!e) throw fail(404, 'No existe ese renglón del extracto.');
    await run(`UPDATE fin_extractos SET linea_id = NULL, conciliado_por = NULL, conciliado_en = NULL WHERE id = ?`, [extractoId]);
    return get(`SELECT * FROM fin_extractos WHERE id = ?`, [extractoId]);
}

// Concilia solo los renglones que tienen UN único asiento posible (mismo importe, hasta `dias` de diferencia)
async function autoConciliar(tesoreriaId, { dias = 3 } = {}, usuario) {
    const t = await obtenerTesoreria(tesoreriaId);
    await conta.sincronizar();
    const pend = await all(`SELECT * FROM fin_extractos WHERE tesoreria_id = ? AND linea_id IS NULL ORDER BY fecha, id`, [t.id]);
    const libro = await lineasLibroPendientes(t);
    const usadas = new Set(); let hechos = 0;
    const d = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);
    for (const e of pend) {
        const c = libro.filter((l) => !usadas.has(l.linea_id) && Math.abs(l.importe - e.importe) < 0.005 && d(l.fecha, e.fecha) <= dias);
        const otros = pend.filter((x) => x.id !== e.id && !x.linea_id && Math.abs(x.importe - e.importe) < 0.005 && d(x.fecha, e.fecha) <= dias * 2).length;
        if (c.length === 1 && otros === 0) { await conciliar(e.id, c[0].linea_id, usuario); usadas.add(c[0].linea_id); hechos++; }
    }
    return { conciliados: hechos, pendientes: pend.length - hechos };
}

// Para lo que el banco cobró o pagó y todavía no está en los libros (comisiones, intereses, impuestos): se registra y se concilia de una vez.
async function crearMovimientoDesdeExtracto(extractoId, d = {}, usuario) {
    const e = await get(`SELECT * FROM fin_extractos WHERE id = ?`, [extractoId]);
    if (!e) throw fail(404, 'No existe ese renglón del extracto.');
    if (e.linea_id) throw fail(409, 'Ese renglón ya está conciliado.');
    const m = await crearMovimiento({ tipo: e.importe > 0 ? 'ingreso' : 'egreso', fecha: e.fecha, tesoreria_id: e.tesoreria_id, cuenta_id: d.cuenta_id, importe: Math.abs(e.importe), concepto: txt(d.concepto) || e.descripcion || 'Movimiento bancario', referencia: e.referencia }, usuario);
    await conta.sincronizar();
    const linea = await get(`SELECT l.id FROM con_asiento_lineas l JOIN con_asientos a ON a.id = l.asiento_id JOIN fin_tesorerias t ON t.cuenta_id = l.cuenta_id WHERE a.origen = 'mov' AND a.origen_ref = ? AND t.id = ? AND a.contra_de IS NULL`, [m.id, e.tesoreria_id]);
    if (!linea) throw fail(500, 'No se pudo contabilizar el movimiento.');
    await conciliar(extractoId, linea.id, usuario);
    return get(`SELECT * FROM fin_extractos WHERE id = ?`, [extractoId]);
}

async function resumenConciliacion(tesoreriaId, { hasta = '', saldo_banco } = {}) {
    const t = await obtenerTesoreria(tesoreriaId, false);
    await conta.sincronizar();
    const h = FECHA.test(hasta) ? hasta : await hoyAr();
    const libros = await lineasLibroPendientes(t, { hasta: h });
    const extractos = (await all(`SELECT * FROM fin_extractos WHERE tesoreria_id = ? AND linea_id IS NULL AND fecha <= ? ORDER BY fecha, id`, [t.id, h]));
    const saldoLibros = await saldoDe(t, h);
    const libroPend = r2(libros.reduce((s, x) => s + x.importe, 0)), extPend = r2(extractos.reduce((s, x) => s + x.importe, 0));
    // saldo del banco esperado si todo lo pendiente se conciliara: libros − (lo que el banco todavía no refleja) + (lo que el banco tiene y los libros no)
    const esperado = r2(saldoLibros - libroPend + extPend);
    const out = { hasta: h, saldo_libros: saldoLibros, pendientes_libro: libros, pendientes_extracto: extractos, total_pendiente_libro: libroPend, total_pendiente_extracto: extPend, saldo_banco_esperado: esperado };
    if (saldo_banco !== undefined && saldo_banco !== '' && Number.isFinite(Number(saldo_banco))) { out.saldo_banco = r2(Number(saldo_banco)); out.diferencia = r2(out.saldo_banco - esperado); }
    return out;
}

// ───────────────────────── Cheques ─────────────────────────

async function listarCheques({ tipo = '', estado = '', q = '', hasta = '', limite = 300 } = {}) {
    const cond = ['1=1']; const p = [];
    if (tipo) { cond.push('c.tipo = ?'); p.push(tipo); }
    if (estado) { cond.push('c.estado = ?'); p.push(estado); }
    if (FECHA.test(hasta)) { cond.push('c.fecha_pago <= ?'); p.push(hasta); }
    const t = txt(q).toLowerCase();
    if (t) { cond.push(`(LOWER(c.numero) LIKE ? OR LOWER(c.banco) LIKE ? OR LOWER(c.librador) LIKE ?)`); p.push(`%${t}%`, `%${t}%`, `%${t}%`); }
    const lim = Math.min(Math.max(parseInt(limite, 10) || 300, 1), 2000);
    return all(`SELECT c.*, t.nombre AS tesoreria FROM fin_cheques c LEFT JOIN fin_tesorerias t ON t.id = c.tesoreria_id WHERE ${cond.join(' AND ')} ORDER BY c.fecha_pago, c.id LIMIT ${lim}`, p);
}

async function obtenerCheque(id) {
    const c = await get(`SELECT * FROM fin_cheques WHERE id = ?`, [Number(id)]);
    if (!c) throw fail(404, 'No existe ese cheque.');
    return c;
}

async function depositarCheque(id, d = {}) {
    const c = await obtenerCheque(id);
    if (c.tipo !== 'recibido' || c.estado !== 'cartera') throw fail(409, 'Solo se deposita un cheque recibido que esté en cartera.');
    const t = await obtenerTesoreria(d.tesoreria_id);
    if (t.tipo !== 'banco') throw fail(400, 'Un cheque se deposita en una cuenta bancaria.');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    await conta.exigirPeriodoAbierto(fecha);
    await run(`UPDATE fin_cheques SET estado = 'depositado', tesoreria_id = ?, fecha_estado = ? WHERE id = ?`, [t.id, fecha, id]);
    return obtenerCheque(id);
}

async function debitarCheque(id, d = {}) {
    const c = await obtenerCheque(id);
    if (c.tipo !== 'emitido' || c.estado !== 'pendiente') throw fail(409, 'Solo se debita un cheque propio pendiente.');
    const fecha = txt(d.fecha) || await hoyAr();
    if (!FECHA.test(fecha)) throw fail(400, 'La fecha tiene que ser AAAA-MM-DD.');
    await conta.exigirPeriodoAbierto(fecha);
    await run(`UPDATE fin_cheques SET estado = 'debitado', fecha_estado = ? WHERE id = ?`, [fecha, id]);
    return obtenerCheque(id);
}

// Un cheque recibido que rebota: se anula la cobranza (la deuda del cliente vuelve) y el cheque queda como rechazado.
async function rechazarCheque(id, d = {}, usuario) {
    const c = await obtenerCheque(id);
    if (c.tipo !== 'recibido' || !['cartera', 'depositado'].includes(c.estado)) throw fail(409, 'Solo se puede rechazar un cheque recibido que esté en cartera o depositado.');
    const motivo = txt(d.motivo);
    if (!motivo) throw fail(400, 'Rechazar un cheque necesita el motivo.');
    const fecha = txt(d.fecha) || await hoyAr();
    await conta.exigirPeriodoAbierto(fecha);
    await withTransaction(async () => {
        await run(`UPDATE fin_cheques SET estado = 'rechazado', fecha_estado = ?, observaciones = ? WHERE id = ?`, [fecha, motivo, id]);
    });
    if (c.cobranza_id) await finanzas.anularCobranza(c.cobranza_id, { motivo: `Cheque ${c.banco} ${c.numero} rechazado: ${motivo}`, _cheque_ya_rechazado: true }, usuario);
    return obtenerCheque(id);
}

async function resumenCheques() {
    const hoy = await hoyAr();
    const en7 = (await get(`SELECT date(?, '7 days') AS d`, [hoy])).d;
    const s = (sql, p = []) => get(sql, p);
    const cartera = await s(`SELECT COUNT(*) AS n, COALESCE(SUM(importe), 0) AS t FROM fin_cheques WHERE tipo = 'recibido' AND estado = 'cartera'`);
    const cobrables = await s(`SELECT COUNT(*) AS n, COALESCE(SUM(importe), 0) AS t FROM fin_cheques WHERE tipo = 'recibido' AND estado = 'cartera' AND COALESCE(fecha_pago, fecha_emision, ?) <= ?`, [hoy, hoy]);
    const emitidos = await s(`SELECT COUNT(*) AS n, COALESCE(SUM(importe), 0) AS t FROM fin_cheques WHERE tipo = 'emitido' AND estado = 'pendiente'`);
    const vencen = await s(`SELECT COUNT(*) AS n, COALESCE(SUM(importe), 0) AS t FROM fin_cheques WHERE tipo = 'emitido' AND estado = 'pendiente' AND fecha_pago <= ?`, [en7]);
    return { cartera: { cantidad: cartera.n, importe: r2(cartera.t) }, cobrables: { cantidad: cobrables.n, importe: r2(cobrables.t) }, emitidos_pendientes: { cantidad: emitidos.n, importe: r2(emitidos.t) }, emitidos_vencen_7d: { cantidad: vencen.n, importe: r2(vencen.t) } };
}

module.exports = {
    saldoDe, listarTesorerias, obtenerTesoreria, crearTesoreria, actualizarTesoreria,
    crearMovimiento, listarMovimientos, anularMovimiento, crearArqueo, listarArqueos,
    importarExtracto, listarExtracto, candidatos, conciliar, desconciliar, autoConciliar, crearMovimientoDesdeExtracto, resumenConciliacion,
    listarCheques, obtenerCheque, depositarCheque, debitarCheque, rechazarCheque, resumenCheques
};
