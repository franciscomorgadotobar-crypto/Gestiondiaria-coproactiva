import test from 'node:test';
import assert from 'node:assert/strict';
import { auditarPlan, esCritico, planSeguro, senalesInterlocutor } from '../functions/_shared/whatsapp-auditor.mjs';

const conv = (datos = {}, paso = 'cot_comuna') => ({ paso_actual: paso, datos });
const plan = (...textos) => ({ step: 'cot_direccion', data: {}, replies: textos.map(text => ({ text })) });
const cats = h => h.map(x => x.categoria);

test('bloquea montos, promesas no confirmadas y detalles internos', () => {
  for (const t of ['El valor es $450.000 mensuales', 'Serían 12 UF al mes', 'Ya te enviamos la propuesta por correo', 'Revisé la base de datos y no aparece']) {
    assert.ok(esCritico(auditarPlan(plan(t), { conversacion: conv() })), t);
  }
  assert.equal(esCritico(auditarPlan(plan('Ya te enviamos la propuesta'), { conversacion: conv(), accionesConfirmadas: true })), false);
});

test('detecta preguntas por datos ya confirmados', () => {
  const h = auditarPlan(plan('¿En qué comuna está la comunidad?'), { conversacion: conv({ comuna: 'Buin' }) });
  assert.ok(cats(h).includes('pregunta_dato_conocido'));
  assert.deepEqual(auditarPlan(plan('¿En qué comuna está la comunidad?'), { conversacion: conv({}) }), []);
  // Unidades inferidas no cuentan como conocidas: preguntar está bien.
  assert.deepEqual(auditarPlan(plan('¿Cuántas casas o departamentos tiene aproximadamente?'), { conversacion: conv({ unidades: 80, unidades_inferidas: true }) }), []);
});

test('respuestas múltiples, saludo repetido y ciclo genérico', () => {
  assert.ok(cats(auditarPlan(plan('Uno', 'Dos'), { conversacion: conv() })).includes('respuestas_multiples'));
  // Aviso de emergencia + derivación es la excepción aprobada.
  assert.ok(!cats(auditarPlan(plan('Si hay peligro inmediato para personas, contacta a los servicios de emergencia.', 'Lo derivaremos.'), { conversacion: conv() })).includes('respuestas_multiples'));
  assert.ok(cats(auditarPlan(plan('Hola, ¿en qué te ayudo?'), { conversacion: conv({}, 'motivo') })).includes('saludo_repetido'));
  const g = 'Claro, ¿en qué podemos ayudarte? Cuéntanos un poco más.';
  assert.ok(cats(auditarPlan(plan(g), { conversacion: conv({ last_prompt: { text: '¡Hola! Te damos la bienvenida a Coproactiva. ¿En qué podemos ayudarte?' } }, 'motivo') })).includes('ciclo_generico'));
});

test('señales del interlocutor y plan seguro', () => {
  assert.deepEqual(senalesInterlocutor('ya te dije eso'), ['frustracion']);
  assert.deepEqual(senalesInterlocutor('no, eso no es correcto'), ['correccion']);
  assert.deepEqual(senalesInterlocutor('Calle Ficticia 440'), []);
  const s = planSeguro({ step: 'cot_comuna', state: 'esperando_usuario', action: 'prospecto', data: { a: 1 }, replies: [{ text: '$1' }] });
  assert.equal(s.state, 'derivada');
  assert.equal(s.action, null);
  assert.equal(s.replies.length, 1);
  assert.deepEqual(s.data, { a: 1 });
});

test('la bienvenida tras «menu» (paso retomar) no cuenta como saludo repetido', () => {
  assert.deepEqual(auditarPlan(plan('¡Hola! Te damos la bienvenida a Coproactiva. ¿En qué podemos ayudarte?'), { conversacion: conv({}, 'retomar') }), []);
});
