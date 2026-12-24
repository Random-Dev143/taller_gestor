'use strict';
// db/migrations/054_reparar_finanzas.js
// Reparación: vuelve a evaluar las migraciones de Finanzas (049–053). Una base que ya había registrado alguna de ellas con una versión
// anterior de su contenido (los cambios de la 1.0.0 se fueron acumulando en las mismas migraciones) quedaba sin las tablas o columnas
// agregadas después (por ejemplo "no such table: fin_config"). Todas son idempotentes: lo que ya existe no se toca.
// Contrato: migración de `dev` (22–199), idempotente.
// require estáticos (el empaquetado de la app no admite require dinámicos).
const MIGRACIONES = [
    require('./049_finanzas'),
    require('./050_contabilidad'),
    require('./051_tesoreria_compras'),
    require('./052_mostrador_rentabilidad'),
    require('./053_presupuesto_ot')
];

async function up(ctx) {
    for (const m of MIGRACIONES) await m.up(ctx);
}

module.exports = { up };
