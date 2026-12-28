const express = require('express');
const router = express.Router();
const clasesServicio = require('../services/clases-servicio');
const { run, get } = require('../config/database');
const upload = require('../middlewares/upload');
const { requireAuth } = require('../middlewares/auth');
const { validarCarpeta } = require('../services/carpeta-informes');
const configModulos = require('../services/config-modulos');

// GET PÚBLICO (Para que el Login y el Frontend puedan leer el nombre del taller)
router.get('/', async (req, res) => {
    const config = await get(`SELECT * FROM configuracion WHERE id = 1`);
    // La ruta de la carpeta de informes no es pública: se lee por GET /configuracion/informes (protegido).
    if (config) { delete config.carpeta_informes; delete config.carpeta_documentos; }
    res.json(config || { nombre_taller: 'GITaller', trabaja_corrido: 0, trabaja_sabados: 1, sabado_hora_apertura: 8, sabado_hora_cierre: 13 });
});

// Ajustes del informe NPS (solo Admin): carpeta de guardado, automático y códigos de la planilla.
router.get('/informes', requireAuth(['usuario_gestionar']), async (req, res) => {
    const c = await get(`SELECT nps_concesionario, nps_sede, carpeta_informes, informe_auto_activo FROM configuracion WHERE id = 1`);
    res.json({
        nps_concesionario: (c && c.nps_concesionario) || '7',
        nps_sede: (c && c.nps_sede) || '20',
        carpeta_informes: (c && c.carpeta_informes) || '',
        informe_auto_activo: !c || c.informe_auto_activo !== 0
    });
});

router.put('/informes', requireAuth(['usuario_gestionar']), async (req, res) => {
    const concesionario = String(req.body.nps_concesionario ?? '').trim();
    const sede = String(req.body.nps_sede ?? '').trim();
    const carpeta = String(req.body.carpeta_informes ?? '').trim();
    if (!concesionario || !sede) return res.status(400).json({ error: 'Concesionario y Sede son obligatorios.' });
    if (carpeta) {
        try { validarCarpeta(carpeta); }
        catch (e) { return res.status(400).json({ error: `La carpeta no es válida o no se puede escribir en ella: ${e.message}` }); }
    }
    await run(`UPDATE configuracion SET nps_concesionario = ?, nps_sede = ?, carpeta_informes = ?, informe_auto_activo = ? WHERE id = 1`,
        [concesionario, sede, carpeta, req.body.informe_auto_activo === false || req.body.informe_auto_activo === 0 ? 0 : 1]);
    res.json({ status: 'Ajustes de informes actualizados' });
});

// Carpeta donde se guardan los PDFs del legajo digital de las OTs (solo Admin).
// Se guarda la ruta base; en la base de cada documento va solo la ruta relativa.
router.get('/documentos', requireAuth(['usuario_gestionar']), async (req, res) => {
    const c = await get(`SELECT carpeta_documentos FROM configuracion WHERE id = 1`);
    res.json({ carpeta_documentos: (c && c.carpeta_documentos) || '' });
});

router.put('/documentos', requireAuth(['usuario_gestionar']), async (req, res) => {
    const carpeta = String(req.body.carpeta_documentos ?? '').trim();
    if (carpeta) {
        try { validarCarpeta(carpeta); }
        catch (e) { return res.status(400).json({ error: `La carpeta no es válida o no se puede escribir en ella: ${e.message}` }); }
    }
    await run(`UPDATE configuracion SET carpeta_documentos = ? WHERE id = 1`, [carpeta]);
    res.json({ status: 'Carpeta de documentos actualizada' });
});

// Módulos del taller (solo Admin). Actualización PARCIAL: solo se cambia lo que viene en el cuerpo.
router.get('/modulos', async (req, res) => res.json(await configModulos.leer()));

router.put('/modulos', requireAuth(['usuario_gestionar']), async (req, res) => {
    const b = req.body || {};
    const sets = [], params = [];
    if (b.minutos_por_ut !== undefined) {
        const n = Number(String(b.minutos_por_ut).replace(',', '.'));
        if (!Number.isFinite(n) || n <= 0 || n > 120) return res.status(400).json({ error: 'Los minutos por UT tienen que ser un número mayor a 0 (hasta 120).' });
        sets.push('minutos_por_ut = ?'); params.push(n);
    }
    if (b.repuestos_modo !== undefined) {
        if (!configModulos.MODOS_REPUESTOS.includes(b.repuestos_modo)) return res.status(400).json({ error: 'Modo de repuestos inválido.' });
        sets.push('repuestos_modo = ?'); params.push(b.repuestos_modo);
    }
    if (b.repuestos_control_stock !== undefined) {
        sets.push('repuestos_control_stock = ?'); params.push(b.repuestos_control_stock === true || b.repuestos_control_stock === 1 || b.repuestos_control_stock === '1' ? 1 : 0);
    }
    if (b.contabilidad_activa !== undefined) {
        sets.push('contabilidad_activa = ?'); params.push(b.contabilidad_activa === true || b.contabilidad_activa === 1 || b.contabilidad_activa === '1' ? 1 : 0);
    }
    if (b.tipo_servicio_obligatorio !== undefined) {
        sets.push('tipo_servicio_obligatorio = ?'); params.push(b.tipo_servicio_obligatorio === true || b.tipo_servicio_obligatorio === 1 || b.tipo_servicio_obligatorio === '1' ? 1 : 0);
    }
    for (const campo of ['marca_nombre', 'eficiencia_nombre']) {
        if (b[campo] === undefined) continue;
        const t = String(b[campo] || '').trim();
        if (t.length > 60) return res.status(400).json({ error: 'El nombre puede tener hasta 60 caracteres.' });
        sets.push(`${campo} = ?`); params.push(t);
    }
    if (b.eficiencia_meta_pct !== undefined) {
        const n = Number(String(b.eficiencia_meta_pct).replace(',', '.'));
        if (!Number.isFinite(n) || n <= 0 || n > 100) return res.status(400).json({ error: 'La meta tiene que ser un porcentaje entre 1 y 100.' });
        sets.push('eficiencia_meta_pct = ?'); params.push(n);
    }
    if (b.eficiencia_clases !== undefined) {
        const lista = Array.isArray(b.eficiencia_clases) ? b.eficiencia_clases : String(b.eficiencia_clases || '').split(',');
        const norm = lista.map(x => clasesServicio.normalizar(x));
        if (!norm.length || norm.some(x => !x)) return res.status(400).json({ error: 'Elegí al menos una clase de servicio válida (ligero, regular, pesado o eléctrico).' });
        sets.push('eficiencia_clases = ?'); params.push([...new Set(norm)].join(','));
    }
    if (b.eficiencia_horas !== undefined) {
        const n = Number(String(b.eficiencia_horas).replace(',', '.'));
        if (!Number.isFinite(n) || n <= 0 || n > 720) return res.status(400).json({ error: 'Las horas para terminar un servicio ligero tienen que ser un número mayor a 0 (hasta 720).' });
        sets.push('eficiencia_horas = ?'); params.push(n);
    }
    const enteros = { crm_anticipo_dias: ['Los días de anticipación de las llamadas', 60], crm_intervalo_meses: ['El intervalo de servicio por defecto (meses)', 60], crm_presupuesto_horas: ['Las horas de seguimiento de presupuestos', 720], crm_inactivo_meses: ['Los meses sin venir para considerar inactivo a un cliente', 120], crm_inactivo_visitas: ['Las visitas previas para considerar que un cliente venía seguido', 100] };
    for (const [campo, [nombre, max]] of Object.entries(enteros)) {
        if (b[campo] === undefined) continue;
        const n = Number(b[campo]);
        if (!Number.isInteger(n) || n < 1 || n > max) return res.status(400).json({ error: `${nombre} tiene que ser un número entero entre 1 y ${max}.` });
        sets.push(`${campo} = ?`); params.push(n);
    }
    if (b.nps_objetivo !== undefined) {
        const n = Number(String(b.nps_objetivo).replace(',', '.'));
        if (!Number.isFinite(n) || n <= 0 || n > 100) return res.status(400).json({ error: 'El objetivo de NPS tiene que ser un número entre 1 y 100.' });
        sets.push('nps_objetivo = ?'); params.push(n);
    }
    if (sets.length) await run(`UPDATE configuracion SET ${sets.join(', ')} WHERE id = 1`, params);
    res.json({ status: 'Ajustes de módulos actualizados', ...(await configModulos.leer()) });
});

// PUT PROTEGIDO (Solo Admin)
router.put('/', requireAuth(['usuario_gestionar']), async (req, res) => {
    const { 
        nombre_taller, hora_apertura, hora_cierre, hora_almuerzo_inicio, 
        hora_almuerzo_fin, trabaja_corrido, puerto_servidor,
        slogan, direccion, cuit, telefono, email,
        trabaja_sabados, sabado_hora_apertura, sabado_hora_cierre, horas_productivas_dia
    } = req.body;
    
    await run(`
        UPDATE configuracion SET 
        nombre_taller = ?, hora_apertura = ?, hora_cierre = ?, 
        hora_almuerzo_inicio = ?, hora_almuerzo_fin = ?, trabaja_corrido = ?, puerto_servidor = ?,
        slogan = ?, direccion = ?, cuit = ?, telefono = ?, email = ?,
        trabaja_sabados = ?, sabado_hora_apertura = ?, sabado_hora_cierre = ?, horas_productivas_dia = ?
        WHERE id = 1
    `, [
        nombre_taller, hora_apertura, hora_cierre, hora_almuerzo_inicio, 
        hora_almuerzo_fin, trabaja_corrido ? 1 : 0, puerto_servidor || 5881,
        slogan, direccion, cuit, telefono, email,
        trabaja_sabados ? 1 : 0, sabado_hora_apertura, sabado_hora_cierre,
        Number(horas_productivas_dia) > 0 && Number(horas_productivas_dia) <= 24 ? Number(horas_productivas_dia) : 8
    ]);
    res.json({ status: 'Configuración actualizada' });
});

// POST LOGO (Aprovechamos el middleware de firmas, guardándolo como "logo_taller.png")
router.post('/logo', requireAuth(['usuario_gestionar']), (req, res, next) => {
    // Forzamos el nombre de parámetro a 'logo_taller' para que 'upload.js' lo use
    req.params.legajo = 'logo_taller'; 
    next();
}, upload.single('logo'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No se recibió archivo PNG' });
    const logo_path = `/firmas/logo_taller.png?v=${Date.now()}`; // Forzar recarga en el navegador
    await run(`UPDATE configuracion SET logo_path = ? WHERE id = 1`, [logo_path]);
    res.json({ status: 'Logo actualizado', logo_path });
});

module.exports = router;
