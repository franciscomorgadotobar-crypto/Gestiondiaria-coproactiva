import test from 'node:test';
import assert from 'node:assert/strict';
import {siguientePaso,esperaReintento,PASOS_COTIZACION} from '../functions/_shared/agente-pasos.mjs';

test('Los pasos de la cotización se ejecutan en orden y solo se repite el que falló',()=>{
  assert.deepEqual(PASOS_COTIZACION,['propuesta','seguimiento','carpeta','borrador']);
  assert.equal(siguientePaso({}),'propuesta');
  assert.equal(siguientePaso({propuesta:{estado:'ok'}}),'seguimiento');
  assert.equal(siguientePaso({propuesta:{estado:'ok'},seguimiento:{estado:'ok'},carpeta:{estado:'error'}}),'carpeta','Drive falló: se reintenta la carpeta, no el borrador');
  assert.equal(siguientePaso({propuesta:{estado:'ok'},seguimiento:{estado:'ok'},carpeta:{estado:'ok'}}),'borrador');
  assert.equal(siguientePaso({propuesta:{estado:'ok'},seguimiento:{estado:'ok'},carpeta:{estado:'ok'},borrador:{estado:'bloqueado'}},'bloqueado'),'borrador','un bloqueo se reevalúa');
  assert.equal(siguientePaso({propuesta:{estado:'ok'},seguimiento:{estado:'ok'},carpeta:{estado:'ok'},borrador:{estado:'ok'}},'completado'),'');
});

test('Reintentos acotados con espera creciente',()=>{
  assert.equal(esperaReintento(1),'2 minutes');
  assert.equal(esperaReintento(3),'8 minutes');
  assert.equal(esperaReintento(10),'60 minutes');
});
