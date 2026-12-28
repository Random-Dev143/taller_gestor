import test from 'node:test';
import assert from 'node:assert/strict';
import { etapaOt } from '../src/utils/facturacion.js';

const todos = () => true;
const ninguno = () => false;
const base = { ot: '1', controlada: 0, cuenta_corriente: 0, factura_nro: null, entregada_en: null };

test('sin controlar: Controlar (verde); sin permiso queda deshabilitado pero conserva el color', () => {
    assert.deepEqual(etapaOt(base, todos, true), { clave: 'controlar', texto: 'Controlar', color: 'verde', habilitado: true, permisos: ['ot_controlar'] });
    assert.equal(etapaOt(base, ninguno, true).habilitado, false);
    assert.equal(etapaOt(base, todos, false).habilitado, false);   // solo el jefe de taller controla
    assert.equal(etapaOt(base, ninguno, true).color, 'verde');
});

test('controlada sin factura y sin cuenta corriente: Facturar (violeta)', () => {
    const e = etapaOt({ ...base, controlada: 1 }, todos);
    assert.equal(e.clave, 'facturar'); assert.equal(e.color, 'violeta'); assert.equal(e.habilitado, true);
    assert.equal(etapaOt({ ...base, controlada: 1 }, ninguno).habilitado, false);
});

test('con cuenta corriente o ya facturada: Entregar (azul)', () => {
    assert.equal(etapaOt({ ...base, controlada: 1, cuenta_corriente: 1 }, todos).clave, 'entregar');
    const e = etapaOt({ ...base, controlada: 1, factura_nro: 'A-0001-1' }, todos);
    assert.equal(e.clave, 'entregar'); assert.equal(e.color, 'azul');
    const soloTablero = (p) => p === 'tablero_gestionar';
    assert.equal(etapaOt({ ...base, controlada: 1, cuenta_corriente: 1 }, soloTablero).habilitado, true);
    assert.equal(etapaOt({ ...base, controlada: 1, cuenta_corriente: 1 }, ninguno).habilitado, false);
});

test('entregada: con C/C sin factura queda Facturar; facturada, o sin C/C, ya no tiene pasos; anulada tampoco', () => {
    assert.equal(etapaOt({ ...base, controlada: 1, entregada_en: '2026-12-01' }, todos), null);
    assert.equal(etapaOt({ ...base, controlada: 1, cuenta_corriente: 1, entregada_en: '2026-12-01' }, todos).clave, 'facturar');
    assert.equal(etapaOt({ ...base, controlada: 1, factura_nro: 'X', entregada_en: '2026-12-01' }, todos), null);
    assert.equal(etapaOt({ ...base, anulada: 1 }, todos), null);
});

test('PDI / garantía sin trabajos del cliente: Entregar (azul) → ya entregada, Reclamado (amarillo) hasta marcarlo', () => {
  const can = () => true
  const base = { controlada: 1, reclamable: true, reclamado: false, cuenta_corriente: 0 }
  assert.equal(etapaOt(base, can).clave, 'entregar')
  const ent = { ...base, entregada_en: '2026-12-28 10:00:00' }
  assert.deepEqual(
    (({ clave, texto, color, habilitado }) => ({ clave, texto, color, habilitado }))(etapaOt(ent, can)),
    { clave: 'reclamar', texto: 'Reclamado', color: 'amarillo', habilitado: true })
  assert.equal(etapaOt({ ...ent, reclamado: true }, can), null)
  assert.equal(etapaOt(ent, (p) => p === 'tablero_gestionar').habilitado, false)
  assert.equal(etapaOt({ controlada: 1, cuenta_corriente: 0 }, can).clave, 'facturar')
})

test('garantía con parte del cliente: se factura normal y, ya entregada, falta marcar Reclamado', () => {
  const can = () => true
  const g = { controlada: 1, cuenta_corriente: 0, reclamable: false, lleva_reclamo: true, reclamado: false }
  assert.equal(etapaOt(g, can).clave, 'facturar')
  assert.equal(etapaOt({ ...g, factura_nro: 'A-1' }, can).clave, 'entregar')
  assert.equal(etapaOt({ ...g, factura_nro: 'A-1', entregada_en: '2026-12-28 10:00:00' }, can).clave, 'reclamar')
  assert.equal(etapaOt({ ...g, factura_nro: 'A-1', entregada_en: '2026-12-28 10:00:00', reclamado: true }, can), null)
})

test('OT de arrastre (facturada por fuera, se importa más adelante): sin paso pendiente', () => {
  const can = () => true
  assert.equal(etapaOt({ controlada: 1, cuenta_corriente: 1, entregada_en: '2026-08-10 10:00:00', arrastre: true }, can), null)
})
