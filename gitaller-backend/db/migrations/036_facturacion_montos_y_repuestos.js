'use strict';
// 1) Facturación con monto: se guarda cómo se repartió lo facturado (mano de obra / repuestos / cargos directos, todo sin IVA)
//    y el total, para que un cambio posterior en la OT no altere lo ya facturado.
// 2) El pedido de repuestos venía apagado de fábrica y por eso no aparecía en la OT: donde sigue apagado (nunca se tocó) se
//    pasa a "con confirmación de repuestos". Después se puede volver a cambiar en Configuración → Módulos y tiempos.
// Contrato: migración de `dev` (22–199), idempotente. No se toca `ordenes`.
module.exports = {
    async up({ run, all }) {
        const cols = (await all(`PRAGMA table_info(ot_facturacion)`)).map(c => c.name);
        for (const c of ['fact_mano_obra', 'fact_repuestos', 'fact_cargos_directos', 'fact_descuento', 'monto_neto']) {
            if (!cols.includes(c)) await run(`ALTER TABLE ot_facturacion ADD COLUMN ${c} REAL`);
        }
        await run(`UPDATE configuracion SET repuestos_modo = 'con_confirmacion' WHERE repuestos_modo = 'apagado'`);
    }
};
