'use strict';
// Fecha real de la factura y llave para apagar la contabilidad.
//   · ot_facturacion.fecha_factura / ot_facturas.fecha_factura: día de emisión de la factura (AAAA-MM-DD). Es la que ordena «lo facturado»;
//     la fecha de carga en el sistema (facturada_en) puede ser otra. Las ya cargadas toman el día en que se cargaron.
//   · configuracion.contabilidad_activa: 1 (por defecto) | 0 = el taller no usa libros: no se registran comprobantes en la cuenta corriente
//     ni se muestran Cuentas corrientes, Compras, Tesorería ni Contabilidad. Con la factura y su fecha alcanza para los tableros.
// Contrato: migración de `dev` (22–199), idempotente, indexada. No toca `ordenes`.
async function up({ run, all }) {
    const tiene = async (tabla) => (await all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [tabla])).length > 0;
    const columnas = async (tabla) => (await all(`PRAGMA table_info(${tabla})`)).map(c => c.name);

    if (await tiene('ot_facturacion')) {
        if (!(await columnas('ot_facturacion')).includes('fecha_factura')) await run(`ALTER TABLE ot_facturacion ADD COLUMN fecha_factura TEXT`);
        await run(`UPDATE ot_facturacion SET fecha_factura = date(facturada_en, '-3 hours') WHERE fecha_factura IS NULL AND COALESCE(factura_nro, '') != '' AND facturada_en IS NOT NULL`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_facturacion_fecha_factura ON ot_facturacion(fecha_factura)`);
    }
    if (await tiene('ot_facturas')) {
        if (!(await columnas('ot_facturas')).includes('fecha_factura')) await run(`ALTER TABLE ot_facturas ADD COLUMN fecha_factura TEXT`);
        await run(`UPDATE ot_facturas SET fecha_factura = date(creado_en, '-3 hours') WHERE fecha_factura IS NULL`);
        await run(`CREATE INDEX IF NOT EXISTS idx_ot_facturas_fecha_factura ON ot_facturas(fecha_factura)`);
    }
    if (await tiene('configuracion')) {
        if (!(await columnas('configuracion')).includes('contabilidad_activa')) await run(`ALTER TABLE configuracion ADD COLUMN contabilidad_activa INTEGER DEFAULT 1`);
        await run(`UPDATE configuracion SET contabilidad_activa = 1 WHERE contabilidad_activa IS NULL`);
    }
}
module.exports = { up };
