'use strict';
// Paquete de cierre mensual: reúne en una sola respuesta lo que el contador necesita de un mes.
const { all, get } = require('../../db/connection');
const conta = require('./contabilidad.service');
const compras = require('../compras/compras.service');
const tesoreria = require('../tesoreria/tesoreria.service');
const finanzas = require('../finanzas/finanzas.service');

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const fail = (status, message) => Object.assign(new Error(message), { status });

async function paqueteMensual(periodo) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo || '')) throw fail(400, 'El período tiene que ser AAAA-MM.');
    const desde = `${periodo}-01`;
    const hasta = (await get(`SELECT date(?, '+1 month', '-1 day') AS d`, [desde])).d;
    await conta.sincronizar();
    const [ventas, comprasIva, posicion, diario, balance, resultados, tes, deudores, proveedores, cheques, arqueos] = await Promise.all([
        conta.libroIvaVentas(periodo), conta.libroIvaCompras(periodo), conta.posicionIva(periodo), conta.diario({ desde, hasta, limite: 5000 }),
        conta.sumasYSaldos({ desde, hasta }), conta.estadoResultados({ desde, hasta }), tesoreria.listarTesorerias({ incluir_inactivas: true }),
        finanzas.deudores(), compras.proveedoresConSaldo(), tesoreria.listarCheques({ limite: 2000 }), tesoreria.listarArqueos({ desde, hasta })
    ]);
    const cuentas = await conta.listarCuentas();
    const saldos = new Map(balance.filas.map((f) => [f.id, f]));
    const periodoEstado = (await conta.listarPeriodos()).find((p) => p.periodo === periodo);
    // Saldos de cada caja y banco al cierre del mes
    const tesoreriaCierre = [];
    for (const t of tes) tesoreriaCierre.push({ id: t.id, tipo: t.tipo, nombre: t.nombre, saldo_cierre: await tesoreria.saldoDe(t, hasta) });
    return { periodo, desde, hasta, estado: periodoEstado?.estado || 'abierto', iva_ventas: ventas, iva_compras: comprasIva, posicion_iva: posicion, diario, balance, resultados,
        tesoreria: tesoreriaCierre, arqueos, cheques_en_cartera: cheques.filter((c) => c.tipo === 'recibido' && c.estado === 'cartera'), cheques_emitidos_pendientes: cheques.filter((c) => c.tipo === 'emitido' && c.estado === 'pendiente'),
        clientes_con_saldo: deudores.map((d) => ({ nombre: d.nombre, cuit: d.cuit, saldo: d.saldo, vencido: d.vencido })), proveedores_con_saldo: proveedores,
        cuentas_con_saldo: cuentas.filter((c) => saldos.has(c.id)).length, sin_contabilizar: conta.estadoSincronizacion().errores };
}
module.exports = { paqueteMensual };
