import test from 'node:test';
import assert from 'node:assert/strict';
import { flow, direccionValida } from '../functions/_shared/whatsapp-flow.mjs';

function sesion() {
 let c={estado:'bot',paso_actual:'inicio',datos:{},motivo:null};
 return {get c(){return c;},say(v){const r=flow(c,{tipo:'texto',contenido:v},[],{fast:true,natural:true,mejoras:true,profileName:'Ana Pérez',contactPhone:'56900000000'});c={...c,estado:r.state,paso_actual:r.step,datos:r.data,motivo:r.motive};return r;}};
}

test('la dirección con comuna al final se reconoce',()=>{
 assert.equal(direccionValida('Av. Grecia 1234 Ñuñoa'),'Av. Grecia 1234 Ñuñoa');
 assert.equal(direccionValida('Grecia 1234, Ñuñoa'),'Grecia 1234, Ñuñoa');
 assert.equal(direccionValida('Santiago'),null);
 assert.equal(direccionValida('Edificio Ñuñoa'),null);
});

test('nombre y dirección con comuna en un mensaje: no vuelve a pedir dirección ni comuna',()=>{
 const s=sesion();s.say('Quiero cotizar administración');s.say('administracion');
 const r=s.say('Edificio Los Robles, Av. Grecia 1234 Ñuñoa');
 assert.equal(r.step,'cot_unidades');assert.equal(s.c.datos.comuna,'Ñuñoa');
});

test('la dirección se pide con la comuna y la comuna no se pregunta aparte',()=>{
 const s=sesion();s.say('Quiero cotizar administración');s.say('administracion');
 const a=s.say('Edificio Los Robles');
 assert.equal(a.step,'cot_direccion');assert.match(a.replies[0].text,/comuna/);
 const b=s.say('Grecia 1234, Ñuñoa');
 assert.equal(b.step,'cot_unidades');
});

test('si la dirección no trae comuna, se pregunta solo la comuna',()=>{
 const s=sesion();s.say('Quiero cotizar administración');s.say('administracion');s.say('Edificio Los Robles');
 const r=s.say('Av. Grecia 1234');
 assert.equal(r.step,'cot_comuna');
 assert.equal(s.say('Ñuñoa').step,'cot_unidades');
});
