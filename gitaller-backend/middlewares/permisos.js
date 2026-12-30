'use strict';
// Exige, dentro de un router, al menos UNO de los permisos indicados. Sirve para que las rutas de escritura no queden abiertas
// a quien solo tiene el permiso de "ver" con el que se monta el router (requireAuth debe haber corrido antes: usa req.usuario).
const exigir = (...claves) => (req, res, next) => {
    const tiene = (req.usuario && req.usuario.permisos) || [];
    if (claves.some((c) => tiene.includes(c))) return next();
    return res.status(403).json({ error: 'No tiene los permisos necesarios para realizar esta acción.' });
};
module.exports = { exigir };
