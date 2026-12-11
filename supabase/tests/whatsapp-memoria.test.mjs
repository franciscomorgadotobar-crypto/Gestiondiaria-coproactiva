import test from 'node:test';
import assert from 'node:assert/strict';
import {flow,metaPayload} from '../functions/_shared/whatsapp-flow.mjs';
import {aplicarHechos,claveComunidad,datosComunidad,datosContacto,detectarCorreccion,hechosCotizacion,memoriaVacia,reclamoRepeticion} from '../functions/_shared/whatsapp-memoria.mjs';
import {planMemoria} from '../functions/_shared/whatsapp-memoria-plan.mjs';

// Datos sintéticos: ningún nombre, teléfono, correo ni dirección real.
const base={fast:true,natural:true,contactPhone:'56900000000',profileName:'Ana Prueba'};
const inicio={estado:'bot',paso_actual:'inicio',datos:{},motivo:null};
const siguiente=(c,r)=>({...c,paso_actual:r.step,datos:r.data,motivo:r.motive,estado:r.state});
function turno(conv,contenido,opts={}){
  const r=flow(conv,{id:'m-'+Math.random(),tipo:'texto',contenido},[],{...base,...opts});
  assert.ok(r.replies.length<=1,'una sola respuesta por turno: '+contenido);
  for(const x of r.replies)assert.notEqual(metaPayload('56900000000',x).interactive?.type,'list');
  return r;
}
// Simula varias vueltas, actualizando la memoria igual que el worker.
function conversar(textos,{memoria={},conv=inicio,opts={}}={}){
  let c=conv,mem=memoria,version=0,r,cambios=[];
  for(const t of textos){
    r=turno(c,t,{memoria:mem,...opts});
    const pm=planMemoria(mem,version,r,{mensaje_id:'msg',conversacion_id:'conv'});
    if(pm){mem=pm.datos;version++;cambios.push(...pm.cambios);}
    c=siguiente(c,r);
  }
  return {r,c,mem,cambios};
}
const MEM_ANA=()=>conversar([
  'Hola, queremos cambiar de administración, somos 84 departamentos en San Bernardo',
  'Edificio Los Robles, Calle Ficticia 440','Sí, es mi nombre','ana@example.com','Confirmar'
]).mem;

test('"Son 84, no 80": actualiza el dato, lo marca corregido y conserva el anterior en auditoría',()=>{
  const {c,mem,cambios}=conversar(['Holi somos del comité de un cond en san bernardo, son como 80 depas y queremos cambiar al admi, cuanto cobran?','Edificio Los Robles, Calle Ficticia 440','son 84, no 80']);
  assert.equal(c.datos.unidades,84);
  assert.equal(c.datos.unidades_aproximadas,undefined);
  assert.deepEqual(c.datos.campos_corregidos,['unidades']);
  const u=mem.comunidades['los robles'].unidades;
  assert.equal(u.valor,84);assert.equal(u.estado,'corregido');assert.equal(u.version,2);
  assert.ok(cambios.some(x=>x.campo==='unidades'&&x.anterior===80&&x.nuevo===84&&x.estado==='corregido'));
  assert.ok(mem.historial.some(x=>x.anterior===80&&x.nuevo===84));
});

test('La corrección no se recita y la conversación sigue con lo que falta',()=>{
  const {r}=conversar(['Queremos cambiar de administración','Edificio Los Robles, Calle Ficticia 440, San Bernardo, 80 departamentos','perdón, son 84 deptos']);
  assert.equal(r.step,'cot_nombre_confirmar');
  assert.doesNotMatch(r.replies[0].text,/84|80/);
});

test('detectarCorreccion reconoce correcciones explícitas y no confunde negaciones de intención',()=>{
  const casos=[['Son 84, no 80',{campo:'unidades',valor:84}],['no son 80, son 84',{campo:'unidades',valor:84}],['me equivoqué, son 84 deptos',{campo:'unidades',valor:84}],
    ['perdón, mi correo correcto es otra@example.com',{campo:'email',valor:'otra@example.com'}],['corrijo: la dirección es Calle Ficticia 450',{campo:'direccion',valor:'Calle Ficticia 450'}],
    ['me equivoqué, la comuna es Recoleta',{campo:'comuna',valor:'Recoleta'}],['disculpa, el edificio se llama Los Robles II',{campo:'comunidad',valor:'Los Robles II'}]];
  for(const [t,esperado] of casos)assert.deepEqual(detectarCorreccion(t),esperado,t);
  for(const t of ['No queremos cambiar al admin','son 80','80','no','Son 80, no sé el resto','sí, son 84','gracias']) assert.equal(detectarCorreccion(t),null,t);
});

test('"Pero si ya te mandé eso": recupera el dato de mensajes anteriores en vez de volver a preguntar',()=>{
  assert.ok(reclamoRepeticion('Pero si ya te mandé eso'));
  assert.ok(reclamoRepeticion('ya te lo dije'));
  assert.ok(reclamoRepeticion('ya les di la dirección'));
  assert.ok(!reclamoRepeticion('ya quiero la cotización'));
  const conv={estado:'esperando_usuario',paso_actual:'cot_unidades',motivo:'cotizacion',datos:{servicio:'administracion',servicio_nombre:'Cambio de administración',comunidad:'Edificio Los Robles',comunidad_confirmada:true,comuna:'Recoleta',direccion:'Calle Ficticia 440',direccion_preguntada:true}};
  const r=turno(conv,'pero si ya te mandé eso',{memoria:{},textosPrevios:['Hola','el edificio tiene 3 torres de 40 deptos']});
  assert.equal(r.data.unidades,120);
  assert.equal(r.data.unidades_inferidas,true);
  assert.notEqual(r.step,'cot_unidades');
});

test('Si no encuentra el dato, se disculpa una vez y repite solo la pregunta pendiente',()=>{
  const conv={estado:'esperando_usuario',paso_actual:'cot_unidades',motivo:'cotizacion',datos:{servicio:'administracion',comunidad:'Edificio Los Robles',comunidad_confirmada:true,comuna:'Recoleta',direccion_preguntada:true,last_prompt:{text:'¿Cuántas casas o departamentos tiene aproximadamente? Puedes escribir la cantidad.',choices:[{id:'no_se',title:'No sé'}]}}};
  const r=turno(conv,'ya te lo dije',{memoria:{},textosPrevios:['Hola','queremos cotizar']});
  assert.equal(r.step,'cot_unidades');
  assert.match(r.replies[0].text,/^Disculpa, no lo encuentro en tus mensajes\. ¿Cuántas/);
  assert.deepEqual(r.replies[0].choices.map(x=>x.id),['no_se']);
});

test('Contacto que vuelve: no se le piden nombre ni correo confirmados, y se pregunta una vez por su comunidad conocida',()=>{
  const mem=MEM_ANA();
  assert.equal(datosContacto(mem).email,'ana@example.com');
  const r1=turno(inicio,'Hola, necesito cotizar administración',{memoria:mem});
  assert.equal(r1.data.nombre_confirmado,true);
  assert.equal(r1.data.email,'ana@example.com');
  // Cotizar sin servicio claro: primero el servicio.
  const c1=siguiente(inicio,r1);
  const r2=turno(c1,'Cambio de admin.',{memoria:mem});
  assert.equal(r2.step,'cot_comunidad_memoria');
  assert.equal(r2.replies[0].text,'¿La cotización es para Edificio Los Robles?');
  const r3=turno(siguiente(c1,r2),'mem_si',{memoria:mem});
  assert.equal(r3.step,'cot_confirmar','con todo vigente pasa directo al resumen');
  assert.match(r3.replies[0].text,/Unidades: 84/);
  assert.match(r3.replies[0].text,/Correo: ana@example\.com/);
});

test('Contacto que vuelve por otra comunidad: no se copian datos de la anterior',()=>{
  const mem=MEM_ANA();
  const c1=siguiente(inicio,turno(inicio,'Queremos cambiar de administración',{memoria:mem}));
  assert.equal(c1.paso_actual,'cot_comunidad_memoria');
  const r=turno(c1,'Otra comunidad',{memoria:mem});
  assert.equal(r.step,'cot_comunidad');
  assert.equal(r.data.direccion,undefined);
  assert.equal(r.data.unidades,undefined);
  // Respuesta libre con el nombre de otra comunidad también se acepta.
  const r2=turno(c1,'Condominio Las Acacias',{memoria:mem});
  assert.equal(r2.data.comunidad,'Condominio Las Acacias');
  assert.equal(r2.data.direccion,undefined);
  assert.equal(r2.data.unidades,undefined);
});

test('Contacto con dos comunidades: no pregunta por ninguna, y al nombrar una solo usa sus datos',()=>{
  let mem=MEM_ANA();
  mem=aplicarHechos(mem,hechosCotizacion({comunidad:'Condominio Las Acacias',comunidad_confirmada:true,direccion:'Pasaje Ejemplo 12',comuna:'Maipú',unidades:30}),{mensaje_id:'x'}).memoria;
  const c1=siguiente(inicio,turno(inicio,'Queremos cambiar de administración',{memoria:mem}));
  assert.equal(c1.paso_actual,'cot_comunidad');
  const r=turno(c1,'Condominio Las Acacias',{memoria:mem});
  assert.equal(r.data.direccion,'Pasaje Ejemplo 12');
  assert.equal(r.data.comuna,'Maipú');
  assert.equal(r.data.unidades,30);
  assert.notEqual(r.data.direccion,'Calle Ficticia 440');
});

test('Datos inferidos o aproximados no se reutilizan como confirmados',()=>{
  const mem=conversar(['Hola, queremos cambiar de administración, son como 80 depas','Edificio Los Robles, Calle Ficticia 440','Recoleta']).mem;
  assert.equal(mem.comunidades['los robles'].unidades.estado,'inferido');
  assert.equal(datosComunidad(mem,'los robles').unidades,undefined);
  const torres=hechosCotizacion({comunidad:'Edificio X',unidades:120,unidades_inferidas:true}).find(h=>h.campo==='unidades');
  assert.equal(torres.estado,'inferido');
});

test('aplicarHechos: un dato confirmado no se degrada y los cambios quedan auditados',()=>{
  let {memoria,cambios}=aplicarHechos(memoriaVacia(),[{ambito:'contacto',campo:'email',valor:'a@example.com',estado:'confirmado'}],{mensaje_id:'1'});
  assert.equal(cambios.length,1);
  ({memoria,cambios}=aplicarHechos(memoria,[{ambito:'contacto',campo:'email',valor:'a@example.com',estado:'inferido'}],{mensaje_id:'2'}));
  assert.equal(cambios.length,0);assert.equal(memoria.contacto.email.estado,'confirmado');
  ({memoria,cambios}=aplicarHechos(memoria,[{ambito:'contacto',campo:'email',valor:'b@example.com',estado:'confirmado',correccion:true}],{mensaje_id:'3'}));
  assert.equal(memoria.contacto.email.valor,'b@example.com');assert.equal(memoria.contacto.email.estado,'corregido');
  assert.equal(memoria.historial.at(-1).anterior,'a@example.com');
  assert.equal(claveComunidad('Edificio Los Robles'),claveComunidad('los robles'));
});

test('Sin memoria (modo apagado o sombra) el motor pide los datos como antes',()=>{
  const r=turno(inicio,'Queremos cambiar de administración, edificio Los Robles 440 en Recoleta, 80 departamentos',{memoria:null});
  assert.notEqual(r.step,'cot_comunidad_memoria');
  const mem=MEM_ANA();
  const sinUso=turno(inicio,'Queremos cambiar de administración',{memoria:null});
  assert.equal(sinUso.data.email,undefined);
  assert.ok(mem);
});

test('planMemoria solo actúa en cotizaciones y no registra nada si no hay cambios',()=>{
  assert.equal(planMemoria({},0,{motive:'residente',data:{nombre:'X',nombre_confirmado:true}},{}),null);
  assert.equal(planMemoria({},0,{motive:'cotizacion',data:{}},{}),null);
  const p=planMemoria({},3,{motive:'cotizacion',data:{email:'a@example.com'}},{mensaje_id:'m'});
  assert.equal(p.version,3);assert.equal(p.cambios[0].campo,'email');
  assert.equal(planMemoria(p.datos,4,{motive:'cotizacion',data:{email:'a@example.com'}},{}),null);
});

test('Copiloto: extrae datos del cliente sin responder y sin mezclar comunidades',async()=>{
  const {extraerHechosLibres,planCopiloto}=await import('../functions/_shared/whatsapp-copiloto.mjs');
  const h=extraerHechosLibres('Somos del Edificio Los Robles en Recoleta, son 3 torres de 40 deptos. Mi correo es ana@example.com');
  assert.deepEqual(h.map(x=>[x.campo,x.valor,x.estado]),[['email','ana@example.com','confirmado'],['nombre','Edificio Los Robles','inferido'],['comuna','Recoleta','inferido'],['unidades',120,'inferido']]);
  assert.deepEqual(extraerHechosLibres('ok gracias, quedo atento'),[]);
  const p=planCopiloto({},0,'mi correo es ana@example.com',{mensaje_id:'m'});
  assert.equal(p.datos.contacto.email.fuente,'copiloto');
  // Datos inferidos por copiloto no se reutilizan como confirmados en una cotización.
  const p2=planCopiloto({},0,'Edificio Los Robles, 80 departamentos',{});
  assert.equal(datosComunidad(p2.datos,'los robles').unidades,undefined);
});
