'use strict';
// ─── LEGAJO DIGITAL: DOCUMENTOS (PDF) DE LA OT ─────────────────────
// Los archivos viven en la carpeta configurada (configuracion.carpeta_documentos),
// ordenados por OT: <carpeta>/OT-<ot>/<Subcarpeta del tipo>/<tipo>_v<n>_<fecha>.<pdf|jpg>. En la base solo va la
// ruta RELATIVA, para poder mover la carpeta sin romper nada. Nunca se borra un archivo:
// la baja es lógica y queda quién, cuándo y por qué.

const fs = require('fs');
const path = require('path');
const { run, all, get } = require('../../config/database');
const { validarCarpeta, rutaLibre } = require('../../services/carpeta-informes');

const TIPOS = ['presupuesto', 'ot', 'oc', 'fa', 'foto', 'informe', 'otro'];
// Cada OT tiene su carpeta con una subcarpeta por tipo de documento del legajo.
const SUBCARPETAS = { presupuesto: 'Presupuesto', ot: 'OT', oc: 'OC', fa: 'FA', foto: 'Fotos', informe: 'Informes', otro: 'Otros' };
const nombreCarpetaOt = (ot) => `OT-${String(ot).replace(/[^A-Za-z0-9_-]/g, '_')}`;

// Tipo de archivo según su contenido real (no la extensión): pdf, jpg, png o webp.
function tipoDeArchivo(buf) {
    if (!buf || buf.length < 12) return null;
    if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { ext: 'pdf', mime: 'application/pdf' };
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return { ext: 'jpg', mime: 'image/jpeg' };
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return { ext: 'png', mime: 'image/png' };
    if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
    return null;
}
const MIME_POR_EXT = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// Crea la carpeta de la OT con sus subcarpetas. Es un extra: si la carpeta de documentos no está
// configurada o no se puede escribir, no debe impedir crear la OT (las carpetas se crean al subir el primer archivo).
async function prepararCarpetaOt(ot) {
    try {
        const base = await carpetaBase();
        for (const sub of Object.values(SUBCARPETAS)) fs.mkdirSync(path.join(base, nombreCarpetaOt(ot), sub), { recursive: true });
        return true;
    } catch (_) { return false; }
}
const ESTADOS_PRESUPUESTO = ['pendiente', 'aprobado', 'aprobado_parcial', 'rechazado'];

const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => (v === undefined || v === null) ? '' : String(v).trim();
const pad = (n) => String(n).padStart(2, '0');
const nombreUsuario = (u) => (u && (u.nombre_completo || u.email)) || '';

async function carpetaBase() {
    const c = await get(`SELECT carpeta_documentos FROM configuracion WHERE id = 1`);
    const carpeta = c && c.carpeta_documentos;
    if (!carpeta || !carpeta.trim()) throw fail(409, 'Falta configurar la carpeta de documentos (Configuración).');
    try { return validarCarpeta(carpeta); }
    catch (e) { throw fail(409, `La carpeta de documentos no está disponible: ${e.message}`); }
}

function montoValido(v) {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw fail(400, 'El monto del presupuesto no es válido.');
    return n;
}

async function listar(ot, { incluirBorrados = false } = {}) {
    return all(`SELECT * FROM ot_documentos WHERE ot = ? ${incluirBorrados ? '' : 'AND borrado_en IS NULL'} ORDER BY subido_en, id`, [ot]);
}

// Documentos cargados en un turno que todavía no tiene OT. Al generar la OT pasan a ella.
async function listarDeTurno(turnoId, { incluirBorrados = false } = {}) {
    const t = await get(`SELECT id, ot FROM turnos WHERE id = ?`, [turnoId]);
    if (!t) throw fail(404, 'Turno no encontrado.');
    return all(`SELECT * FROM ot_documentos WHERE (turno_id = ? OR (? IS NOT NULL AND ot = ?)) ${incluirBorrados ? '' : 'AND borrado_en IS NULL'} ORDER BY subido_en, id`, [turnoId, t.ot, t.ot]);
}

async function subirATurno(turnoId, archivo, datos, usuario) {
    const t = await get(`SELECT id, ot, estado FROM turnos WHERE id = ?`, [turnoId]);
    if (!t) throw fail(404, 'Turno no encontrado.');
    if (t.ot) return subir(t.ot, archivo, datos, usuario);   // el turno ya tiene OT: va directo a la OT
    if (t.estado === 'cancelado') throw fail(409, 'El turno está cancelado.');
    return guardar({ turnoId }, archivo, datos, usuario);
}

async function subir(ot, archivo, datos, usuario) {
    return guardar({ ot }, archivo, datos, usuario);
}

// `dueno` = { ot } o { turnoId }. Mismo trato para ambos: versión, revisión y archivo en la carpeta configurada.
async function guardar(dueno, archivo, datos, usuario) {
    const ot = dueno.ot, turnoId = dueno.turnoId ?? null;
    const duenoSql = ot ? 'ot = ?' : 'turno_id = ? AND ot IS NULL';
    const duenoVal = ot ?? turnoId;
    const tipo = txt(datos.tipo) || 'presupuesto';
    if (!TIPOS.includes(tipo)) throw fail(400, 'Tipo de documento inválido.');
    const esFoto = tipo === 'foto';
    if (!archivo || !archivo.buffer) throw fail(400, esFoto ? 'Adjuntá una foto.' : 'Adjuntá un archivo PDF.');
    // Se verifica el contenido real y no solo la extensión: un PDF empieza con "%PDF"; las fotos son JPG, PNG o WebP.
    const formato = tipoDeArchivo(archivo.buffer);
    if (esFoto) {
        if (!formato || formato.ext === 'pdf') throw fail(400, 'La foto debe ser JPG, PNG o WebP.');
        if (!ot) throw fail(400, 'Las fotos se cargan en una OT.');
    } else if (!formato || formato.ext !== 'pdf') throw fail(400, 'El archivo no es un PDF válido.');
    if (ot && !(await get(`SELECT 1 AS x FROM ordenes WHERE ot = ?`, [ot]))) throw fail(404, 'OT no encontrada.');
    const esRevision = datos.es_revision === true || datos.es_revision === 'true' || datos.es_revision === '1' || datos.es_revision === 1;
    const monto = tipo === 'presupuesto' ? montoValido(datos.monto) : null;

    const existentes = (await get(`SELECT COUNT(*) AS n FROM ot_documentos WHERE ${duenoSql} AND tipo = ? AND borrado_en IS NULL`, [duenoVal, tipo])).n;
    if (tipo === 'presupuesto' && existentes > 0 && !esRevision) {
        throw fail(409, `${ot ? 'Esta OT' : 'Este turno'} ya tiene un presupuesto. Si es una ampliación o nueva versión, marcalo como tal.`);
    }
    const version = (await get(`SELECT COALESCE(MAX(version), 0) + 1 AS v FROM ot_documentos WHERE ${duenoSql} AND tipo = ?`, [duenoVal, tipo])).v;

    const base = await carpetaBase();
    const dir = ot ? path.join(base, nombreCarpetaOt(ot), SUBCARPETAS[tipo]) : path.join(base, `TURNO-${turnoId}`);
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const sello = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const destino = rutaLibre(dir, `${tipo}_v${version}_${sello}.${formato.ext}`);
    fs.writeFileSync(destino, archivo.buffer);
    const rutaRelativa = path.relative(base, destino).split(path.sep).join('/');

    try {
        const r = await run(
            `INSERT INTO ot_documentos (ot, turno_id, tipo, version, es_revision, revision_motivo, nombre_original, ruta_relativa, tamano, monto, estado_presupuesto, subido_por, nota)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [ot ?? null, turnoId, tipo, version, esRevision ? 1 : 0, esRevision ? txt(datos.revision_motivo) : '',
             txt(archivo.originalname).slice(0, 200), rutaRelativa, archivo.buffer.length, monto,
             tipo === 'presupuesto' ? 'pendiente' : null, nombreUsuario(usuario), txt(datos.nota).slice(0, 300)]);
        return { status: 'Documento subido', id: r.lastID, version };
    } catch (e) {
        try { fs.unlinkSync(destino); } catch (_) { /* nada que limpiar */ }
        throw e;
    }
}

// El asesor registra cómo respondió el cliente al presupuesto y por cuánto.
async function actualizarPresupuesto(id, datos, usuario) {
    const doc = await get(`SELECT * FROM ot_documentos WHERE id = ?`, [id]);
    if (!doc || doc.borrado_en) throw fail(404, 'Documento no encontrado.');
    if (doc.tipo !== 'presupuesto') throw fail(400, 'Solo los presupuestos tienen estado y monto.');

    const estado = datos.estado_presupuesto !== undefined ? txt(datos.estado_presupuesto) : doc.estado_presupuesto;
    if (!ESTADOS_PRESUPUESTO.includes(estado)) throw fail(400, 'Estado de presupuesto inválido.');
    const monto = datos.monto !== undefined ? montoValido(datos.monto) : doc.monto;
    const motivo = datos.revision_motivo !== undefined && doc.es_revision ? txt(datos.revision_motivo) : doc.revision_motivo;

    await run(`UPDATE ot_documentos SET estado_presupuesto = ?, monto = ?, revision_motivo = ?, estado_actualizado_en = CURRENT_TIMESTAMP WHERE id = ?`,
        [estado, monto, motivo, id]);
    return { status: 'Presupuesto actualizado', id, estado_presupuesto: estado, monto };
}

async function borrar(id, motivo, usuario) {
    if (txt(motivo).length < 3) throw fail(400, 'Indicá la causa por la que se da de baja el documento.');
    const doc = await get(`SELECT id, borrado_en FROM ot_documentos WHERE id = ?`, [id]);
    if (!doc) throw fail(404, 'Documento no encontrado.');
    if (doc.borrado_en) throw fail(409, 'El documento ya fue dado de baja.');
    await run(`UPDATE ot_documentos SET borrado_en = CURRENT_TIMESTAMP, borrado_por = ?, borrado_motivo = ? WHERE id = ?`,
        [nombreUsuario(usuario), txt(motivo), id]);
    return { status: 'Documento dado de baja', id };
}

// Ruta absoluta del archivo, verificando que no se salga de la carpeta configurada.
async function rutaArchivo(id) {
    const doc = await get(`SELECT * FROM ot_documentos WHERE id = ?`, [id]);
    if (!doc || doc.borrado_en) throw fail(404, 'Documento no encontrado.');
    const base = await carpetaBase();
    const abs = path.resolve(base, doc.ruta_relativa);
    if (abs !== base && !abs.startsWith(base + path.sep)) throw fail(400, 'Ruta de archivo inválida.');
    if (!fs.existsSync(abs)) throw fail(404, 'El archivo no está en la carpeta de documentos (¿se movió o se borró?).');
    const ext = path.extname(abs).slice(1).toLowerCase();
    return { abs, nombre: doc.nombre_original || `${doc.tipo}_v${doc.version}.${ext || 'pdf'}`, mime: MIME_POR_EXT[ext] || 'application/octet-stream', tipo: doc.tipo };
}

// Legajo completo para descargar: todos los documentos de una OT (o de todas las OT de una unidad) en un .zip,
// con una carpeta por OT y un LEEME.txt con lo incluido y lo que no se encontró en la carpeta.
const limpiarNombre = (s) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim() || 'archivo';
async function zipDeLegajo({ ot = null, patente = null, soloFotos = false }) {
    const { crearZip } = require('../../utils/zip');
    const filas = ot
        ? await all(`SELECT d.*, d.ot AS ot_doc FROM ot_documentos d WHERE d.ot = ? AND d.borrado_en IS NULL ORDER BY d.subido_en, d.id`, [ot])
        : await all(`SELECT d.*, d.ot AS ot_doc FROM ot_documentos d JOIN ordenes o ON o.ot = d.ot WHERE o.patente = ? AND d.borrado_en IS NULL ORDER BY d.ot, d.subido_en, d.id`, [patente]);
    const base = await carpetaBase();
    const entradas = [], incluidos = [], faltan = [], usados = new Set();
    for (const d of filas) {
        if (soloFotos && d.tipo !== 'foto') continue;
        const abs = path.resolve(base, d.ruta_relativa || '');
        const ext = path.extname(d.nombre_original || abs) || '.pdf';
        const original = limpiarNombre(d.nombre_original || `${d.tipo}_v${d.version}${ext}`);
        let nombre = `${ot ? '' : `OT ${limpiarNombre(d.ot_doc)}/`}${limpiarNombre(d.tipo)}_${original}`;
        for (let n = 2; usados.has(nombre.toLowerCase()); n++) nombre = nombre.replace(/(\.[^./]*)?$/, `_${n}$1`);
        usados.add(nombre.toLowerCase());
        if ((abs !== base && !abs.startsWith(base + path.sep)) || !fs.existsSync(abs)) { faltan.push(`OT ${d.ot_doc} · ${d.tipo} · ${d.nombre_original || d.ruta_relativa}`); continue; }
        entradas.push({ nombre, datos: fs.readFileSync(abs), fecha: new Date(d.subido_en ? String(d.subido_en).replace(' ', 'T') + 'Z' : Date.now()) });
        incluidos.push(`${nombre}  (OT ${d.ot_doc}, subido ${d.subido_en || ''})`);
    }
    if (!entradas.length && !faltan.length) throw fail(404, 'Todavía no hay documentos en este legajo.');
    const leeme = [`Legajo ${ot ? `de la OT ${ot}` : `de la unidad ${patente}`}`, `Generado: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (UTC)`, '', `Incluidos (${incluidos.length}):`, ...incluidos.map(x => `  - ${x}`),
        ...(faltan.length ? ['', `No se encontraron en la carpeta de documentos (${faltan.length}):`, ...faltan.map(x => `  - ${x}`)] : [])].join('\r\n');
    entradas.push({ nombre: 'LEEME.txt', datos: Buffer.from(leeme, 'utf8') });
    return { zip: crearZip(entradas), nombre: ot ? `legajo-OT-${limpiarNombre(ot)}.zip` : `legajo-${limpiarNombre(patente)}.zip` };
}

// ─── Regenerar los documentos del sistema (OT de ingreso, orden de cierre, anexo de garantía) ───
// Los PDF los arma la pantalla (con los datos actuales de la OT) y llegan acá. Los que ya estaban en la carpeta se dan de baja y se
// borra su archivo, salvo los que tienen la firma del cliente: esos no se tocan y el nuevo lleva otro nombre.
const GENERADOS = {
    ingreso: { re: /(- ingreso\.pdf$|apertura)/i, nombre: (ot) => `OT ${ot} - ingreso.pdf` },
    cierre: { re: /^Orden de cierre/i, nombre: (ot) => `Orden de cierre - OT ${ot}.pdf` },
    garantia: { re: /^Anexo de garantia/i, nombre: (ot) => `Anexo de garantia - OT ${ot}.pdf` }
};
const fechaAR = () => {
    const p = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    const g = (t) => (p.find(x => x.type === t) || {}).value || '';
    return `${g('day')}-${g('month')}-${g('year')} ${g('hour')}.${g('minute')}`;
};

async function regenerar(ot, archivos, usuario) {
    if (!(await get(`SELECT 1 AS x FROM ordenes WHERE ot = ?`, [ot]))) throw fail(404, 'OT no encontrada.');
    const tipos = Object.keys(GENERADOS).filter(t => archivos && archivos[t] && archivos[t][0]);
    if (!tipos.length) throw fail(400, 'No llegó ningún documento para regenerar.');
    const base = await carpetaBase();
    const hecho = [];
    for (const tipo of tipos) {
        const g = GENERADOS[tipo];
        const existentes = await all(`SELECT id, nombre_original, ruta_relativa, nota FROM ot_documentos WHERE ot = ? AND tipo = 'ot' AND borrado_en IS NULL`, [ot]);
        const delTipo = existentes.filter(d => g.re.test(d.nombre_original || '') || new RegExp(`\\(${tipo}\\)$`).test(d.nota || ''));
        const firmados = new Set((await all(`SELECT documento_id FROM firmas_pdf`)).map(r => r.documento_id));
        const protegidos = delTipo.filter(d => firmados.has(d.id) || /firmad[ao]/i.test(d.nombre_original || ''));
        const aBorrar = delTipo.filter(d => !protegidos.includes(d));
        let nombre = g.nombre(ot);
        if (protegidos.length) nombre = nombre.replace(/\.pdf$/, ` (regenerado ${fechaAR()}).pdf`);
        const f = archivos[tipo][0];
        // Primero se guarda el nuevo: si falla, lo que había queda como estaba.
        const r = await guardar({ ot }, { buffer: f.buffer, originalname: nombre }, { tipo: 'ot', nota: `Generado por el sistema (${tipo})` }, usuario);
        for (const d of aBorrar) {
            await run(`UPDATE ot_documentos SET borrado_en = CURRENT_TIMESTAMP, borrado_por = ?, borrado_motivo = ? WHERE id = ?`, [nombreUsuario(usuario), `Regenerado el ${fechaAR()}`, d.id]);
            try {
                const abs = path.resolve(base, d.ruta_relativa);
                if (abs.startsWith(base + path.sep) && fs.existsSync(abs)) fs.unlinkSync(abs);
            } catch (_) { /* el registro de baja queda igual */ }
        }
        hecho.push({ tipo, id: r.id, nombre, reemplazados: aBorrar.length, conservados_firmados: protegidos.length });
    }
    return { status: 'Documentos regenerados', documentos: hecho };
}

module.exports = { regenerar, zipDeLegajo, prepararCarpetaOt, SUBCARPETAS, listar, listarDeTurno, subirATurno, subir, actualizarPresupuesto, borrar, rutaArchivo, TIPOS, ESTADOS_PRESUPUESTO };
