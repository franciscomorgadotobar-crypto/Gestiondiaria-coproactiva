import test from 'node:test';
import assert from 'node:assert/strict';
import { flow, TEXTO_RESIDENTE_SIN_REGISTRO } from '../functions/_shared/whatsapp-flow.mjs';

const base = { natural: true, fast: true, mejoras: true, ahora: new Date('2026-12-14T15:00:00Z'), profileName: 'Ana Pérez', contactPhone: '56900000000' };
const conv = (paso_actual = 'inicio', datos = {}) => ({ estado: 'bot', paso_actual, datos });
const contexto = { comunidad_id: 'c1', comunidad: 'Plaza Nos', unidad: 'Casa 71', residente_id: 'r1' };

test('el botón Consulta comunidad sin teléfono registrado pasa a una persona con el aviso', () => {
  const r = flow(conv('inicio', { retomado: true }), { tipo: 'interaccion', contenido: 'residente' }, [], base);
  assert.equal(r.state, 'derivada');
  assert.equal(r.step, 'humano');
  assert.match(JSON.stringify(r.replies), /no logramos validar su teléfono/);
  assert.equal(TEXTO_RESIDENTE_SIN_REGISTRO.includes('Una persona de nuestro equipo se contactará a la brevedad'), true);
});

test('decir que es residente sin teléfono registrado pasa a una persona', () => {
  const r = flow(conv('inicio'), { tipo: 'texto', contenido: 'Hola, soy residente' }, [], base);
  assert.equal(r.state, 'derivada');
  assert.match(JSON.stringify(r.replies), /no logramos validar su teléfono/);
});

test('un residente registrado sigue con su comunidad', () => {
  const r = flow(conv('inicio'), { tipo: 'texto', contenido: 'Hola, soy residente' }, [contexto], base);
  assert.notEqual(r.state, 'derivada');
  assert.doesNotMatch(JSON.stringify(r.replies), /no logramos validar/);
});

test('sin las mejoras el bot sigue como antes', () => {
  const r = flow(conv('inicio'), { tipo: 'texto', contenido: 'Hola, soy residente' }, [], { ...base, mejoras: false });
  assert.doesNotMatch(JSON.stringify(r.replies), /no logramos validar/);
});
