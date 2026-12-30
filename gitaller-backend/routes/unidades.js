const express = require('express');
const router = express.Router();
const { exigir } = require('../middlewares/permisos');
// Se monta con «ver agenda»: escribir exige «gestionar agenda» (o los permisos de las pantallas que ya editan unidades).
const escribe = exigir('agenda_gestionar', 'turno_gestionar', 'crm_gestionar', 'ot_crear', 'ot_editar');
const borra = exigir('agenda_gestionar');
const { run, all, get, withTransaction } = require('../config/database');
const { limpiarCuit } = require('../modules/importacion/normalizacion');

// Chasis: se guarda en mayúsculas y sin espacios. "X111111" es el valor que usa la
// planilla de NPS para "no se conoce", así que se guarda vacío.
const normalizarChasis = (v) => {
    const c = String(v == null ? '' : v).toUpperCase().replace(/\s+/g, '');
    return c === 'X111111' ? '' : c;
};
// undefined = no se envió (no se toca); '' = borrar; otro valor = debe ser un CUIT válido.
const validarCuit = (v) => {
    if (v === undefined) return undefined;
    if (String(v).trim() === '') return '';
    const c = limpiarCuit(v);
    if (!c) { const e = new Error('El CUIT no es válido (deben ser 11 dígitos).'); e.status = 400; throw e; }
    return c;
};


// Datos de servicio de la ficha de la unidad (CRM): intervalos, último servicio cargado a mano y fechas de entrega/garantía.
// Solo se tocan los campos que llegan; '' o null los borra.
const CAMPOS_SERVICIO = {
    intervalo_km: 'entero', intervalo_horas_motor: 'entero', intervalo_meses: 'entero',
    ult_servicio_km: 'entero', ult_servicio_hs: 'entero',
    ult_servicio_fecha: 'fecha', fecha_entrega: 'fecha', inicio_garantia: 'fecha'
};
function camposServicio(body) {
    const sets = [], params = [];
    for (const [campo, tipo] of Object.entries(CAMPOS_SERVICIO)) {
        if (body[campo] === undefined) continue;
        const v = body[campo] === null ? '' : String(body[campo]).trim();
        if (v === '') { sets.push(`${campo} = NULL`); continue; }
        if (tipo === 'entero') {
            const n = Number(v);
            if (!Number.isInteger(n) || n <= 0 || n > 5000000) { const e = new Error(`El valor de ${campo.replace(/_/g, ' ')} no es válido.`); e.status = 400; throw e; }
            sets.push(`${campo} = ?`); params.push(n);
        } else {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) { const e = new Error(`La fecha de ${campo.replace(/_/g, ' ')} no es válida (AAAA-MM-DD).`); e.status = 400; throw e; }
            sets.push(`${campo} = ?`); params.push(v);
        }
        if (campo === 'fecha_entrega') sets.push(`fecha_entrega_origen = 'ficha'`);
    }
    return { sets, params };
}

// Datos fiscales del cliente (domicilio, Ing. Brutos, condición de venta). undefined = no se envió (no se toca); '' = borrar.
const CONDICIONES = ['', 'contado', 'cta_cte'];
function datosFiscales(body) {
    const t = (v) => (v === undefined ? undefined : String(v === null ? '' : v).trim().slice(0, 200));
    const r = { domicilio: t(body.domicilio), ing_brutos: t(body.ing_brutos), cond_venta: t(body.cond_venta) };
    if (r.cond_venta !== undefined && !CONDICIONES.includes(r.cond_venta)) { const e = new Error('Condición de venta inválida (contado o cta_cte).'); e.status = 400; throw e; }
    return r;
}
async function guardarFiscales(clienteId, f) {
    for (const k of ['domicilio', 'ing_brutos', 'cond_venta']) if (f[k] !== undefined) await run(`UPDATE clientes SET ${k} = ? WHERE id = ?`, [f[k], clienteId]);
}

router.get('/clientes/buscar', async (req, res) => {
    const q = `%${(req.query.q || '').toUpperCase()}%`;
    const clientes = await all(`SELECT id, nombre, telefono, correo FROM clientes WHERE nombre LIKE ? LIMIT 8`, [q]);
    res.json(clientes);
});

// Vehículos ya registrados para un cliente. Se usa en NuevaOT.vue para
// sugerir la unidad al elegir el cliente del autocompletado, en vez de
// tener que tipear la patente de nuevo si ya la conocemos.
router.get('/cliente/:clienteId', async (req, res) => {
    const unidades = await all(
        `SELECT u.patente, u.unidad, u.chasis, u.telefono, u.correo, u.contacto_nombre, u.contacto_apellido,
                c.telefono AS cliente_telefono, c.correo AS cliente_correo,
                (SELECT o.kilometraje FROM ordenes o WHERE o.patente = u.patente ORDER BY CAST(o.ot AS INTEGER) DESC LIMIT 1) AS ultimo_kilometraje
         FROM unidades u JOIN clientes c ON c.id = u.cliente_id WHERE u.cliente_id = ? ORDER BY u.id DESC`,
        [req.params.clienteId]
    );
    res.json(unidades);
});

const COLUMNAS_UNIDAD = `u.*, c.nombre AS cliente, c.cuit AS cliente_cuit, c.domicilio AS cliente_domicilio, c.ing_brutos AS cliente_ing_brutos, c.cond_venta AS cliente_cond_venta`;

// Agenda de clientes y unidades. Con `pagina` responde PAGINADO POR CLIENTE (un cliente no se parte entre páginas) y con búsqueda
// en el servidor (`q`: cliente, patente, unidad o contacto): { total, pagina, por_pagina, unidades } con todas las unidades de los
// clientes de esa página. `por_pagina=0` trae todo lo que coincide (para exportar). Sin `pagina` devuelve la lista completa (compatibilidad).
router.get('/', async (req, res) => {
    if (req.query.pagina === undefined && req.query.q === undefined) {
        return res.json(await all(`SELECT ${COLUMNAS_UNIDAD} FROM unidades u JOIN clientes c ON u.cliente_id = c.id ORDER BY u.id DESC`));
    }
    const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
    const pedido = parseInt(req.query.por_pagina, 10);
    const todo = pedido === 0;
    const porPagina = todo ? 0 : Math.min(200, Math.max(1, pedido || 30));
    const q = String(req.query.q || '').trim().slice(0, 80);
    const like = `%${q.replace(/[%_]/g, m => '\\' + m)}%`;
    const donde = q
        ? `EXISTS (SELECT 1 FROM unidades u WHERE u.cliente_id = c.id) AND (c.nombre LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM unidades u WHERE u.cliente_id = c.id
             AND (u.patente LIKE ? ESCAPE '\\' OR u.unidad LIKE ? ESCAPE '\\' OR u.contacto_nombre LIKE ? ESCAPE '\\' OR u.contacto_apellido LIKE ? ESCAPE '\\')))`
        : `EXISTS (SELECT 1 FROM unidades u WHERE u.cliente_id = c.id)`;
    const params = q ? [like, like, like, like, like] : [];
    const total = (await get(`SELECT COUNT(*) AS n FROM clientes c WHERE ${donde}`, params)).n;
    const clientes = await all(`SELECT c.id FROM clientes c WHERE ${donde} ORDER BY c.nombre COLLATE NOCASE ${todo ? '' : 'LIMIT ? OFFSET ?'}`,
        todo ? params : [...params, porPagina, (pagina - 1) * porPagina]);
    const unidades = [];
    for (let i = 0; i < clientes.length; i += 400) {
        const ids = clientes.slice(i, i + 400).map(c => c.id);
        unidades.push(...await all(`SELECT ${COLUMNAS_UNIDAD} FROM unidades u JOIN clientes c ON u.cliente_id = c.id WHERE u.cliente_id IN (${ids.map(() => '?').join(',')}) ORDER BY u.id DESC`, ids));
    }
    res.json({ total, pagina: todo ? 1 : pagina, por_pagina: porPagina, unidades });
});

// Legajo completo de la unidad: cronología, OT con su detalle, documentos y repuestos usados.
router.get('/:patente/legajo', async (req, res) => {
    try { res.json(await require('../services/legajo-unidad').obtener(req.params.patente.toUpperCase())); }
    catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.get('/:patente', async (req, res) => {
    const unidad = await get(`SELECT u.*, c.nombre AS cliente, c.cuit AS cliente_cuit, c.domicilio AS cliente_domicilio, c.ing_brutos AS cliente_ing_brutos, c.cond_venta AS cliente_cond_venta, c.telefono AS cliente_telefono, c.correo AS cliente_correo FROM unidades u JOIN clientes c ON u.cliente_id = c.id WHERE u.patente = ?`, [req.params.patente]);
    if (!unidad) return res.status(404).json({ error: 'Unidad no encontrada' });
    res.json(unidad);
});

router.post('/', escribe, async (req, res) => {
    const { patente, cliente, unidad, telefono, correo, contacto_nombre, contacto_apellido, chasis, cuit } = req.body;
    if (!patente || !cliente || !unidad) return res.status(400).json({ error: 'Faltan datos' });
    const cuitNuevo = validarCuit(cuit);
    const fiscales = datosFiscales(req.body);

    await withTransaction(async () => {
        let cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [cliente.toUpperCase()]);
        if (!cli) {
            await run(`INSERT INTO clientes (nombre) VALUES (?)`, [cliente.toUpperCase()]);
            cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [cliente.toUpperCase()]);
        }
        if (cuitNuevo) await run(`UPDATE clientes SET cuit = ? WHERE id = ?`, [cuitNuevo, cli.id]);
        await guardarFiscales(cli.id, fiscales);
        await run(`INSERT INTO unidades (patente, cliente_id, unidad, telefono, correo, contacto_nombre, contacto_apellido, chasis) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [patente, cli.id, unidad, telefono || '', correo || '', contacto_nombre || '', contacto_apellido || '', normalizarChasis(chasis)]);
    });
    res.json({ status: 'Unidad creada' });
});

// Edición de una unidad (corregir errores de tipeo en patente, cliente, unidad o contacto).
//
// - La patente SÍ se puede corregir. ordenes.patente referencia unidades.patente con
//   ON UPDATE CASCADE, así que el cambio se propaga solo a todas las OT de la unidad.
// - Si la patente nueva ya pertenece a OTRA unidad, se rechaza (no se fusionan unidades).
// - Si la patente que llega es igual a la guardada, no se toca ni se "normaliza": hay
//   datos viejos con formato distinto y no queremos disparar un renombre sin que nadie lo pida.
router.put('/:id', escribe, async (req, res) => {
    const fallo = (status, mensaje) => { const e = new Error(mensaje); e.status = status; return e; };
    const texto = (v) => (v === undefined || v === null ? '' : String(v).trim());
    const { telefono, correo, contacto_nombre, contacto_apellido, chasis, cuit } = req.body;
    const cuitNuevo = validarCuit(cuit); // undefined = no se envió; '' = borrar; inválido = 400
    const fiscales = datosFiscales(req.body);
    const servicio = camposServicio(req.body);
    const cliente = texto(req.body.cliente).toUpperCase();
    const unidad = texto(req.body.unidad);

    const actual = await get(`SELECT * FROM unidades WHERE id = ?`, [req.params.id]);
    if (!actual) throw fallo(404, 'Unidad no encontrada');
    if (!cliente) throw fallo(400, 'Indicá el cliente.');
    if (!unidad) throw fallo(400, 'Indicá la unidad (marca/modelo).');

    let patenteNueva = actual.patente;
    const patenteRecibida = texto(req.body.patente);
    if (patenteRecibida && patenteRecibida !== actual.patente) {
        patenteNueva = patenteRecibida.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (patenteNueva.length < 3) throw fallo(400, 'La patente es demasiado corta o tiene caracteres inválidos.');
        if (actual.patente === 'INT000') throw fallo(400, 'La unidad interna del sistema (INT000) no puede cambiar de patente.');
        if (patenteNueva !== actual.patente) {
            const duplicada = await get(
                `SELECT u.patente, c.nombre AS cliente FROM unidades u JOIN clientes c ON u.cliente_id = c.id WHERE u.patente = ? AND u.id != ?`,
                [patenteNueva, req.params.id]
            );
            if (duplicada) throw fallo(409, `Ya existe una unidad con la patente ${patenteNueva} (cliente ${duplicada.cliente}). No se puede repetir.`);
        }
    }

    await withTransaction(async () => {
        let cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [cliente]);
        if (!cli) {
            await run(`INSERT INTO clientes (nombre) VALUES (?)`, [cliente]);
            cli = await get(`SELECT id FROM clientes WHERE nombre = ?`, [cliente]);
        }
        if (cuitNuevo !== undefined) await run(`UPDATE clientes SET cuit = ? WHERE id = ?`, [cuitNuevo, cli.id]);
        await guardarFiscales(cli.id, fiscales);
        await run(`UPDATE unidades SET patente = ?, cliente_id = ?, unidad = ?, telefono = ?, correo = ?, contacto_nombre = ?, contacto_apellido = ?, chasis = COALESCE(?, chasis) WHERE id = ?`,
            [patenteNueva, cli.id, unidad, telefono || '', correo || '', contacto_nombre || '', contacto_apellido || '', chasis === undefined ? null : normalizarChasis(chasis), req.params.id]);
        if (servicio.sets.length) await run(`UPDATE unidades SET ${servicio.sets.join(', ')} WHERE id = ?`, [...servicio.params, req.params.id]);
    });

    const { n } = await get(`SELECT COUNT(*) AS n FROM ordenes WHERE patente = ?`, [patenteNueva]);
    res.json({ status: 'Unidad actualizada', patente: patenteNueva, patente_cambiada: patenteNueva !== actual.patente, ordenes_de_la_unidad: n });
});

router.delete('/:id', borra, async (req, res) => {
    // Este catch NO es boilerplate: traduce un error técnico de SQLite en un
    // mensaje entendible para el usuario, así que se mantiene. La diferencia
    // con el código anterior es que ya no arma la respuesta HTTP a mano acá
    // para el caso genérico — si no es el error de FK esperado, se relanza
    // (`throw error`) y el middleware global se encarga del 500.
    try {
        await run(`DELETE FROM unidades WHERE id = ?`, [req.params.id]);
        res.json({ status: 'Unidad eliminada' });
    } catch (error) {
        if (error.message.includes('FOREIGN KEY constraint failed')) {
            const e = new Error('No se puede eliminar la unidad porque tiene OTs asociadas. Elimine primero el historial de taller.');
            e.status = 400;
            throw e;
        }
        throw error;
    }
});

module.exports = router;
