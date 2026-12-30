// ivemar-backend/routes/usuarios.js
const express = require('express');
const router = express.Router();
const { run, all, get } = require('../config/database');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { obtenerUsuarioConPermisos } = require('../middlewares/auth');

// ─── Anti-escalada ───────────────────────────────────────────────
// «Gestionar usuarios» no alcanza para volverse administrador: no se puede tocar (cambiar rol, suspender, resetear la contraseña)
// a alguien con más permisos que uno, ni darle a nadie un rol con permisos que uno no tiene, ni cambiarse el propio rol.
const todosLosPermisos = async () => (await all(`SELECT clave FROM permisos`)).map((p) => p.clave);
const noAlcanza = (actor, necesarios) => necesarios.filter((p) => !actor.permisos.includes(p));
const prohibido = (res, msg) => res.status(403).json({ error: msg });
async function permisosDelRol(rolId) {
    if (!rolId) return [];
    return (await all(`SELECT permiso_clave FROM rol_permisos WHERE rol_id = ?`, [rolId])).map((f) => f.permiso_clave);
}
// Devuelve true si el actor puede administrar a ese usuario; si no, ya respondió 403.
async function puedeTocarA(req, res, idObjetivo) {
    if (String(idObjetivo) === String(req.usuario.id)) return true;
    const objetivo = await obtenerUsuarioConPermisos(idObjetivo);
    if (!objetivo) { res.status(404).json({ error: 'Usuario no encontrado.' }); return false; }
    if (noAlcanza(req.usuario, objetivo.permisos).length) { prohibido(res, 'No podés modificar a un usuario con más permisos que los tuyos.'); return false; }
    return true;
}

// GET / - Listar todos los usuarios (se puede filtrar por estado ?estado=pendiente)
router.get('/', async (req, res) => {
    const estado = req.query.estado;
    let query = `
        SELECT u.id, u.email, u.nombre_completo, u.estado, u.legajo, 
               l.nombre as nombre_legajo, r.nombre as rol_nombre, u.rol_id
        FROM usuarios u
        LEFT JOIN legajos l ON u.legajo = l.legajo
        LEFT JOIN roles r ON u.rol_id = r.id
    `;
    const params = [];

    if (estado) {
        query += ` WHERE u.estado = ?`;
        params.push(estado);
    }

    query += ` ORDER BY u.nombre_completo ASC`;
    res.json(await all(query, params));
});

// POST / - Creación manual de un usuario por el admin (ya aprobado directamente)
router.post('/', async (req, res) => {
    const { email, password, nombre_completo, rol, legajo } = req.body;
    if (!email || !password || !nombre_completo || !rol) {
        return res.status(400).json({ error: 'Faltan datos obligatorios' });
    }

    const existente = await get(`SELECT id FROM usuarios WHERE email = ?`, [email]);
    if (existente) return res.status(400).json({ error: 'El email ya está registrado' });

    // El texto «admin» en la columna rol convierte al usuario en Administrador en el próximo arranque (seed): solo otro administrador puede crearlo.
    if (String(rol).trim().toLowerCase() === 'admin' && noAlcanza(req.usuario, await todosLosPermisos()).length) {
        return prohibido(res, 'Solo un administrador puede crear otro administrador.');
    }

    const errPass = require('../services/seguridad.service').validarPassword(password);
    if (errPass) return res.status(400).json({ error: errPass });

    const hash = bcrypt.hashSync(password, 10);
    const nuevoId = crypto.randomUUID();

    await run(
        `INSERT INTO usuarios (id, email, password_hash, nombre_completo, estado, rol, legajo) 
         VALUES (?, ?, ?, ?, 'aprobado', ?, ?)`,
        [nuevoId, email, hash, nombre_completo, rol, legajo || null]
    );

    res.json({ status: 'Usuario creado y aprobado exitosamente' });
});

// PUT /:id - Actualizar usuario (Aprobar, cambiar rol, asignar legajo)
router.put('/:id', async (req, res) => {
    const { estado, rol_id, legajo } = req.body;
    if (!(await puedeTocarA(req, res, req.params.id))) return;
    const actual = await get(`SELECT rol_id FROM usuarios WHERE id = ?`, [req.params.id]);
    if (actual && (actual.rol_id || null) !== (rol_id || null)) {
        if (String(req.params.id) === String(req.usuario.id)) return prohibido(res, 'No podés cambiar tu propio rol.');
        const faltan = noAlcanza(req.usuario, await permisosDelRol(rol_id));
        if (faltan.length) return prohibido(res, 'No podés asignar un rol con permisos que vos no tenés.');
    }
    await run(
        `UPDATE usuarios SET estado = ?, rol_id = ?, legajo = ? WHERE id = ?`,
        [estado, rol_id || null, legajo || null, req.params.id]
    );
    res.json({ status: 'Usuario actualizado' });
});

// PUT /:id/password - Resetear contraseña (solo admin)
router.put('/:id/password', async (req, res) => {
    const { nueva_password } = req.body;
    if (!(await puedeTocarA(req, res, req.params.id))) return;
    const errPass = require('../services/seguridad.service').validarPassword(nueva_password);
    if (errPass) {
        return res.status(400).json({ error: errPass });
    }

    const hash = bcrypt.hashSync(nueva_password, 10);
    await run(`UPDATE usuarios SET password_hash = ?, sesion_desde = ? WHERE id = ?`, [hash, Math.floor(Date.now() / 1000), req.params.id]);
    res.json({ status: 'Contraseña reseteada correctamente' });
});

// DELETE /:id - Baja lógica (suspender usuario para no romper el historial)
router.delete('/:id', async (req, res) => {
    if (String(req.params.id) === String(req.usuario.id)) return res.status(400).json({ error: 'No podés suspender tu propia cuenta.' });
    if (!(await puedeTocarA(req, res, req.params.id))) return;
    // En lugar de borrar la fila (lo cual podría dejar OTs huérfanas si diseñáramos mal a futuro),
    // simplemente le quitamos el acceso cambiando el estado.
    await run(`UPDATE usuarios SET estado = 'suspendido' WHERE id = ?`, [req.params.id]);
    res.json({ status: 'Usuario suspendido. Ya no podrá iniciar sesión.' });
});

module.exports = router;
