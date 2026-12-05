import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {completarCorreo,VARIABLES_CORREO,pendientesCorreo,validarBorradorCorreo} from '../src/lib/plantillasCorreo.js';
const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('Home principal agrupa cinco áreas y elimina Cambiar vista',()=>{
 const app=read('src/App.jsx');
 const selector=read('src/paginas/SeleccionArea.jsx');
 const catalogo=read('src/lib/selectorModulos.js');
 assert.match(app,/return <SeleccionArea \/>/);
 assert.match(selector,/areasDisponibles\(perfil\)/);
 assert.match(selector,/Home principal/);
 assert.match(selector,/Administración y ajustes/);
 assert.doesNotMatch(selector,/Cambiar vista|Por módulos|Por áreas/);
 assert.match(catalogo,/export function areasDisponibles/);
 assert.match(app,/path="\/compromisos"/);
 assert.match(app,/path="\/plantillas-correo"/);
});
test('Historial y rutas consecutivas',()=>{
 const hist=read('src/lib/historialSelector.js');
 const nav=read('src/lib/navegacion.jsx');
 const menu=read('src/componentes/PanelEscritorio.jsx');
 assert.match(hist,/return esCliente \? '\/portal' : '\/';/);
 assert.match(nav,/return navegar\('\/', \{ replace:true \}\);/);
 assert.match(menu,/navegar\('\/', \{ replace:true \}\);/);
});
test('Los compromisos registran etapas y fechas sin sobreescribirlas con checkbox',()=>{
 const c=read('src/paginas/cliente/Compromisos.jsx');
 const migration=read('../supabase/migrations/0102_compromisos_etapas_y_plantillas_correo.sql');
 assert.match(c,/supabase\.rpc\('gestiones_cambiar_estado'/);
 assert.match(c,/fecha_inicio/);
 assert.match(c,/fecha_proxima_accion/);
 assert.match(c,/fecha_cierre/);
 assert.match(c,/const Etiqueta=integrado\?'div':'details'/);
 assert.match(c,/<Etiqueta key=\{item\.id\} className=/);
 assert.match(c,/compromisos-item-integrado/);
 assert.match(c,/compromisos-historial gestiones-linea-tiempo/);
 assert.match(migration,/compromisos_transiciones/);
 assert.match(migration,/enable row level security/);
});
test('Plantillas de correo son separadas de inspecciones y personalizadas por contacto',()=>{
 const c=read('src/paginas/panel/PlantillasCorreo.jsx');
 const pipeline=read('src/paginas/panel/Pipeline.jsx');
 assert.match(c,/plantillas_correo_crm/);
 assert.match(pipeline,/plantillas_correo_crm/);
 assert.match(pipeline,/completarCorreo/);
 assert.ok(VARIABLES_CORREO.includes('{{comunidad}}'));
 const resultado=completarCorreo('Hola {{nombre}}, {{comunidad}} - {{responsable}}',
  {nombre_contacto:'María Rojas',nombre_condominio:'Santa Clara'},'Francisco');
 assert.equal(resultado,'Hola María, Santa Clara - Francisco');
});
test('Web pública continúa usando formulario seguro existente y registro en CRM',()=>{
 const endpoint=read('../supabase/functions/contacto-web-crm/index.ts');
 assert.match(endpoint,/registrar_formulario_web/);
 assert.match(endpoint,/body\.privacy!==true/);
 assert.match(endpoint,/contacto_hash/);
});

test('El catálogo fuente incorpora 33 plantillas, siete áreas y dos variantes de reunión',()=>{
 const sql=read('../supabase/migrations/0103_catalogo_plantillas_correo_coproactiva.sql');
 const json=sql.match(/jsonb_to_recordset\('([\s\S]*?)'::jsonb\)/)?.[1];
 assert.ok(json,'La migración conserva todos los textos originales');
 const entradas=JSON.parse(json.replace(/''/g,"'"));
 assert.equal(entradas.length,33);
 assert.equal(new Set(entradas.map(p=>p.codigo)).size,33);
 assert.equal(new Set(entradas.map(p=>p.categoria)).size,7);
 assert.deepEqual(entradas.filter(p=>p.sugerida).map(p=>p.codigo),['24','25','26','33']);
 assert.equal(entradas.find(p=>p.codigo==='08').variantes.length,1);
 assert.match(entradas.find(p=>p.codigo==='01').cuerpo,/MINVU/);
 assert.match(entradas.find(p=>p.codigo==='33').cuerpo,/Por el momento no tenemos vacantes/);
 assert.match(sql,/on conflict \(codigo\) do nothing/);
 assert.match(sql,/codigo is null and creada_por is null/);
});
test('Plantillas mantienen variables sin inventar datos y exigen quitar instrucciones',()=>{
 const caso={nombre_contacto:'María Rojas',nombre_condominio:'Santa Clara',comuna:'San Bernardo',
  direccion:'Los Olivos 234',unidades:109};
 assert.match(completarCorreo('{{nombre}} en {{comunidad}}, {{comuna}}; {{remitente}}; {{saludo}}',caso,'Francisco'),
  /^María en Santa Clara, San Bernardo; Francisco; (Buenos días|Buenas tardes|Buenas noches)$/);
 assert.deepEqual(pendientesCorreo('Re: [asunto original]','{{fecha}}: [Opcional]'),{
  variables:['fecha'],instrucciones:['asunto original','Opcional']});
 assert.equal(validarBorradorCorreo('Hola {{comuna}}','Le solicito [completar] su respuesta').length,2);
 assert.deepEqual(validarBorradorCorreo('Confirmación','Buenas tardes.'),[]);
 const pantalla=read('src/paginas/panel/PlantillasCorreo.jsx');
 const pipeline=read('src/paginas/panel/Pipeline.jsx');
 const sender=read('../supabase/functions/correo-prospecto/index.ts');
 assert.match(pantalla,/categoriasVisibles\.map/);
 assert.match(pantalla,/adjunto_sugerido/);
 assert.match(pipeline,/supabase\.functions\.invoke\('correo-prospecto'/);
 assert.match(sender,/cc:copias\.cc,bcc:copias\.cco/);
 assert.doesNotMatch(sender,/const CCO\s*=|\[Copia CRM\]/);
 assert.doesNotMatch(sender,/const saludo=prospecto\.nombre_contacto/);
});

import {fechaEnvioPropuesta,rellenarVariablesCorreo} from '../src/lib/plantillasCorreo.js';
test('Fecha de propuesta real y variables manuales sin inventar datos',()=>{
 const enviados=[
  {estado:'enviado',asunto:'Propuesta comercial | Comunidad QA',enviado_en:'2026-11-28T14:00:00Z'},
  {estado:'enviado',asunto:'Seguimiento de propuesta',enviado_en:'2026-12-02T14:00:00Z'},
  {estado:'recibido',asunto:'Propuesta comercial',enviado_en:'2026-12-03T14:00:00Z'},
  {estado:'fallido',asunto:'Propuesta comercial',enviado_en:'2026-12-03T14:00:00Z'}
 ];
 const fecha=fechaEnvioPropuesta(enviados);
 assert.equal(fecha,'28 de noviembre de 2026');
 assert.equal(fechaEnvioPropuesta(enviados.slice(1)),'');
 assert.equal(completarCorreo('Enviamos el {{fecha_envio}}',{},'QA',{fecha_envio:fecha}),'Enviamos el '+fecha);
 assert.equal(completarCorreo('{{fecha_envio}} {{fecha}}',{},'QA'),'{{fecha_envio}} {{fecha}}');
 assert.equal(rellenarVariablesCorreo('Fecha {{ fecha_envio }} y {{hora}}',{fecha_envio:'28 de noviembre'}),'Fecha 28 de noviembre y {{hora}}');
 assert.equal(completarCorreo('{{telefono}} {{cargo}}',{telefono:'123',cargo_contacto:'Presidente'},'QA'),'123 Presidente');
});

import {buscarPlantillasCorreo,categoriasCorreo,esSeguimientoCorreo} from '../src/lib/plantillasCorreo.js';
test('Catálogo completo: búsqueda por palabras, tildes, categorías y seguimiento',()=>{
 const sql=read('../supabase/migrations/0103_catalogo_plantillas_correo_coproactiva.sql');
 const entradas=JSON.parse(sql.match(/jsonb_to_recordset\('([\s\S]*?)'::jsonb\)/)[1].replace(/''/g,"'"));
 assert.equal(buscarPlantillasCorreo(entradas).length,33);
 assert.equal(categoriasCorreo(entradas).length,7);
 assert.equal(buscarPlantillasCorreo(entradas,'cotizacion breve')[0].codigo,'11');
 assert.equal(buscarPlantillasCorreo(entradas,'propuesta seguimiento','Seguimiento')[0].codigo,'25');
 assert.equal(buscarPlantillasCorreo(entradas,'','Proveedores').length,4);
 assert.deepEqual(buscarPlantillasCorreo(entradas,'sin resultado improbable'),[]);
 assert.equal(new Set(buscarPlantillasCorreo(entradas).map(p=>p.codigo)).size,33);
 for(const p of entradas){
  for(const cuerpo of [p.cuerpo,...(p.variantes||[]).map(v=>v.cuerpo)]){
   const asunto=completarCorreo(p.asunto,{nombre_contacto:'Contacto QA',nombre_condominio:'Comunidad QA'},'QA');
   const mensaje=completarCorreo(cuerpo,{nombre_contacto:'Contacto QA',nombre_condominio:'Comunidad QA'},'QA');
   const pendientes=pendientesCorreo(asunto,mensaje);
   const encontrados=[...new Set([...String(asunto+'\n'+mensaje).matchAll(/{{\s*([\w]+)\s*}}/g)].map(m=>m[1]))];
   assert.deepEqual(pendientes.variables,encontrados,p.codigo);
   if(pendientes.variables.length)assert.ok(validarBorradorCorreo(asunto,mensaje).length>0,p.codigo);
   const valores=Object.fromEntries(encontrados.map(v=>[v,'Dato QA']));
   assert.equal(pendientesCorreo(rellenarVariablesCorreo(asunto,valores),rellenarVariablesCorreo(mensaje,valores)).variables.length,0,p.codigo);
  }
 }
});

import {fechaCalendarioCorreo,valoresCamposCorreo} from '../src/lib/plantillasCorreo.js';
test('Calendario conserva día local y formato natural para el correo',()=>{
 assert.equal(fechaCalendarioCorreo('2026-12-03'),'3 de diciembre de 2026');
 assert.equal(fechaCalendarioCorreo('2026-02-30'),'');
 assert.deepEqual(valoresCamposCorreo({fecha_envio:'2026-12-03',modalidad:'por videollamada',hora:'09:30'}),{fecha_envio:'3 de diciembre de 2026',modalidad:'por videollamada',hora:'09:30'});
});
