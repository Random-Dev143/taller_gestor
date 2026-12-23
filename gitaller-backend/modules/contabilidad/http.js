'use strict';
// Manejador común de las rutas de Finanzas, Compras, Tesorería y Contabilidad: traduce los errores del servicio a respuestas HTTP y,
// después de cualquier cambio, pone al día el libro diario para que los asientos estén listos cuando la pantalla vuelva a consultar.
const conta = require('./contabilidad.service');

const manejar = (fn) => async (req, res) => {
    try {
        const out = await fn(req, res);
        if (req.method !== 'GET') { try { await conta.sincronizar(); } catch (e) { console.error('⚠️ contabilidad (sincronización):', e.message); } }
        res.json(out);
    } catch (e) {
        if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message, ...(e.duplicado ? { duplicado: e.duplicado } : {}), ...(e.bloqueado ? { bloqueado: true } : {}) });
        console.error('⚠️ finanzas:', e);
        res.status(500).json({ error: 'Error interno del servidor.' });
    }
};
module.exports = { manejar };
