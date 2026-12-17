/**
 * QA renderizado del acta de recepción en el levantamiento. Datos ficticios
 * y locales: ninguna petición llega a la base real ni a Drive.
 * Verifica, en 320–1280 px: sin scroll horizontal, controles dentro del
 * margen, preguntas condicionadas a la modalidad, vínculo sugerido de Drive,
 * PDF descargable y guardado del acta en el Gestor documental.
 */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

const base=process.env.UI_QA_URL||'http://127.0.0.1:5173';
const usuarioId='aaaaaaa0-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const comunidadId='bbbbbbb0-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const controlId='ddddddd0-dddd-4ddd-8ddd-dddddddddddd';
const ahora=Math.floor(Date.now()/1000);
const token=[
  Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),
  Buffer.from(JSON.stringify({sub:usuarioId,role:'authenticated',exp:ahora+7200})).toString('base64url'),
  'firma-de-qa'
].join('.');
const user={id:usuarioId,aud:'authenticated',role:'authenticated',email:'qa@coproactiva.test',
  app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:new Date().toISOString()};
const session={access_token:token,token_type:'bearer',expires_at:ahora+7200,expires_in:7200,refresh_token:'qa-local',user};
const perfil={id:usuarioId,nombre:'QA',rol:'superadmin',activo:true,email:user.email,bottom_nav:[]};
const comunidad={id:comunidadId,nombre:'Condominio Ficticio',comuna:'Recoleta',direccion:'Calle Falsa 123',estado:'activo',latitud:null,longitud:null};
const control={id:controlId,comunidad_id:comunidadId,prospecto_id:null,estado:'en_curso',periodo:'2026-12',
  programado_para:'2026-12-17',checkin_en:'2026-12-17T13:00:00Z',checkin_precision:8,creado_en:'2026-12-17T12:00:00Z',
  reabierto_en:null,motivo_reapertura:null,destino_nombre:'Condominio Ficticio',destino_direccion:'Calle Falsa 123',
  destino_comuna:'Recoleta',destino_tipo:'comunidad',secuencial:false,plantilla_nombre:'Acta de recepción del condominio',
  responsable_nombre:'QA'};
const CC={clave:'modalidad',valores:['Cambio de administración']},CI={clave:'modalidad',valores:['Recepción inicial']};
let n=0;
const item=(grupo,texto,tipo_ingreso,config,respuesta=null,obligatorio=true)=>({
  id:'eeeeeee0-eeee-4eee-8eee-'+String(++n).padStart(12,'0'),grupo,texto,ayuda:null,orden:n,estado:null,nota:null,
  respuesta,tipo_ingreso,config:{origen:'ninguna',...config},requiere_foto:false,es_critico:false,obligatorio,plantilla_item_id:null});
const items=()=>{n=0;return [
  item('Modalidad','Modalidad de la recepción','seleccion',{clave:'modalidad',acta:true,opciones:['Recepción inicial','Cambio de administración']},{opcion:'Cambio de administración'}),
  item('Comparecientes','Personas que comparecen','personas',{clave:'comparecientes',minimo:2,calidades:['Entrega','Recibe','Asiste']},
    {personas:[{calidad:'Entrega',nombre:'Administradora Saliente SpA',rut:'76.000.000-0',rep_nombre:'Persona Uno',rep_rut:'11.111.111-1'},
               {calidad:'Recibe',nombre:'Coproactiva Administración SpA',rut:'77.000.000-0'}]}),
  item('Antecedentes y plazo','Nombramiento del primer administrador','fecha',{clave:'fecha_nombramiento',condicion:CI},null,false),
  item('Antecedentes y plazo','Fecha de corte de la entrega','fecha',{clave:'fecha_corte',condicion:CC},{fecha:'2026-12-15'},false),
  item('1. Accesos y seguridad','Portones vehiculares de acceso principal y secundario','instalacion',{origen:'ambas'},
    {cantidad:2,ubicacion:'Acceso norte',estado:'R',func:'CF',garantia:'V',garantia_vence:'2027-06-30',observacion:'Motor con ruido',responsable:'Administración saliente',plazo:'2027-01-15'}),
  item('1. Accesos y seguridad','Citofonía','instalacion',{origen:'ambas'},{no_existe:true}),
  item('12. Otras instalaciones','Otra instalación 1','instalacion',{origen:'ambas',nombre_libre:true},null,false),
  item('Archivo documental','Plan de emergencia y evacuación, con constancia de entrega a Carabineros y Bomberos','documento',
    {base:'Art. 40 Ley · art. 35 DS 7',palabras:['emergencia','evacuacion']}),
  item('Archivo documental','Libro de actas','documento',{base:'Art. 2 DS 7',palabras:['libro de actas']},{soporte:'M',estado:'P'}),
  item('Traspaso financiero y administrativo','Cuenta corriente','texto',{clave:'cuenta_corriente',lineas:2,condicion:CC},{texto:'Banco Ficticio, saldo al corte'},false),
  item('Firmas','Firma de quien entrega','firma',{calidad:'Entrega',etiqueta_nombre:'Nombre de quien entrega',pedir_rut:true}),
  item('Firmas','Firma de quien recibe','firma',{calidad:'Recibe',etiqueta_nombre:'Nombre de quien recibe',pedir_rut:true})
];};
const drive=[
  {id:'f1',nombre:'Plan de Emergencia y Evacuación 2026 - versión firmada por el comité.pdf',categoria:'administracion',creado_en:'2026-11-01T00:00:00Z'},
  {id:'f2',nombre:'Reglamento de copropiedad.pdf',categoria:'administracion',creado_en:'2026-11-01T00:00:00Z'}
];

const docId='99999999-9999-4999-8999-999999999999';
const browser=await chromium.launch({headless:true});
await mkdir('artifacts/ui',{recursive:true});
const fallas=[];
try{
 for(const ancho of [320,360,390,412,768,1280]){
  let guardado=null;
  const ctx=await browser.newContext({viewport:{width:ancho,height:900},serviceWorkers:'block',
    isMobile:ancho<650,hasTouch:ancho<650,acceptDownloads:true});
  await ctx.addInitScript(s=>localStorage.setItem('sb-sin-configurar-auth-token',JSON.stringify(s)),session);
  const filas=items();
  await ctx.route('https://sin-configurar.supabase.co/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const objeto=(req.headers().accept||'').includes('vnd.pgrst.object');
    const responder=body=>route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify(objeto&&Array.isArray(body)?(body[0]??null):body)});
    if(path.includes('/auth/v1/user'))return responder(user);
    if(path.includes('/rest/v1/perfiles'))return responder(url.searchParams.has('id')?[perfil]:[perfil]);
    if(path.includes('/rest/v1/comunidades'))return responder([comunidad]);
    if(path.includes('/rest/v1/controles_con_avance'))return responder([control]);
    if(path.includes('/rest/v1/control_items')){
      if(req.method()==='PATCH'){
        const id=url.searchParams.get('id')?.replace('eq.',''),fila=filas.find(x=>x.id===id);
        if(fila)Object.assign(fila,JSON.parse(req.postData()||'{}'));
        return responder([]);
      }
      return responder(filas);
    }
    if(path.includes('/rest/v1/drive_archivos_comunidad'))return responder(drive);
    if(path.includes('/rest/v1/documentos_gestion')){
      if(guardado&&url.searchParams.get('id')==='eq.'+docId)return responder([{id:docId,tipo:'acta_recepcion',titulo:guardado.p_titulo,
        estado:guardado.p_estado,version:1,comunidad_id:comunidadId,contexto_tipo:'comunidad',contexto_id:comunidadId,contenido:guardado.p_contenido}]);
      return responder([]);
    }
    if(path.includes('/rest/v1/documentos_versiones'))return responder([]);
    if(path.includes('/rpc/guardar_documento_con_relaciones')){
      const p=JSON.parse(req.postData()||'{}');
      guardado=p;
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(
        {id:docId,tipo:p.p_tipo,titulo:p.p_titulo,estado:p.p_estado,version:1,comunidad_id:comunidadId,contenido:p.p_contenido})});
    }
    if(path.includes('/rpc/'))return responder([]);
    if(path.includes('/storage/v1/'))return responder([]);
    if(path.includes('/functions/v1/'))return responder({});
    return responder([]);
  });
  const page=await ctx.newPage(),errores=[];
  page.on('pageerror',e=>errores.push(e.message));
  // Igual que las demás pruebas: se entra por el inicio y se navega dentro de la app.
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:/Hola/}).first().waitFor({timeout:20000});
  await page.evaluate(ruta=>{history.pushState({},'',ruta);dispatchEvent(new PopStateEvent('popstate'));},'/control/'+controlId);
  await page.getByRole('heading',{name:'Acta de recepción'}).waitFor({timeout:20000}).catch(async e=>{
    console.error(page.url(),'\n',(await page.locator('body').innerText()).slice(0,800),'\n',errores.join('\n'));throw e;});

  const revisar=async etapa=>{
    const r=await page.evaluate(()=>{
      const vw=document.documentElement.clientWidth;
      const fuera=[...document.querySelectorAll('.acta-instalacion *, .acta-personas *, .acta-drive *, .acta-generar *, .acta-grupo-opciones *')]
        .filter(el=>{const b=el.getBoundingClientRect();return b.width>0&&(b.left<0||b.right>vw+0.5);})
        .map(el=>el.tagName+'.'+el.className+' '+(el.textContent||'').slice(0,30));
      const tarjeta=document.querySelector('.acta-generar')?.getBoundingClientRect();
      return {scroll:document.documentElement.scrollWidth,vw,fuera:fuera.slice(0,5),
        margen:tarjeta?Math.min(tarjeta.left,vw-tarjeta.right):null};
    });
    if(r.scroll>r.vw)fallas.push(`${ancho}px ${etapa}: scroll horizontal ${r.scroll}>${r.vw}`);
    if(r.fuera.length)fallas.push(`${ancho}px ${etapa}: fuera del ancho → ${r.fuera.join(' | ')}`);
    if(ancho<650&&r.margen!==null&&r.margen<12)fallas.push(`${ancho}px ${etapa}: margen lateral ${r.margen}px (<12)`);
  };
  const abrir=async(categoria,pregunta)=>{
    const titulo=page.locator('.categoria-titulo',{hasText:categoria});
    if((await titulo.getAttribute('aria-expanded'))!=='true')await titulo.click();
    await page.locator('.pregunta-indice',{hasText:pregunta}).click();
  };
  await revisar('inicio');

  // Condicionales: con "Cambio de administración" no aparece la pregunta de recepción inicial.
  const antecedentes=page.locator('.categoria-titulo',{hasText:'Antecedentes y plazo'});
  assert.match(await antecedentes.innerText(),/1\/1/,'solo cuenta la pregunta de la modalidad elegida');
  await antecedentes.click();
  assert.equal(await page.locator('.pregunta-indice',{hasText:'Nombramiento del primer administrador'}).count(),0);
  assert.equal(await page.locator('.categoria-titulo',{hasText:'Traspaso financiero'}).count(),1);

  await abrir('1. Accesos y seguridad','Portones vehiculares');
  await page.locator('.acta-observacion').waitFor();
  await revisar('instalación');
  if(ancho===390||ancho===1280)await page.locator('.punto').first().screenshot({path:`artifacts/ui/acta-instalacion-${ancho}.png`});

  await page.locator('.volver-indice').click();
  await abrir('Comparecientes','Personas que comparecen');
  await page.locator('.acta-persona').first().waitFor();
  assert.equal(await page.locator('.acta-persona').count(),2);
  await revisar('comparecientes');
  if(ancho===390)await page.locator('.punto').first().screenshot({path:`artifacts/ui/acta-comparecientes-${ancho}.png`});

  await page.locator('.volver-indice').click();
  await abrir('Archivo documental','Plan de emergencia');
  const sugerido=page.locator('.acta-drive-sugeridos .boton');
  await sugerido.first().waitFor();
  assert.equal(await sugerido.count(),1,'sugiere solo el archivo que coincide');
  await revisar('archivo documental');
  if(ancho===390)await page.locator('.punto').first().screenshot({path:`artifacts/ui/acta-documento-${ancho}.png`});
  await sugerido.click();
  await page.locator('.acta-drive-sugeridos').waitFor({state:'detached'}).catch(()=>{});

  // PDF descargable desde el levantamiento.
  const [descarga]=await Promise.all([page.waitForEvent('download',{timeout:30000}),
    page.getByRole('button',{name:'Ver PDF del acta'}).click()]);
  assert.equal(descarga.suggestedFilename(),'Acta de recepcion - Condominio Ficticio.pdf');
  if(ancho===390)await descarga.saveAs('artifacts/ui/acta-recepcion-qa.pdf');

  // Guardar en el Gestor documental: tipo acta y contexto comunidad.
  const [descarga2]=await Promise.all([page.waitForEvent('download',{timeout:30000}),
    page.getByRole('button',{name:'Generar acta'}).click()]);
  assert.ok(descarga2);
  await page.getByText('Abrir en el Gestor documental').waitFor();
  assert.equal(guardado?.p_tipo,'acta_recepcion');
  assert.equal(guardado?.p_comunidad_id,comunidadId);
  assert.equal(guardado?.p_contenido?.modalidad,'cambio');
  assert.equal(guardado?.p_contenido?.documentos?.[0]?.drive?.nombre,drive[0].nombre,'el vínculo a Drive queda en el acta');
  await revisar('acta generada');
  if(ancho===390||ancho===1280)await page.locator('.acta-generar').screenshot({path:`artifacts/ui/acta-generar-${ancho}.png`});

  // El acta en el Gestor documental: resumen, pendientes y emitir bloqueado sin firmas.
  await page.getByText('Abrir en el Gestor documental').click();
  await page.locator('.acta-resumen').waitFor({timeout:20000});
  assert.match(await page.locator('.acta-resumen').innerText(),/1 de 2\s*documentos recibidos/);
  assert.ok(await page.getByRole('button',{name:'Emitir acta'}).isDisabled(),'sin dos firmas no se emite');
  const r=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,vw:document.documentElement.clientWidth}));
  if(r.scroll>r.vw)fallas.push(`${ancho}px gestor: scroll horizontal ${r.scroll}>${r.vw}`);
  if(ancho===390||ancho===1280)await page.screenshot({path:`artifacts/ui/acta-gestor-${ancho}.png`,fullPage:true});

  if(errores.length)fallas.push(`${ancho}px: errores de página → ${errores.join(' | ')}`);
  await ctx.close();
  console.log(`ok ${ancho}px`);
 }
}finally{await browser.close();}
if(fallas.length){console.error(fallas.join('\n'));process.exit(1);}
console.log('Acta de recepción: sin desbordes en 320–1280 px, condicionales, Drive, PDF y gestor verificados.');
