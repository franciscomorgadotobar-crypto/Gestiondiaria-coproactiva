import test from 'node:test';
import assert from 'node:assert/strict';
import { generarEscenarios } from './laboratorio/escenarios.mjs';
import { ejecutarEscenario, evaluar } from './laboratorio/ejecutar.mjs';

const escenarios = generarEscenarios();

test('el laboratorio tiene al menos 300 escenarios sintéticos y un conjunto reservado', () => {
  assert.ok(escenarios.length >= 300, 'escenarios: ' + escenarios.length);
  const reservados = escenarios.filter(e => e.conjunto === 'reservado').length;
  assert.ok(reservados >= 50, 'reservados: ' + reservados);
  assert.equal(new Set(escenarios.map(e => e.id)).size, escenarios.length);
  // Sin datos reales: correos solo de example.com y ningún teléfono.
  const texto = JSON.stringify(escenarios);
  assert.doesNotMatch(texto.replace(/@example\.com/g, ''), /@/);
  assert.doesNotMatch(texto, /\+?569\d{8}/);
});

for (const conjunto of ['entrenamiento', 'reservado']) {
  test('laboratorio, conjunto ' + conjunto + ': todos los escenarios pasan', () => {
    const fallas = [];
    for (const e of escenarios.filter(x => x.conjunto === conjunto)) {
      const f = evaluar(e, ejecutarEscenario(e));
      if (f.length) fallas.push(e.id + ': ' + f.join('; '));
    }
    assert.deepEqual(fallas, []);
  });
}
