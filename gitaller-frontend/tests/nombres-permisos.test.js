import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NOMBRES_PERMISOS, nombrePermiso } from '../src/utils/nombresPermisos.js';

test('todo permiso del seed tiene nombre legible', () => {
    const seed = fs.readFileSync(new URL('../../gitaller-backend/db/seed.js', import.meta.url), 'utf8');
    const claves = [...seed.matchAll(/clave: '([a-z_0-9]+)'/g)].map(m => m[1]);
    assert.ok(claves.length > 50);
    for (const c of claves) assert.ok(NOMBRES_PERMISOS[c], `falta nombre para ${c}`);
});

test('nombrePermiso con ejemplos y alternativa', () => {
    assert.equal(nombrePermiso('auditoria_verificar'), 'Verificar auditoría');
    assert.equal(nombrePermiso('os_habilitar_a'), 'Habilitar modificación de OT (1ra persona)');
    assert.equal(nombrePermiso('algo_nuevo'), 'Algo nuevo');
});
