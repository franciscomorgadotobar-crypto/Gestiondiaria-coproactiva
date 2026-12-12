import test from 'node:test';
import assert from 'node:assert/strict';
import {flow,metaPayload} from '../functions/_shared/whatsapp-flow.mjs';
import {receptionIntent,admAmbigua,expandirAbreviaciones} from '../functions/_shared/whatsapp-ai.mjs';
import {combinarLote,esperaAcotada} from '../functions/_shared/whatsapp-lote.mjs';

// Datos sintéticos: ningún nombre, teléfono ni dirección real.
const base={fast:true,natural:true,contactPhone:'56900000000',communities:['Comunidad A','Comunidad B']};
const inicio={estado:'bot',paso_actual:'inicio',datos:{},motivo:null};
const PREGUNTA='¿Buscas cotizar administración o necesitas ayuda con tu administración actual?';
const texto=(contenido,id='m1')=>({id,tipo:'texto',contenido});
function turno(conv,contenido,opts={},contexts=[],tipo='texto'){
  const r=flow(conv,{tipo,contenido},contexts,{...base,...opts});
  for(const x of r.replies)assert.notEqual(metaPayload('56900000000',x).interactive?.type,'list');
  return r;
}
const siguiente=(c,r)=>({...c,paso_actual:r.step,datos:r.data,motivo:r.motive,estado:r.state});

test('Caso Teresa: dos mensajes agrupados reciben una sola pregunta discriminante con saludo',()=>{
  const m=combinarLote([texto('¡Hola! Necesito comunicarme con ustedes.','a'),texto('Por adm','b')]);
  assert.equal(m.contenido,'¡Hola! Necesito comunicarme con ustedes.\nPor adm');
  assert.deepEqual(m.metadatos.agrupados,['a','b']);
  const r=turno(inicio,m.contenido,{profileName:'Teresa Ejemplo'});
  assert.equal(r.replies.length,1,'un solo mensaje por lote');
  assert.equal(r.replies[0].text,'Hola, Teresa. '+PREGUNTA);
  assert.equal(r.step,'adm_aclarar');
  assert.deepEqual(r.replies[0].choices.map(c=>c.id),['cotizacion','adm_actual']);
  for(const c of r.replies[0].choices)assert.ok(c.title.length<=20,'título de botón dentro del límite de Meta');
});

test('Variantes de "adm" sin acción clara piden aclarar, no cotizan',()=>{
  for(const v of ['Por adm','por admi','x adm','tema admin','busco admin','con la admin','necesito admi','Por adm.','holi, x admin']){
    assert.equal(receptionIntent(v),'adm_ambigua',v);
    const r=turno(inicio,v,{profileName:'Teresa Ejemplo'});
    assert.equal(r.step,'adm_aclarar',v);
    assert.equal(r.replies.length,1,v);
    assert.notEqual(r.motive,'cotizacion',v);
  }
});

test('"adm" con contexto suficiente no se vuelve a preguntar',()=>{
  const r=turno(inicio,'Busco adm para edificio Calle Ficticia 440 Recoleta, 86 departamentos',{profileName:'Persona Prueba'});
  assert.equal(r.motive,'cotizacion');
  assert.equal(r.replies.length,1);
  assert.equal(r.data.direccion,'Calle Ficticia 440');
  assert.match(r.data.comuna,/Recoleta/);
  assert.equal(receptionIntent('quiero cotizar adm para mi cond'),'cotizacion');
  assert.equal(receptionIntent('hablar con admin'),'humano');
});

test('Negación: "no queremos cambiar al admin" no activa el cambio de administración',()=>{
  assert.notEqual(receptionIntent('No queremos cambiar al admin'),'cotizacion');
  const r=turno(inicio,'No queremos cambiar al admin, solo una consulta',{profileName:'Persona Prueba'});
  assert.notEqual(r.motive,'cotizacion');
});

test('Sin nombre confiable saluda sin nombre; fuera del primer contacto no saluda',()=>{
  assert.equal(turno(inicio,'Por adm',{profileName:'🙂🙂'}).replies[0].text,'Hola. '+PREGUNTA);
  assert.equal(turno(inicio,'Por adm',{profileName:''}).replies[0].text,'Hola. '+PREGUNTA);
  const enCurso={estado:'esperando_usuario',paso_actual:'motivo',datos:{},motivo:null};
  assert.equal(turno(enCurso,'por admi',{profileName:'Teresa Ejemplo'}).replies[0].text,PREGUNTA);
});

test('La respuesta a la aclaración continúa sin volver a preguntar',()=>{
  const p=turno(inicio,'Por adm',{profileName:'Teresa Ejemplo'});
  const c=siguiente(inicio,p);
  const cot=turno(c,'cotizacion',{profileName:'Teresa Ejemplo'},[],'interaccion');
  assert.equal(cot.motive,'cotizacion');
  assert.notEqual(cot.step,'adm_aclarar');
  const act=turno(c,'adm_actual',{profileName:'Teresa Ejemplo'},[],'interaccion');
  assert.equal(act.motive,'residente');
  const reconocido=turno(c,'adm_actual',{profileName:'Teresa Ejemplo'},[{unidad_id:'u',comunidad_id:'c',comunidad_nombre:'Comunidad A',numero:'405'}],'interaccion');
  assert.equal(reconocido.step,'res_libre');
  const libre=turno(c,'Quiero cotizar la administración de un condominio de 40 casas',{profileName:'Teresa Ejemplo'});
  assert.equal(libre.motive,'cotizacion');
});

test('Saludo agrupado con una solicitud no envía la bienvenida genérica',()=>{
  const m=combinarLote([texto('Hola','a'),texto('Quiero trabajar con ustedes, vivo en Maipú','b')]);
  const r=turno(inicio,m.contenido,{profileName:'Persona Prueba'});
  assert.equal(r.replies.length,1);
  assert.notEqual(r.replies[0].text,'¡Hola! Te damos la bienvenida a Coproactiva. ¿En qué podemos ayudarte?');
  assert.equal(r.motive,'postulacion');
});

test('Solo saludos agrupados reciben una sola bienvenida',()=>{
  const m=combinarLote([texto('Hola','a'),texto('Buenas tardes','b')]);
  const r=turno(inicio,m.contenido,{profileName:'Persona Prueba'});
  assert.equal(r.replies.length,1);
});

test('La agrupación solo combina textos y respeta el largo máximo',()=>{
  const boton={id:'x',tipo:'interaccion',contenido:'cotizacion'};
  assert.equal(combinarLote([texto('uno','a'),boton]).id,'a');
  assert.equal(combinarLote([texto('uno','a')]).contenido,'uno');
  assert.equal(combinarLote([]),null);
  const largo=combinarLote([texto('a'.repeat(3000),'a'),texto('b'.repeat(3000),'b')]);
  assert.equal(largo.contenido.length,3500);
  assert.equal(esperaAcotada(5000,45000),5000);
  assert.equal(esperaAcotada(5000,4000),null,'no espera si no alcanza el plazo del worker');
  assert.equal(esperaAcotada(0,45000),250);
});

test('Abreviaciones se expanden solo para interpretar',()=>{
  assert.equal(expandirAbreviaciones('cotiz adm para cond de 80 depas'),'cotizar administracion para condominio de 80 departamentos');
  assert.equal(admAmbigua('administración'),true);
  assert.equal(admAmbigua('administración de edificio en Ñuñoa'),false);
  assert.equal(receptionIntent('holi'),'saludo');
  assert.equal(receptionIntent('wena'),'saludo');
});

test('Ejemplo del manual: datos en una frase se registran sin recitarlos y se pide lo que falta',()=>{
  const v='Holi somos del comité de un cond en san bernardo, son como 80 depas y queremos cambiar al admi, cuanto cobran?';
  const r=turno(inicio,v,{profileName:'Persona Prueba'});
  assert.equal(r.motive,'cotizacion');
  assert.equal(r.data.servicio,'administracion');
  assert.equal(r.data.comuna,'San Bernardo');
  assert.equal(r.data.unidades,80);
  assert.equal(r.data.rol,'Integrante del comité');
  assert.equal(r.replies.length,1);
  assert.equal(r.replies[0].text,'Hola, Persona. Claro. ¿Cuál es el nombre y la dirección de la comunidad?');
  assert.doesNotMatch(r.replies[0].text,/San Bernardo|80/,'no repite datos entregados');
});

test('"3 torres de 40 deptos" infiere 120 unidades marcadas como aproximadas',()=>{
  const r=turno(inicio,'Quiero cotizar, son 3 torres de 40 deptos en Ñuñoa',{profileName:'Persona Prueba'});
  assert.equal(r.motive,'cotizacion');
  assert.equal(r.data.unidades,120);
  assert.equal(r.data.unidades_inferidas,true);
  assert.equal(r.data.comuna,'Ñuñoa');
});

test('Dato entregado antes de la pregunta no se vuelve a pedir',()=>{
  const p=turno(inicio,'Quiero cambiar de administrador, somos 86 departamentos en Recoleta',{profileName:'Persona Prueba'});
  let c=siguiente(inicio,p);
  const r=turno(c,'Edificio Los Robles, Calle Ficticia 123',{profileName:'Persona Prueba'});
  assert.equal(r.data.comunidad,'Edificio Los Robles');
  assert.equal(r.data.direccion,'Calle Ficticia 123');
  assert.notEqual(r.step,'cot_unidades','las unidades ya se informaron');
  assert.notEqual(r.step,'cot_comuna','la comuna ya se informó');
});

test('Riesgo dentro de un lote se atiende como urgencia',()=>{
  const m=combinarLote([texto('Hola','a'),texto('hay olor a gas en el pasillo','b')]);
  const r=turno(inicio,m.contenido,{profileName:'Persona Prueba'});
  assert.equal(r.state,'derivada');
  assert.match(r.replies.map(x=>x.text).join(' '),/emergencia/);
});

test('Comuna y dirección en frase evitan falsos positivos',async()=>{
  const {comunaEnFrase,direccionEnFrase}=await import('../functions/_shared/whatsapp-flow.mjs');
  assert.equal(comunaEnFrase('Av. La Colina 123'),null);
  assert.equal(comunaEnFrase('vivo en la florida'),'La Florida');
  assert.equal(direccionEnFrase('condominio de 40 casas'),null);
  assert.equal(direccionEnFrase('ubicado en Los Aromos 245'),'Los Aromos 245');
});
