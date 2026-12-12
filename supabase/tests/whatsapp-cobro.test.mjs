import test from 'node:test';
import assert from 'node:assert/strict';
import { flow } from '../functions/_shared/whatsapp-flow.mjs';

const base = { natural: true, fast: true, mejoras: true, ahora: new Date('2026-12-14T15:00:00Z'), profileName: 'Osmar Meza', contactPhone: '56900000000' };
const conv = (paso_actual = 'motivo', datos = {}) => ({ estado: 'bot', paso_actual, datos });
const run = (conversation, contenido) => flow(conversation, { tipo: 'texto', contenido }, [], base);

test('consulta de gastos comunes pide comunidad y casa o departamento', () => {
  const r = run(conv(), 'Quiero saber de mis gastos comun, no me ha llegado la boleta');
  assert.equal(r.step, 'cobro_datos');
  assert.match(JSON.stringify(r.replies), /número de casa o departamento/);
});

test('con comunidad y unidad pasa a una persona', () => {
  const r = run(conv('cobro_datos', { descripcion: 'boleta', tema: 'gastos_comunes' }), 'Edificio Los Robles, casa 12');
  assert.equal(r.state, 'derivada');
  assert.match(r.data.descripcion, /Los Robles, casa 12/);
});

test('una factura de proveedor no entra por gastos comunes', () => {
  const r = run(conv(), 'Les envío la factura del cobro de mantención, soy proveedor');
  assert.notEqual(r.step, 'cobro_datos');
});
