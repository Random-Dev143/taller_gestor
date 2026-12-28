'use strict';
// Recordatorios de turno por mail: se prueba contra un servidor SMTP falso en esta misma máquina.
const net = require('net');
const { get, post, put, loginAdmin } = require('./helpers/api');

const s = Date.now().toString().slice(-6);
const CLAVE_SECRETA = `clave-${s}-secreta`;

// Servidor SMTP de mentira: acepta AUTH PLAIN y guarda los mensajes recibidos.
function smtpFalso({ rechazarClave = false } = {}) {
    const recibidos = [];
    const srv = net.createServer((sock) => {
        let datos = false, buf = '', actual = { auth: '', de: '', para: [], cuerpo: '' };
        sock.write('220 falso listo\r\n');
        sock.on('data', (d) => {
            buf += d.toString('utf8');
            if (datos) {
                if (buf.endsWith('\r\n.\r\n')) { actual.cuerpo = buf.slice(0, -5); recibidos.push(actual); actual = { auth: '', de: '', para: [], cuerpo: '' }; datos = false; buf = ''; sock.write('250 recibido\r\n'); }
                return;
            }
            let i;
            while ((i = buf.indexOf('\r\n')) !== -1) {
                const l = buf.slice(0, i); buf = buf.slice(i + 2);
                if (/^EHLO/i.test(l)) sock.write('250-falso\r\n250 AUTH PLAIN LOGIN\r\n');
                else if (/^AUTH PLAIN/i.test(l)) { actual.auth = Buffer.from(l.slice(11), 'base64').toString('utf8'); sock.write(rechazarClave ? '535 clave incorrecta\r\n' : '235 ok\r\n'); }
                else if (/^MAIL FROM/i.test(l)) { actual.de = l; sock.write('250 ok\r\n'); }
                else if (/^RCPT TO/i.test(l)) { actual.para.push(l); sock.write('250 ok\r\n'); }
                else if (/^DATA/i.test(l)) { datos = true; sock.write('354 sigue\r\n'); break; }
                else if (/^QUIT/i.test(l)) { sock.end('221 chau\r\n'); }
                else sock.write('250 ok\r\n');
            }
        });
        sock.on('error', () => {});
    });
    return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, recibidos, port: srv.address().port })));
}

describe('recordatorios', () => {
    let admin, falso;
    const R = '/api/recordatorios';
    const SMTP = '/api/tablero/correo';
    const turno = (extra) => post('/api/turnos', { fecha_hora: new Date(Date.now() + 3 * 3600e3).toISOString(), cliente: `CLI REC ${s}`, patente: `RC${s}`, unidad: 'Stralis', correo: 'cliente@ejemplo.com', motivo: 'Service', asesor_legajo: 'ADMIN', ...extra }, { token: admin });

    beforeAll(async () => { admin = await loginAdmin(); falso = await smtpFalso(); });
    afterAll(() => new Promise((ok) => falso.srv.close(ok)));

    test('sin servidor de correo no se puede activar, y la clave nunca vuelve', async () => {
        // (la suite comparte base: si otro test dejó un servidor, igual se pisa abajo)
        const r = await put(SMTP, { smtp_host: '127.0.0.1', smtp_puerto: falso.port, smtp_seguro: false, smtp_usuario: 'taller', smtp_clave: CLAVE_SECRETA, remitente: 'taller@ejemplo.com' }, { token: admin });
        expect(r.status).toBe(200);
        const e = await put(R, { horas: 24 }, { token: admin });
        expect(e.data).toMatchObject({ smtp_listo: true, activo: false, horas: 24 });
        expect(JSON.stringify(e.data)).not.toContain(CLAVE_SECRETA);
        expect(JSON.stringify((await get(R, { token: admin })).data)).not.toContain(CLAVE_SECRETA);
        expect(JSON.stringify((await get('/api/configuracion')).data)).not.toContain(CLAVE_SECRETA);
    });

    test('validaciones', async () => {
        expect((await put(R, { horas: 0 }, { token: admin })).status).toBe(400);
        expect((await put(R, { horas: 200 }, { token: admin })).status).toBe(400);
        expect((await post(`${R}/prueba`, { para: 'xx' }, { token: admin })).status).toBe(400);
    });

    test('el mail de prueba llega con la autenticación correcta', async () => {
        const r = await post(`${R}/prueba`, { para: 'yo@ejemplo.com' }, { token: admin });
        expect(r.status).toBe(200);
        const m = falso.recibidos[falso.recibidos.length - 1];
        expect(m.auth).toBe(`\0taller\0${CLAVE_SECRETA}`);
        expect(m.de).toContain('taller@ejemplo.com');
        expect(m.para[0]).toContain('yo@ejemplo.com');
    });

    test('recuerda los turnos próximos con correo, una sola vez', async () => {
        expect((await put(R, { activo: true }, { token: admin })).data.activo).toBe(true);
        const t1 = await turno();                                   // en 3 horas, con correo
        const t2 = await turno({ patente: `RD${s}`, correo: '' });   // sin correo
        const t3 = await turno({ patente: `RE${s}`, fecha_hora: new Date(Date.now() + 90 * 3600e3).toISOString() });  // muy lejos
        expect([t1.status, t2.status, t3.status]).toEqual([200, 200, 200]);
        const antes = falso.recibidos.length;
        const r = (await post(`${R}/revisar`, {}, { token: admin })).data;
        expect(r.enviados).toBeGreaterThanOrEqual(1);
        const nuevos = falso.recibidos.slice(antes);
        expect(nuevos.some(m => m.para[0].includes('cliente@ejemplo.com'))).toBe(true);
        expect(nuevos.every(m => Buffer.from(m.cuerpo.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8').length > 0)).toBe(true);
        const n1 = falso.recibidos.length;
        const r2 = (await post(`${R}/revisar`, {}, { token: admin })).data;
        expect(r2.enviados).toBe(0);
        expect(falso.recibidos.length).toBe(n1);
        const reg = (await get(`${R}/registro`, { token: admin })).data;
        expect(reg.some(x => x.estado === 'enviado' && x.patente === `RC${s}`)).toBe(true);
        expect(reg.some(x => x.patente === `RD${s}` || x.patente === `RE${s}`)).toBe(false);
    });

    test('si el servidor rechaza, queda el error y no se manda a medias', async () => {
        const malo = await smtpFalso({ rechazarClave: true });
        await put(SMTP, { smtp_puerto: malo.port }, { token: admin });
        const t = await turno({ patente: `RF${s}`, correo: 'otro@ejemplo.com' });
        expect(t.status).toBe(200);
        const r = (await post(`${R}/revisar`, {}, { token: admin })).data;
        expect(r.errores).toBeGreaterThanOrEqual(1);
        const reg = (await get(`${R}/registro`, { token: admin })).data.find(x => x.patente === `RF${s}`);
        expect(reg.estado).toBe('error');
        expect(reg.detalle).toMatch(/535|Invalid login|auth/i);
        expect(reg.detalle).not.toContain(CLAVE_SECRETA);
        const p = await post(`${R}/prueba`, { para: 'yo@ejemplo.com' }, { token: admin });
        expect(p.status).toBe(502);
        await new Promise((ok) => malo.srv.close(ok));
        await put(R, { activo: false }, { token: admin });
        await put(SMTP, { smtp_puerto: falso.port }, { token: admin });
    });
});
