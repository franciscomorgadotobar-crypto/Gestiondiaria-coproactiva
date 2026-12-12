import test from 'node:test';
import assert from 'node:assert/strict';
import { flow } from '../functions/_shared/whatsapp-flow.mjs';

const opts = (extra = {}) => ({ fast: true, natural: true, mejoras: true, profileName: 'Alejandro Morgado', contactPhone: '56900000000', ...extra });
const conv = datos => ({ estado: 'bot', paso_actual: 'inicio', datos });
const msg = contenido => ({ tipo: 'texto', contenido });

test('al encender el bot no vuelve a preguntar el servicio ya conversado', () => {
  const r = flow(conv({ retomado: true }), msg('Necesitamos mejorar la administración del condominio'), [], opts({
    textosPrevios: ['Cuales son los servicios que ofrece coproactiva?', 'Auditoria y asesoría'],
  }));
  assert.equal(r.data.servicio, 'auditoria');
  assert.doesNotMatch(JSON.stringify(r.replies), /Qué servicio necesitas/);
});

test('conserva la comunidad que ya se sabía', () => {
  const r = flow(conv({ retomado: true, servicio: 'auditoria', comunidad: 'Edificio Los Robles' }), msg('Quiero cotizar'), [], opts());
  assert.equal(r.data.comunidad, 'Edificio Los Robles');
  assert.equal(r.data.servicio, 'auditoria');
});

test('sin encender el bot de nuevo no usa mensajes viejos', () => {
  const r = flow(conv({}), msg('Necesitamos mejorar la administración del condominio'), [], opts({ textosPrevios: ['Auditoria y asesoría'] }));
  assert.notEqual(r.data.servicio, 'auditoria');
});
