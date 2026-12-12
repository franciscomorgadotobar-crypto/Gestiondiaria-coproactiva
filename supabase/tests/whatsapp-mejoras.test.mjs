import test from 'node:test';
import assert from 'node:assert/strict';
import { flow, COMUNAS_RM, direccionValida } from '../functions/_shared/whatsapp-flow.mjs';
import { ocultarDatos, validarComprension, validarRespuesta, comprenderMensaje, armarConsulta, RESPUESTA_ROBOT, ESQUEMA, llamadorGroq } from '../functions/_shared/whatsapp-comprension.mjs';

function sesion({paso='inicio',motivo=null,datos={},mejoras=true}={}) {
 let c={estado:'bot',paso_actual:paso,datos,motivo};
 return {
  get c(){return c;},
  say(v,{tipo='texto',comprension=null}={}){
   const r=flow(c,{tipo,contenido:v},[],{fast:true,natural:true,mejoras,comprension,profileName:'Ana Pérez',contactPhone:'56900000000'});
   c={...c,estado:r.state,paso_actual:r.step,datos:r.data,motivo:r.motive};return r;
  }
 };
}
const enCotizacion=(o={})=>sesion({paso:'cot_comunidad',motivo:'cotizacion',datos:{servicio:'asesoria',servicio_nombre:'Asesoría',nombre:'Ana Pérez'},...o});
const textos=r=>r.replies.map(x=>x.text).join('\n');

test('una frase no se guarda como nombre de la comunidad ni como comuna',()=>{
 const s=enCotizacion();
 let r=s.say('Somos una inmobiliaria');
 assert.equal(s.c.datos.comunidad,undefined);assert.equal(s.c.datos.rol,'Inmobiliaria');assert.equal(r.step,'cot_comunidad');
 assert.match(textos(r),/Gracias por contarnos/);
 r=s.say('Dije que somos una inmobiliaria');
 assert.equal(s.c.datos.comunidad,undefined);assert.match(textos(r),/hablar con una persona/);
});
test('la pregunta de si es un robot recibe una respuesta honesta y no se guarda como dato',()=>{
 const s=enCotizacion({paso:'cot_direccion',datos:{servicio:'asesoria',servicio_nombre:'Asesoría',comunidad:'Los Aromos',comuna:'Ñuñoa'}});
 const r=s.say('Tu eres un robot?');
 assert.equal(s.c.datos.direccion,undefined);assert.ok(textos(r).startsWith(RESPUESTA_ROBOT));assert.doesNotMatch(textos(r),/soy (?:una )?persona/i);
});
test('una pregunta durante la cotización se reconoce y se sigue sin guardar nada',()=>{
 const s=enCotizacion({paso:'cot_comuna',datos:{servicio:'administracion',servicio_nombre:'Cambio de administración',comunidad:'Los Aromos'}});
 const r=s.say('¿Cómo se hace el cambio de administración?');
 assert.equal(s.c.datos.comuna,undefined);assert.match(textos(r),/persona del equipo/);assert.match(textos(r),/comuna/);
});
test('las unidades aceptan una frase con número y no repiten la misma pregunta sin explicar',()=>{
 const base={servicio:'asesoria',servicio_nombre:'Asesoría',comunidad:'Los Aromos',comuna:'Ñuñoa',direccion:'Los Aromos 245',direccion_preguntada:true};
 let s=enCotizacion({paso:'cot_unidades',datos:{...base}});
 s.say('son como 30');assert.equal(s.c.datos.unidades,30);
 s=enCotizacion({paso:'cot_unidades',datos:{...base}});
 const r1=s.say('No');assert.match(textos(r1),/no logré tomar ese dato/i);
 const r2=s.say('Cotizar');assert.match(textos(r2),/por ejemplo: 40/);
 const r3=s.say('mmm');assert.equal(r3.state,'derivada');assert.match(textos(r3),/persona de Coproactiva/);
});
test('los botones y respuestas válidas siguen el camino de siempre',()=>{
 const base={servicio:'asesoria',servicio_nombre:'Asesoría',comunidad:'Los Aromos',comuna:'Ñuñoa',direccion:'Los Aromos 245',direccion_preguntada:true};
 const s=enCotizacion({paso:'cot_unidades',datos:{...base}});
 s.say('no_se',{tipo:'interaccion'});assert.equal(s.c.datos.unidades,null);
 const t=enCotizacion();t.say('Condominio Los Aromos, Los Aromos 245');assert.equal(t.c.datos.comunidad,'Condominio Los Aromos');assert.equal(t.c.datos.direccion,'Los Aromos 245');
});
test('la comprensión del modelo responde la pregunta y luego pide el dato que falta',()=>{
 const s=enCotizacion();
 const comprension={tipo:'pregunta',datos:{rol:'inmobiliaria'},respuesta:'Sí, también apoyamos a inmobiliarias con la primera administración de sus proyectos.'};
 const r=s.say('¿Trabajan con inmobiliarias?',{comprension});
 assert.match(textos(r),/^Sí, también apoyamos/);assert.match(textos(r),/nombre y la dirección/);assert.equal(s.c.datos.comunidad,undefined);
});
test('los datos que entiende el modelo se guardan solo si pasan la validación',()=>{
 const s=enCotizacion();
 s.say('es el edificio Mirador del Parque en Ñuñoa, tiene 40 deptos',{comprension:{tipo:'dato',datos:{comunidad:'Mirador del Parque',comuna:'Ñuñoa',unidades:40},respuesta:null}});
 assert.equal(s.c.datos.comunidad,'Mirador del Parque');assert.equal(s.c.datos.comuna,'Ñuñoa');assert.equal(s.c.datos.unidades,40);
 const t=enCotizacion();
 t.say('Somos una inmobiliaria',{comprension:{tipo:'dato',datos:{comunidad:'Somos una inmobiliaria'},respuesta:null}});
 assert.equal(t.c.datos.comunidad,undefined);
});
test('pedir una persona durante la cotización deriva la conversación',()=>{
 const s=enCotizacion();const r=s.say('prefiero que me llame alguien',{comprension:{tipo:'humano',datos:{},respuesta:null}});
 assert.equal(r.state,'derivada');
});
test('sin las mejoras activas el flujo se comporta como antes',()=>{
 const s=enCotizacion({mejoras:false});s.say('Somos una inmobiliaria');assert.equal(s.c.datos.comunidad,'Somos una inmobiliaria');
});
test('un mensaje sin asunto muestra opciones de inmediato y no repite la misma pregunta',()=>{
 const s=sesion();s.say('Hola');
 const r1=s.say('Buenas tardes, tengo una duda');assert.match(textos(r1),/cuál es tu duda/);assert.equal(r1.replies[0].choices,undefined);
 const r1b=s.say('es sobre algo');assert.equal(r1b.replies[0].choices.length,3);
 const r2=s.say('nada en especial');assert.equal(r2.step,'humano_motivo');assert.match(textos(r2),/tu nombre/);
 const r3=s.say('Soy Ana, quiero saber cuánto cobran');assert.equal(r3.state,'derivada');
});
test('un saludo a mitad de la cotización dice en qué quedamos',()=>{
 const s=enCotizacion({paso:'cot_comuna',datos:{servicio:'asesoria',servicio_nombre:'Asesoría',comunidad:'Los Aromos'}});
 const r=s.say('hola');assert.equal(r.step,'retomar');assert.match(textos(r),/cotización/);
});
test('los datos personales se ocultan antes de enviarse al modelo',()=>{
 const t=ocultarDatos('Soy Ana, ana.perez@correo.cl, +56 9 1234 5678, RUT 12.345.678-9');
 assert.doesNotMatch(t,/ana\.perez|1234 5678|12\.345/);assert.match(t,/\[correo\].*\[numero\].*\[rut\]/);
 assert.doesNotMatch(armarConsulta({paso:'cot_email',mensaje:'mi correo es a@b.cl'}),/a@b\.cl/);
});
test('la validación descarta datos inventados, precios y frases que dicen ser humano',()=>{
 const v=validarComprension({tipo:'dato',datos:{comunidad:'Los Robles',comuna:'Marte',unidades:99,nombre:null,servicio:'x',direccion:'Calle Falsa 123',rol:null},respuesta:null},{mensaje:'es en Ñuñoa',comunas:COMUNAS_RM,direccionValida});
 assert.deepEqual(v.datos,{});
 assert.equal(validarRespuesta('La administración cuesta 0,5 UF por unidad.'),null);
 assert.equal(validarRespuesta('Soy una persona del equipo, no te preocupes.'),null);
 assert.equal(validarRespuesta('Revisa www.otro.cl'),null);
 assert.ok(validarRespuesta('Sí, administramos condominios de casas y edificios.'));
 const robot=validarComprension({tipo:'pregunta',datos:{},respuesta:'Claro que no, soy humano.'},{mensaje:'¿eres un robot?'});
 assert.equal(robot.respuesta,RESPUESTA_ROBOT);
});
test('si el modelo falla o responde algo inválido, el flujo sigue con sus reglas',async()=>{
 assert.equal(await comprenderMensaje(async()=>{throw new Error('caído');},{paso:'cot_comuna',mensaje:'Ñuñoa'}),null);
 assert.equal(await comprenderMensaje(async()=>'no es json',{paso:'cot_comuna',mensaje:'Ñuñoa'}),null);
 const ok=await comprenderMensaje(async(sistema,consulta,esquema)=>{assert.match(sistema,/asistente virtual/);assert.equal(esquema,ESQUEMA);return JSON.stringify({tipo:'dato',datos:{comunidad:null,direccion:null,comuna:'Ñuñoa',unidades:null,nombre:null,servicio:null,rol:null},respuesta:null});},{paso:'cot_comuna',mensaje:'en Ñuñoa',comunas:COMUNAS_RM,direccionValida});
 assert.equal(ok.datos.comuna,'Ñuñoa');
});
test('el llamador de Groq envía el texto oculto y no se crea sin clave',async()=>{
 assert.equal(llamadorGroq(''),null);
 let body;const llamar=llamadorGroq('k',async(url,init)=>{body=JSON.parse(init.body);return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};});
 await llamar('sistema',armarConsulta({paso:'cot_email',mensaje:'escríbeme a x@y.cl'}));
 assert.doesNotMatch(JSON.stringify(body),/x@y\.cl/);assert.equal(body.response_format.type,'json_object');
});
test('las mejoras quedan apagadas salvo para los números habilitados',async()=>{
 const env={};const previo=globalThis.Deno;globalThis.Deno={env:{get:k=>env[k]}};
 try{
  const { mejorasActivas, crearLlamador }=await import('../functions/_shared/whatsapp-modelo.ts');
  assert.equal(mejorasActivas('56911112222'),false);
  env.WHATSAPP_MEJORAS_MODO='numeros';env.WHATSAPP_MEJORAS_NUMEROS='+56 9 1111 2222, 56933334444';
  assert.equal(mejorasActivas('56911112222'),true);assert.equal(mejorasActivas('56955556666'),false);
  env.WHATSAPP_MEJORAS_MODO='todos';assert.equal(mejorasActivas('56955556666'),true);
  delete env.WHATSAPP_MEJORAS_MODO;delete env.WHATSAPP_MEJORAS_NUMEROS;
  globalThis.WHATSAPP_MEJORAS={modo:'numeros',numeros:'56977778888'};
  try{assert.equal(mejorasActivas('56977778888'),true);assert.equal(mejorasActivas('56955556666'),false);
   env.WHATSAPP_MEJORAS_MODO='apagado';assert.equal(mejorasActivas('56977778888'),false);delete env.WHATSAPP_MEJORAS_MODO;}
  finally{delete globalThis.WHATSAPP_MEJORAS;}
  assert.equal(await crearLlamador(),null);
  env.GROQ_API_KEY='k';assert.equal(typeof await crearLlamador(),'function');
 }finally{globalThis.Deno=previo;}
});

test('"¿Qué hacen?" responde con los servicios y "soy una inmobiliaria" lleva a primera administración',()=>{
 const s=sesion({paso:'motivo'});
 let r=s.say('Que hacen?');
 assert.equal(r.step,'info_servicios');assert.match(textos(r),/administramos edificios y condominios/);
 r=s.say('Soy una inmobiliaria');
 assert.equal(r.step,'info_cotizar');assert.equal(s.c.datos.servicio_info,'primera_administracion');
 assert.match(textos(r),/primera administración/);assert.doesNotMatch(textos(r),/Buscas información sobre nuestros servicios/);
 r=s.say('info_si');
 assert.equal(s.c.motivo,'cotizacion');assert.equal(s.c.datos.servicio,'primera_administracion');
});
test('una constructora que escribe directo también llega a primera administración',()=>{
 const s=sesion({paso:'motivo'});
 const r=s.say('Hola, somos una constructora con un edificio nuevo en Ñuñoa');
 assert.equal(r.step,'info_cotizar');assert.equal(s.c.datos.servicio_info,'primera_administracion');
});
test('antes de pasar a una persona se pide contexto una sola vez',()=>{
 const s=sesion({paso:'info_cotizar',datos:{servicio_info:'primera_administracion',recepcion_contexto:'Soy una inmobiliaria'}});
 let r=s.say('humano');
 assert.equal(r.step,'humano_motivo');assert.notEqual(r.state,'derivada');assert.match(textos(r),/inmobiliaria y el proyecto/);
 r=s.say('Soy Juan, de Inmobiliaria Los Robles, proyecto Altos del Parque');
 assert.equal(r.state,'derivada');assert.match(s.c.datos.descripcion,/Altos del Parque/);assert.match(s.c.datos.descripcion,/Soy una inmobiliaria/);
 assert.match(textos(r),/dejé tu mensaje al equipo de Coproactiva/);
});
test('con suficiente contexto previo se pasa a una persona sin preguntar de nuevo',()=>{
 const s=sesion({paso:'motivo',datos:{recepcion_contexto:'Necesito hablar sobre el cobro del gasto común de noviembre porque me llegó duplicado en la boleta'}});
 const r=s.say('humano');
 assert.equal(r.state,'derivada');
});
test('sin las mejoras, "soy una inmobiliaria" y el botón de persona siguen como antes',()=>{
 const s=sesion({paso:'info_cotizar',datos:{servicio_info:'administracion'},mejoras:false});
 const r=s.say('humano');
 assert.equal(r.state,'derivada');assert.doesNotMatch(textos(r),/una persona te responderá/);
});

test('"tengo una duda" pregunta directo cuál es, y la duda siguiente se atiende normalmente',()=>{
 const s=sesion({paso:'motivo'});
 let r=s.say('Tengo una duda');
 assert.match(textos(r),/cuál es tu duda/);assert.doesNotMatch(textos(r),/Buscas información/);
 r=s.say('Que hacen?');assert.equal(r.step,'info_servicios');
});
