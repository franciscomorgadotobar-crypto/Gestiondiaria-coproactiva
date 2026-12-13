import test from 'node:test';
import assert from 'node:assert/strict';
import { flow } from '../functions/_shared/whatsapp-flow.mjs';

const base = { natural: true, fast: true, mejoras: true, ahora: new Date('2026-12-14T15:00:00Z'), profileName: 'Ana Pérez', contactPhone: '56900000000' };
const conv = (paso_actual = 'motivo', datos = {}) => ({ estado: 'bot', paso_actual, datos });
const run = (conversation, contenido, opts = base) => flow(conversation, { tipo: 'texto', contenido }, [], opts);

test('aviso de un problema pide comunidad y casa o depto en una sola pregunta', () => {
  const r = run(conv(), 'Hay una filtración de agua en el pasillo del tercer piso');
  assert.equal(r.step, 'aviso_datos');
  assert.match(JSON.stringify(r.replies), /comunidad ocurre y cuál es tu número de casa o departamento/);
  assert.doesNotMatch(JSON.stringify(r.replies), /residente, proveedor o visitante/);
});

test('con la comunidad y la unidad pasa a una persona', () => {
  const r = run(conv('aviso_datos', { descripcion: 'filtración en el pasillo', tema: 'aviso' }), 'Condominio Los Aromos, depto 304');
  assert.equal(r.state, 'derivada');
  assert.match(r.data.descripcion, /Los Aromos, depto 304/);
});

test('si la respuesta trae peligro se trata como urgente', () => {
  const r = run(conv('aviso_datos', { descripcion: 'olor raro', tema: 'aviso' }), 'Hay olor a gas y fuego en la cocina del 2do piso');
  assert.equal(r.data.urgente, true);
});

test('sin las mejoras se mantiene el camino anterior', () => {
  const r = run(conv(), 'Hay una filtración de agua en el pasillo del tercer piso', { ...base, mejoras: false });
  assert.notEqual(r.step, 'aviso_datos');
});

test('automatización comercial aprovecha lo que el cliente ya escribió', () => {
  const datos = { servicio: 'auditoria', servicio_nombre: 'Auditoría', automatizacion_manual: true, retomado: true, nombre: 'Ana Pérez' };
  const r = flow({ estado: 'esperando_usuario', paso_actual: 'cot_comunidad', motivo: 'cotizacion', datos }, { tipo: 'texto', contenido: 'Condominio Novavida, Monte de los Olivos 1604, San Bernardo' }, [], { ...base, textosPrevios: ['Somos un condominio de 500 casas'] });
  assert.equal(r.data.unidades, 500);
  assert.notEqual(r.step, 'cot_unidades');
});

test('consulta que el bot no sabe responder pasa directo al equipo', () => {
  const r = run(conv(), '¿Cuál es el horario de la piscina?');
  assert.equal(r.state, 'derivada');
  assert.match(JSON.stringify(r.replies), /Un miembro de nuestro equipo se comunicará contigo/);
  assert.doesNotMatch(JSON.stringify(r.replies), /¿Quieres que/);
});

test('botón "Sí, por favor" de un menú anterior pasa a una persona y no se trata como aviso', () => {
  const r = flow(conv('inicio', { retomado: true }), { tipo: 'interaccion', contenido: 'consulta_humano' }, [], base);
  assert.equal(r.state, 'derivada');
  assert.doesNotMatch(JSON.stringify(r.replies), /Gracias por avisarnos/);
});

test('un id de botón desconocido no se convierte en aviso', () => {
  const r = flow(conv('inicio', { retomado: true }), { tipo: 'interaccion', contenido: 'consulta_volver' }, [], base);
  assert.notEqual(r.step, 'aviso_datos');
  assert.doesNotMatch(JSON.stringify(r.replies), /Gracias por avisarnos/);
});

test('un correo suelto con un tema pendiente se anota y sigue con el equipo', () => {
  const r = flow(conv('inicio', { retomado: true, descripcion: 'No me ha llegado la boleta', tema: 'gastos_comunes' }), { tipo: 'texto', contenido: 'osmar@hotmail.com' }, [], base);
  assert.equal(r.state, 'derivada');
  assert.equal(r.data.email, 'osmar@hotmail.com');
  assert.match(JSON.stringify(r.replies), /anotamos tu correo/);
  assert.doesNotMatch(JSON.stringify(r.replies), /Buscas información/);
});

test('un correo suelto sin tema se anota y pregunta en qué ayudar', () => {
  const r = flow(conv('inicio', { retomado: true }), { tipo: 'texto', contenido: 'ana@gmail.com' }, [], base);
  assert.equal(r.data.email, 'ana@gmail.com');
  assert.match(JSON.stringify(r.replies), /anotamos tu correo\. ¿En qué te podemos ayudar/);
});
