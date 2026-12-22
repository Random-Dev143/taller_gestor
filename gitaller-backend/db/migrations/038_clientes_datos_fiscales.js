'use strict';
// Datos del cliente que necesita el presupuesto (y la factura): domicilio, Ing. Brutos y condición de venta habitual.
// Aditivo e idempotente. Contrato: migración de `dev` (22–199).
module.exports = {
    async up({ run, all }) {
        const cols = (await all(`PRAGMA table_info(clientes)`)).map(c => c.name);
        for (const [col, def] of [['domicilio', `TEXT DEFAULT ''`], ['ing_brutos', `TEXT DEFAULT ''`], ['cond_venta', `TEXT DEFAULT ''`]]) {
            if (!cols.includes(col)) await run(`ALTER TABLE clientes ADD COLUMN ${col} ${def}`);
        }
    }
};
