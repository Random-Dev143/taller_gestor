'use strict';
// El navegador y Tauri piden permiso (preflight) antes de mandar encabezados propios.
// Si X-Causa no está permitido, guardar un cambio en una OT controlada falla con "No se pudo conectar".
const http = require('http');
const { baseURL } = require('./helpers/api');

const preflight = (headers) => new Promise((resolve, reject) => {
    const u = new URL(baseURL() + '/api/ordenes/1');
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'OPTIONS', headers: { Origin: 'http://tauri.localhost', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': headers } }, (res) => {
        res.resume(); res.on('end', () => resolve(res));
    });
    req.on('error', reject); req.end();
});

test('el preflight permite X-Causa y X-Canal', async () => {
    const res = await preflight('content-type,authorization,x-causa,x-canal');
    expect(res.statusCode).toBeLessThan(300);
    const permitidos = String(res.headers['access-control-allow-headers']).toLowerCase();
    expect(permitidos).toContain('x-causa');
    expect(permitidos).toContain('x-canal');
});
