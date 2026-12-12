import test from 'node:test';
import assert from 'node:assert/strict';
import { dentroDeHorario, textoTraspaso, acuseEspera } from '../functions/_shared/whatsapp-espera.mjs';

// Sábado 12-dic-2026 13:26 en Santiago (UTC-3) y viernes 11-dic 10:00 / 19:00.
const sabado = new Date('2026-12-12T16:26:00Z');
const viernes10 = new Date('2026-12-11T13:00:00Z');
const viernes19 = new Date('2026-12-11T22:00:00Z');
const lunes0829 = new Date('2026-12-14T11:29:00Z');
const lunes0830 = new Date('2026-12-14T11:30:00Z');
const reentrada = { es_bot: true, estado: 'entregado', respuesta: { reentrada: true } };

test('horario interno de lunes a viernes de 8:30 a 18:00 en Santiago', () => {
  assert.equal(dentroDeHorario(viernes10), true);
  assert.equal(dentroDeHorario(viernes19), false);
  assert.equal(dentroDeHorario(sabado), false);
  assert.equal(dentroDeHorario(lunes0829), false);
  assert.equal(dentroDeHorario(lunes0830), true);
});

test('el traspaso da tiempo estimado sin decir las horas', () => {
  assert.match(textoTraspaso(viernes10), /próximas horas/);
  assert.match(textoTraspaso(sabado), /fuera de horario.*próximo día hábil.*correo/s);
  for (const t of [textoTraspaso(viernes10), textoTraspaso(sabado)]) assert.doesNotMatch(t, /8:30|18|6/);
});

test('"Hablar con admin." tras el Hola nuevamente recibe confirmación', () => {
  const a = acuseEspera({ estado: 'derivada', entradas: [{ tipo: 'interaccion', contenido: 'wa_hablar_admin' }], ultimaSaliente: reentrada, fecha: sabado });
  assert.equal(a.tipo, 'boton');
  assert.match(a.text, /ya avisé al equipo.*fuera de horario.*correo/s);
});

test('"Continuar atención" y luego una pregunta: confirma una sola vez', () => {
  const a = acuseEspera({ estado: 'atencion_humana', entradas: [{ tipo: 'interaccion', contenido: 'wa_continuar_atencion' }], ultimaSaliente: reentrada, fecha: viernes10 });
  assert.match(a.text, /próximas horas/);
  const b = acuseEspera({ estado: 'atencion_humana', entradas: [{ tipo: 'texto', contenido: 'Cuales son los servicios que ofrece coproactiva?' }], ultimaSaliente: { es_bot: true, respuesta: { text: a.text, reentrada: true, acuse: true } }, fecha: viernes10 });
  assert.equal(b, null);
});

test('una consulta escrita tras el Hola nuevamente queda anotada y avisa', () => {
  const a = acuseEspera({ estado: 'atencion_humana', entradas: [{ tipo: 'texto', contenido: 'Cuales son los servicios que ofrece coproactiva?' }], ultimaSaliente: reentrada, fecha: viernes10 });
  assert.equal(a.tipo, 'texto');
  assert.equal(a.detalle, 'Cuales son los servicios que ofrece coproactiva?');
});

test('no responde si una persona ya contestó, ni a saludos sueltos, ni fuera de la espera', () => {
  const texto = [{ tipo: 'texto', contenido: 'tengo una consulta por el gasto común' }];
  assert.equal(acuseEspera({ estado: 'atencion_humana', entradas: texto, ultimaSaliente: { es_bot: false, respuesta: null } }), null);
  assert.equal(acuseEspera({ estado: 'derivada', entradas: [{ tipo: 'texto', contenido: 'Ok' }], ultimaSaliente: reentrada }), null);
  assert.equal(acuseEspera({ estado: 'bot', entradas: texto, ultimaSaliente: reentrada }), null);
  assert.equal(acuseEspera({ estado: 'derivada', entradas: texto, ultimaSaliente: null }), null);
});
