// db/migrations/029_crm_inactivos.js
// Clientes que dejaron de venir (0.1.15). Serie dev (022–199). Idempotente.
//   · configuracion.crm_inactivo_meses / crm_inactivo_visitas: cuánto sin venir y cuántas visitas previas cuentan como "venía seguido".
//   · índices para recorrer las visitas de cada cliente (unidades.cliente_id) sin escanear toda la tabla.
async function up({ run, all }) {
    const cols = async (t) => (await all(`PRAGMA table_info(${t})`)).map(c => c.name);
    if (!(await cols('configuracion')).includes('crm_inactivo_meses')) await run(`ALTER TABLE configuracion ADD COLUMN crm_inactivo_meses INTEGER DEFAULT 12`);
    if (!(await cols('configuracion')).includes('crm_inactivo_visitas')) await run(`ALTER TABLE configuracion ADD COLUMN crm_inactivo_visitas INTEGER DEFAULT 3`);
    await run(`CREATE INDEX IF NOT EXISTS idx_unidades_cliente ON unidades(cliente_id)`);
    await run(`CREATE INDEX IF NOT EXISTS idx_ordenes_cierre ON ordenes(fecha_cierre) WHERE fecha_cierre IS NOT NULL`);
}
module.exports = { up };
