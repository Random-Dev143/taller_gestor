'use strict';
// Pedido de repuestos por correo (SMTP configurable y desactivable). La clave del correo NUNCA sale por la API.
const nodemailer = require('nodemailer');
const { get, run } = require('../../config/database');

const fail = (status, message) => Object.assign(new Error(message), { status });
const txt = (v) => String(v == null ? '' : v).trim();
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

async function leerCompleta() {
    return (await get(`SELECT * FROM correo_config WHERE id = 1`)) || { activo: 0 };
}

// Lo que ve la pantalla de Configuración: sin la clave, solo si hay una guardada.
async function leer() {
    const c = await leerCompleta();
    return {
        activo: !!c.activo, destinatario: c.destinatario || '', remitente: c.remitente || '', asunto: c.asunto || 'Pedido de repuestos',
        smtp_host: c.smtp_host || '', smtp_puerto: c.smtp_puerto || 587, smtp_seguro: !!c.smtp_seguro,
        smtp_usuario: c.smtp_usuario || '', smtp_clave_guardada: !!c.smtp_clave
    };
}

async function guardar(b = {}) {
    const sets = [], params = [];
    const set = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
    if (b.activo !== undefined) set('activo', b.activo === true || b.activo === 1 || b.activo === '1' ? 1 : 0);
    if (b.destinatario !== undefined) {
        const lista = txt(b.destinatario).split(/[;,]/).map(txt).filter(Boolean);
        if (lista.some((m) => !EMAIL.test(m))) throw fail(400, 'El destinatario no es un correo válido (varios se separan con coma).');
        set('destinatario', lista.join(', '));
    }
    if (b.remitente !== undefined) {
        const r = txt(b.remitente);
        if (r && !EMAIL.test(r)) throw fail(400, 'El remitente no es un correo válido.');
        set('remitente', r);
    }
    if (b.asunto !== undefined) set('asunto', txt(b.asunto).slice(0, 120) || 'Pedido de repuestos');
    if (b.smtp_host !== undefined) set('smtp_host', txt(b.smtp_host).slice(0, 120));
    if (b.smtp_puerto !== undefined) {
        const p = parseInt(b.smtp_puerto, 10);
        if (!(p > 0 && p < 65536)) throw fail(400, 'El puerto SMTP no es válido.');
        set('smtp_puerto', p);
    }
    if (b.smtp_seguro !== undefined) set('smtp_seguro', b.smtp_seguro === true || b.smtp_seguro === 1 || b.smtp_seguro === '1' ? 1 : 0);
    if (b.smtp_usuario !== undefined) set('smtp_usuario', txt(b.smtp_usuario).slice(0, 160));
    // La clave solo se cambia si viene escrita; vacía = se conserva la guardada.
    if (b.smtp_clave !== undefined && String(b.smtp_clave) !== '') set('smtp_clave', String(b.smtp_clave));
    if (sets.length) await run(`UPDATE correo_config SET ${sets.join(', ')} WHERE id = 1`, params);
    return leer();
}

function transporte(c) {
    if (!c.smtp_host) throw fail(400, 'Falta el servidor SMTP en la configuración del correo.');
    return nodemailer.createTransport({
        host: c.smtp_host, port: c.smtp_puerto || 587, secure: !!c.smtp_seguro,
        auth: c.smtp_usuario ? { user: c.smtp_usuario, pass: c.smtp_clave || '' } : undefined,
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000
    });
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Arma y manda el pedido. Devuelve { enviado, motivo }. No lanza: el pedido no puede trabar la carga del repuesto.
async function enviarPedido({ referencia, cliente, patente, unidad, items, usuario }) {
    const c = await leerCompleta();
    if (!c.activo) return { enviado: false, motivo: 'El envío por correo está desactivado.' };
    if (!c.destinatario) return { enviado: false, motivo: 'Falta el destinatario del pedido en la configuración del correo.' };
    try {
        const lineas = items.map((i) => `• ${i.cantidad} × ${i.descripcion}`);
        const cabecera = [`Referencia: ${referencia}`, cliente && `Cliente: ${cliente}`, (patente || unidad) && `Unidad: ${[patente, unidad].filter(Boolean).join(' · ')}`, usuario && `Pedido por: ${usuario}`].filter(Boolean);
        await transporte(c).sendMail({
            from: c.remitente || c.smtp_usuario || undefined,
            to: c.destinatario,
            subject: `${c.asunto || 'Pedido de repuestos'} · ${referencia}`,
            text: `${cabecera.join('\n')}\n\nRepuestos solicitados:\n${lineas.join('\n')}\n`,
            html: `<p>${cabecera.map(esc).join('<br>')}</p><p><b>Repuestos solicitados:</b></p><ul>${items.map((i) => `<li>${esc(i.cantidad)} × ${esc(i.descripcion)}</li>`).join('')}</ul>`
        });
        return { enviado: true };
    } catch (e) {
        console.error('⚠️ correo de repuestos:', e.message);   // el mensaje del SMTP no incluye la clave
        return { enviado: false, motivo: `No se pudo enviar el correo: ${e.message}` };
    }
}

async function probar() {
    const c = await leerCompleta();
    if (!c.destinatario) throw fail(400, 'Cargá primero el destinatario.');
    try {
        const t = transporte(c);
        await t.verify();
        await t.sendMail({ from: c.remitente || c.smtp_usuario || undefined, to: c.destinatario, subject: 'Prueba de correo · GITaller', text: 'Si leés esto, el envío de pedidos de repuestos funciona.' });
        return { ok: true };
    } catch (e) {
        if (e.status) throw e;
        throw fail(502, `No se pudo enviar: ${e.message}`);
    }
}

module.exports = { leer, guardar, enviarPedido, probar, leerCompleta, transporte };
