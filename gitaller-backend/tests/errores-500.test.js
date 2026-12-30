const fs = require('fs');
const os = require('os');
const path = require('path');

test('un error interno queda registrado y muestra el motivo', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-err-'));
    const previo = process.env.APPDATA;
    process.env.APPDATA = dir;
    try {
        const { responder500 } = require('../services/errores');
        let status, cuerpo;
        const res = { status(s) { status = s; return this; }, json(b) { cuerpo = b; return this; } };
        jest.spyOn(console, 'error').mockImplementation(() => {});
        responder500(res, 'presupuestos', new Error('SQLITE_ERROR: no such column: x'), { method: 'POST', originalUrl: '/api/presupuestos?q=1', usuario: { rol_nombre: 'admin', permisos: [] } });
        expect(status).toBe(500);
        expect(cuerpo.error).toBe('Error interno del servidor: SQLITE_ERROR: no such column: x');
        const log = fs.readFileSync(path.join(dir, 'GITaller', 'errores.log'), 'utf8');
        expect(log).toContain('presupuestos POST /api/presupuestos');
        expect(log).not.toContain('q=1');
    } finally {
        process.env.APPDATA = previo;
        jest.restoreAllMocks();
    }
});

test('si una migración falló, el error interno lo dice', () => {
    const migrator = require('../db/migrator');
    const { responder500 } = require('../services/errores');
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const previo = process.env.APPDATA;
    process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-err-'));
    migrator.estado.fallida = { id: '049_finanzas', mensaje: 'SQLITE_ERROR: boom' };
    try {
        let cuerpo;
        const res = { status() { return this; }, json(b) { cuerpo = b; return this; } };
        responder500(res, 'presupuestos', new Error('no such table: fin_config'), { usuario: { rol_nombre: 'admin', permisos: [] } });
        expect(cuerpo.error).toContain('no such table: fin_config');
        expect(cuerpo.error).toContain('falló la migración 049_finanzas (SQLITE_ERROR: boom)');
    } finally {
        migrator.estado.fallida = null;
        process.env.APPDATA = previo;
        jest.restoreAllMocks();
    }
});

test('quien no administra ni audita recibe un mensaje general, sin nombres de tablas ni columnas', () => {
    const { responder500 } = require('../services/errores');
    let cuerpo = null;
    const res = { status() { return this; }, json(b) { cuerpo = b; return this; } };
    const log = console.error; console.error = () => {};
    process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaller-err2-'));
    try { responder500(res, 'presupuestos', new Error('SQLITE_ERROR: no such column: secreto'), { method: 'GET', originalUrl: '/api/x', usuario: { rol_nombre: 'mecanico', permisos: ['ot_ver_lista'] } }); } finally { console.error = log; }
    expect(cuerpo.error).not.toMatch(/SQLITE|secreto|column/);
    expect(cuerpo.error).toMatch(/error interno/i);
});
