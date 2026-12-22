'use strict';
// Avisos en vivo (SSE): autenticación por header, aviso tras escribir, solo nombres de tema en la sala pública.
const http = require('http');
const { post, loginAdmin, baseURL } = require('./helpers/api');

jest.setTimeout(30000);

// Abre el stream con http crudo y junta los eventos que llegan.
function abrir(ruta, token) {
    const u = new URL(baseURL() + ruta);
    const eventos = []; let estado = 0, cabeceras = {};
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: token ? { Authorization: `Bearer ${token}` } : {} }, (res) => {
        estado = res.statusCode; cabeceras = res.headers;
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
                const bloque = buf.slice(0, i); buf = buf.slice(i + 2);
                const m = bloque.match(/^event: (\w+)\ndata: (.*)$/m);
                if (m) eventos.push({ tipo: m[1], datos: JSON.parse(m[2]) });
            }
        });
    });
    req.on('error', () => {});
    req.end();
    return { eventos, estado: () => estado, cabeceras: () => cabeceras, cerrar: () => req.destroy() };
}
const esperar = async (cond, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (cond()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };

let token;
beforeAll(async () => { token = await loginAdmin(); });

test('sin sesión no se puede abrir el stream', async () => {
    const s = abrir('/api/cambios/stream');
    expect(await esperar(() => s.estado() !== 0)).toBe(true);
    expect(s.estado()).toBe(401);
    s.cerrar();
});

test('con sesión manda el estado inicial y avisa enseguida tras escribir', async () => {
    const s = abrir('/api/cambios/stream', token);
    expect(await esperar(() => s.eventos.length >= 1)).toBe(true);
    expect(s.cabeceras()['content-type']).toMatch(/text\/event-stream/);
    expect(Object.keys(s.eventos[0].datos)).toEqual(expect.arrayContaining(['ot', 'turnos', 'repuestos']));
    const antes = s.eventos[0].datos.ot;
    const pat = 'SS' + Date.now().toString().slice(-6);
    const r = await post('/api/ordenes', { ot: String(Date.now()).slice(-7), cliente: 'CLI STREAM', patente: pat, unidad: 'Daily', asesor_legajo: 'ADMIN' }, { token });
    expect(r.status).toBe(200);
    expect(await esperar(() => s.eventos.length >= 2)).toBe(true);
    expect(s.eventos[s.eventos.length - 1].datos.ot).toBeGreaterThan(antes);
    s.cerrar();
});

test('la sala pública recibe solo el contador de OT', async () => {
    const s = abrir('/api/sala/stream');
    expect(await esperar(() => s.eventos.length >= 1)).toBe(true);
    expect(Object.keys(s.eventos[0].datos)).toEqual(['ot']);
    s.cerrar();
});
