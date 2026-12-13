import test from 'node:test';
import assert from 'node:assert/strict';
import { auditarPlan, senalesInterlocutor } from '../functions/_shared/whatsapp-auditor.mjs';

const redundancias = (text, data, anteriores = {}) => auditarPlan(
  { step: 'cot_direccion', data, replies: [{ text }] },
  { conversacion: { paso_actual: 'cot_direccion', datos: anteriores } }
).filter(x => x.categoria === 'pregunta_dato_conocido');

test('auditor detecta dirección capturada en el lote actual', () => {
  assert.equal(redundancias('¿Me puedes indicar la dirección?', { direccion: 'Calle Ejemplo 123' }).length, 1);
});
test('auditor detecta cantidad de departamentos ya entregada', () => {
  assert.equal(redundancias('¿Cuántos deptos tienen?', { unidades: 80 }).length, 1);
});
test('unidades inferidas o no válidas no bloquean una pregunta necesaria', () => {
  assert.equal(redundancias('¿Cuántos departamentos tienen?', { unidades: 80, unidades_inferidas: true }).length, 0);
  assert.equal(redundancias('¿Cuántas unidades tienen?', { unidades: 0 }).length, 0);
});
test('dato anterior explícitamente eliminado no se considera conocido', () => {
  assert.equal(redundancias('¿Cuál es la dirección?', { direccion: null }, { direccion: 'Calle Ejemplo 123' }).length, 0);
});
test('datos confirmados anteriores siguen protegidos', () => {
  assert.equal(redundancias('¿Cuál es tu correo?', {}, { email: 'ejemplo@example.invalid', email_preguntado: true }).length, 1);
});
test('comunidad no confirmada sigue requiriendo aclaración', () => {
  assert.equal(redundancias('¿Cómo se llama la comunidad?', { comunidad: 'Ejemplo', comunidad_confirmada: false }).length, 0);
});
test('señales coloquiales de reiteración y corrección', () => {
  for (const t of ['Ya te lo mandé', 'Ya lo envié', 'Te acabo de decir', 'Ya te lo pasé']) {
    assert.ok(senalesInterlocutor(t).includes('frustracion'), t);
  }
  for (const t of ['Me entendiste mal', 'Eso no te pedí']) {
    assert.ok(senalesInterlocutor(t).includes('correccion'), t);
  }
  assert.deepEqual(senalesInterlocutor('Te mando los datos mañana'), []);
});
