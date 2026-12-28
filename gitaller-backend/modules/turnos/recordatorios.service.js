'use strict';
// Recordatorios de turno por mail. El correo sale por el SMTP del propio taller (nada de servicios en la nube).
// La configuración vive en cumplimiento_config (no la expone GET /api/configuracion). La clave del SMTP nunca se devuelve ni se registra.
const { run, all, get } = require('../../config/database');
const bitacora = require('../auditoria/bitacora.service');

const correo = require('../tablero/correo.service');
const K = { activo: 'recordatorio_activo', horas: 'recordatorio_horas' };
const fail = (status, msg) => Object.assign(new Error(msg), { status });
const txt = (v) => String(v === undefined || v === null ? '' : v).trim();
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

// El servidor de correo (SMTP) es el mismo que usa el pedido de repuestos: se carga una sola vez en Configuración.
async function estado() {
    const c = await correo.leerCompleta();
    const ult = await get(`SELECT COUNT(*) AS n, SUM(estado = 'enviado') AS ok, SUM(estado = 'error') AS mal FROM recordatorios_turno`);
    return {
        activo: (await bitacora.config(K.activo, '0')) === '1', horas: Number(await bitacora.config(K.horas, '24')) || 24,
        smtp_listo: !!c.smtp_host, remitente: c.remitente || c.smtp_usuario || '', enviados: ult.ok || 0, con_error: ult.mal || 0
    };
}

async function guardar(body = {}) {
    const b = body || {};
    if (b.horas !== undefined) {
        const h = Number(b.horas);
        if (!Number.isInteger(h) || h < 1 || h > 168) throw fail(400, 'Las horas de anticipación tienen que estar entre 1 y 168.');
        await bitacora.setConfig(K.horas, h);
    }
    if (b.activo !== undefined) {
        if (b.activo && !(await correo.leerCompleta()).smtp_host) throw fail(400, 'Antes de activar, cargá el servidor de correo en «Pedido de repuestos por correo».');
        await bitacora.setConfig(K.activo, b.activo ? '1' : '0');
    }
    return estado();
}

const fechaLocal = (utcSql) => {
    const d = new Date(`${String(utcSql).replace(' ', 'T')}Z`);
    const p = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    const g = (t) => (p.find(x => x.type === t) || {}).value || '';
    return { dia: `${g('weekday')} ${g('day')}/${g('month')}/${g('year')}`, hora: `${g('hour')}:${g('minute')}` };
};

async function textoTurno(t) {
    const cfg = await get(`SELECT nombre_taller, direccion, telefono FROM configuracion WHERE id = 1`).catch(() => null) || {};
    const { dia, hora } = fechaLocal(t.fecha_hora);
    const taller = cfg.nombre_taller || 'el taller';
    const lineas = [
        `Hola${t.contacto_nombre ? ` ${t.contacto_nombre}` : ''}:`, '',
        `Te recordamos que tenés un turno en ${taller}:`,
        `  Día: ${dia}`, `  Hora: ${hora} hs`, `  Unidad: ${t.unidad}${t.patente ? ` · ${t.patente}` : ''}`,
        ...(t.motivo ? [`  Motivo: ${t.motivo}`] : []),
        ...(cfg.direccion ? [`  Dirección: ${cfg.direccion}`] : []), '',
        `Si no podés venir, avisanos para reprogramarlo${cfg.telefono ? ` al ${cfg.telefono}` : ''}.`, '', `Gracias. ${taller}`
    ];
    return { asunto: `Recordatorio de turno: ${dia} ${hora} hs`, texto: lineas.join('\n') };
}

async function enviarTurno(c, t) {
    const m = await textoTurno(t);
    await correo.transporte(c).sendMail({ from: c.remitente || c.smtp_usuario || undefined, to: t.correo, subject: m.asunto, text: m.texto });
}

// Busca los turnos que empiezan dentro de las próximas N horas, con correo y sin aviso previo, y manda el recordatorio.
let revisando = false;
async function revisar({ forzar = false } = {}) {
    if (revisando) return { revisados: 0, enviados: 0, errores: 0 };
    revisando = true;
    try {
        const e = await estado();
        const c = await correo.leerCompleta();
        if ((!e.activo && !forzar) || !c.smtp_host) return { revisados: 0, enviados: 0, errores: 0, inactivo: true };
        // Un error se reintenta hasta 3 veces (una por revisión); después no se insiste.
        const turnos = await all(`SELECT t.* FROM turnos t LEFT JOIN recordatorios_turno r ON r.turno_id = t.id
            WHERE t.estado IN ('sin_confirmar','confirmado') AND t.correo <> '' AND t.fecha_hora > datetime('now') AND t.fecha_hora <= datetime('now', ?)
              AND (r.id IS NULL OR (r.estado = 'error' AND r.intentos < 3)) ORDER BY t.fecha_hora LIMIT 50`, [`+${e.horas} hours`]);
        let enviados = 0, errores = 0;
        for (const t of turnos) {
            const destino = txt(t.correo);
            try {
                if (!EMAIL.test(destino)) throw new Error('El correo del cliente no es válido.');
                await enviarTurno(c, t);
                await run(`INSERT INTO recordatorios_turno (turno_id, destino, estado, detalle) VALUES (?, ?, 'enviado', '')
                    ON CONFLICT(turno_id) DO UPDATE SET estado = 'enviado', destino = excluded.destino, detalle = '', intentos = intentos + 1, actualizado_en = CURRENT_TIMESTAMP`, [t.id, destino]);
                enviados += 1;
            } catch (err) {
                await run(`INSERT INTO recordatorios_turno (turno_id, destino, estado, detalle) VALUES (?, ?, 'error', ?)
                    ON CONFLICT(turno_id) DO UPDATE SET estado = 'error', destino = excluded.destino, detalle = excluded.detalle, intentos = intentos + 1, actualizado_en = CURRENT_TIMESTAMP`, [t.id, destino, String(err.message).slice(0, 300)]);
                errores += 1;
            }
        }
        return { revisados: turnos.length, enviados, errores };
    } finally { revisando = false; }
}

async function prueba(para) {
    const c = await correo.leerCompleta();
    if (!c.smtp_host) throw fail(400, 'Cargá primero el servidor de correo en «Pedido de repuestos por correo».');
    if (!EMAIL.test(txt(para))) throw fail(400, 'El correo de destino no es válido.');
    try {
        await correo.transporte(c).sendMail({ from: c.remitente || c.smtp_usuario || undefined, to: txt(para), subject: 'Prueba de recordatorios · GITaller', text: 'Este es un mensaje de prueba. Si lo leíste, los recordatorios de turno van a llegar bien.' });
    } catch (e) { throw fail(502, `No se pudo enviar: ${e.message}`); }
    return { ok: true };
}

async function registro({ limite = 50 } = {}) {
    return all(`SELECT r.turno_id, r.destino, r.estado, r.detalle, r.intentos, r.actualizado_en, t.fecha_hora, t.cliente, t.patente
        FROM recordatorios_turno r LEFT JOIN turnos t ON t.id = r.turno_id ORDER BY r.id DESC LIMIT ?`, [Math.min(Number(limite) || 50, 200)]);
}

function iniciar() {
    setTimeout(() => revisar().catch(() => {}), 20 * 1000).unref();
    setInterval(() => revisar().catch((e) => console.error('⚠️ Recordatorios de turno:', e.message)), 10 * 60 * 1000).unref();
}

module.exports = { estado, guardar, revisar, prueba, registro, iniciar, textoTurno };
