'use strict';
// Cabeceras de seguridad básicas. La CSP es mínima a propósito: sólo prohíbe embeber la app en otros sitios,
// cambiar la base de los enlaces y cargar plugins. No limita scripts/estilos para no romper la app (Tauri, Vite, TV).
function cabecerasSeguridad(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=()');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    res.removeHeader('X-Powered-By');
    next();
}

function esLoopback(req) {
    const ip = req.socket && req.socket.remoteAddress || '';
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

module.exports = { cabecerasSeguridad, esLoopback };
