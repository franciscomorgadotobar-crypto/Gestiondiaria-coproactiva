import test from 'node:test';
import assert from 'node:assert/strict';
import { acuseRetomada, esRetomada, describirMensaje, validarRetomada, acuseFijo } from '../functions/_shared/whatsapp-retomada.mjs';
import { acuseEspera } from '../functions/_shared/whatsapp-espera.mjs';

// Lunes 14-dic-2026 15:10 en Santiago (caso real de un proveedor) y sábado 13:26.
const lunes = new Date('2026-12-14T18:10:46Z');
const sabado = new Date('2026-12-12T16:26:00Z');
const pdf = { tipo: 'documento', contenido: '[Adjunto recibido: documento]', metadatos: { filename: 'Alpha_ficha_servicios.pdf', media_id: '1663912614599114' }, creado_en: '2026-12-14T18:10:46Z' };
const conversacion = [
  'Cliente: Hola, soy Franklyn, de Constructora Alpha. Cuando un edificio necesita pintura o una reparación, vamos a verlo sin costo.',
  'Coproactiva: Hola! Favor enviar presentación a contacto@coproactiva.cl',
];
const modelo = salida => async () => JSON.stringify(salida);

test('se reconoce una conversación retomada después de 24 horas', () => {
  assert.equal(esRetomada({ estado: 'atencion_humana', anterior: { creado_en: '2026-12-10T14:49:18Z' }, primera: pdf }), true);
  assert.equal(esRetomada({ estado: 'atencion_humana', anterior: { creado_en: '2026-12-14T10:00:00Z' }, primera: pdf }), false);
  assert.equal(esRetomada({ estado: 'bot', anterior: { creado_en: '2026-12-10T14:49:18Z' }, primera: pdf }), false);
});

test('un archivo se describe con su nombre para el modelo y el equipo', () => {
  assert.equal(describirMensaje(pdf), '[Envió un documento: Alpha_ficha_servicios.pdf]');
});

test('el proveedor que manda su ficha recibe un acuse que la entiende', async () => {
  let consulta = '';
  const llamar = async (s, q) => { consulta = q; return JSON.stringify({ tipo: 'entrega', acuse: 'Gracias, Franklyn, recibimos la ficha de servicios de Constructora Alpha', resumen: 'Franklyn (Constructora Alpha) envió la ficha de servicios que se le pidió.' }); };
  const a = await acuseRetomada({ llamar, conversacion, entradas: [pdf], fecha: lunes });
  assert.match(consulta, /Alpha_ficha_servicios\.pdf/);
  assert.match(consulta, /\[correo\]/); // el correo no llega al modelo
  assert.equal(a.modelo, true);
  assert.equal(a.tipo, 'entrega');
  assert.equal(a.text, 'Gracias, Franklyn, recibimos la ficha de servicios de Constructora Alpha. Una persona del equipo te responderá por este mismo chat en las próximas horas.');
  assert.match(a.resumen, /ficha de servicios/);
  assert.doesNotMatch(a.text, /Seguimos con ella/);
});

test('el modelo no puede prometer llamadas, plazos, precios ni opinar', () => {
  for (const acuse of ['Gracias, te llamaremos el viernes.', 'Recibimos tu ficha, nos interesa mucho.', 'Recibido, la revisamos en 2 horas.', 'Gracias, el valor de $50.000 está bien.', '¿Nos envías también tu RUT?', 'Recibido, ya aprobamos tu propuesta.'])
    assert.equal(validarRetomada({ tipo: 'entrega', acuse, resumen: 'x' }).acuse, null, acuse);
});

test('sin modelo, o con una respuesta inválida, se usa el acuse fijo', async () => {
  const sin = await acuseRetomada({ conversacion, entradas: [pdf], fecha: lunes });
  assert.equal(sin.modelo, false);
  assert.match(sin.text, /^Recibimos tu archivo, gracias\. Lo revisamos y te respondemos\. Una persona/);
  const malo = await acuseRetomada({ llamar: modelo({ tipo: 'entrega', acuse: 'Te llamo mañana a las 10', resumen: 'x' }), conversacion, entradas: [pdf], fecha: lunes });
  assert.equal(malo.modelo, false);
  const roto = await acuseRetomada({ llamar: async () => 'no es json', conversacion, entradas: [pdf], fecha: lunes });
  assert.equal(roto.modelo, false);
  const caido = await acuseRetomada({ llamar: async () => { throw new Error('sin_cupo'); }, conversacion, entradas: [pdf], fecha: lunes });
  assert.equal(caido.modelo, false);
});

test('fuera de horario el acuse dice que responden el próximo día hábil', async () => {
  const a = await acuseRetomada({ llamar: modelo({ tipo: 'seguimiento', acuse: 'Gracias por escribir de nuevo sobre la pintura del edificio', resumen: 'Pregunta cómo va.' }), conversacion, entradas: [{ tipo: 'texto', contenido: '¿Pudieron ver lo de la pintura?' }], fecha: sabado });
  assert.match(a.text, /fuera de horario.*próximo día hábil/);
  assert.match(acuseFijo([{ tipo: 'texto', contenido: 'hola, cómo va?' }], sabado), /ya dejé tu mensaje/);
});

test('un archivo tras el menú de reentrada también recibe acuse', () => {
  const reentrada = { es_bot: true, estado: 'entregado', respuesta: { reentrada: true } };
  const a = acuseEspera({ estado: 'atencion_humana', entradas: [pdf], ultimaSaliente: reentrada, fecha: lunes });
  assert.equal(a.tipo, 'archivo');
  assert.match(a.text, /Recibimos tu archivo/);
  assert.match(a.detalle, /Alpha_ficha_servicios\.pdf/);
});
