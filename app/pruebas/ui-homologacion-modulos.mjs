/**
 * QA de homologación de las pantallas públicas del Home.
 * Los perfiles y respuestas se simulan localmente en Chromium; no hay
 * consultas ni modificaciones a la BD real del usuario.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const base = process.env.UI_QA_URL || 'http://127.0.0.1:5173';
const userId = 'aaaaaaa0-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ahora = Math.floor(Date.now()/1000);
const jwt = [
  Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),
  Buffer.from(JSON.stringify({sub:userId,role:'authenticated',exp:ahora+7200})).toString('base64url'),
  'firma-de-prueba-local'
].join('.');
const session = {
  access_token:jwt,token_type:'bearer',expires_in:7200,expires_at:ahora+7200,
  refresh_token:'refresh-de-prueba-local',
  user:{id:userId,aud:'authenticated',role:'authenticated',
    email:'qa-local@coproactiva.test',
    app_metadata:{provider:'email',providers:['email']},user_metadata:{},
    created_at:new Date().toISOString()}
};
// Ocho destinos visuales desde el Home único por secciones.
const areas=[
 {grupo:'Comercial',ruta:'/pipeline',heading:/Pipeline comercial/,slug:'crm'},
 {grupo:'Comercial',ruta:'/plantillas-correo',heading:/^Plantillas de correo$/,slug:'plantillas-correo'},
 {grupo:'Operaciones',ruta:'/inicio',heading:/Hola/,slug:'operacion'},
 {grupo:'Comercial',ruta:'/propiedades',heading:/Propiedades/,slug:'propiedades'},
 {grupo:'Operaciones',ruta:'/proveedores',heading:/^Agenda$/,slug:'proveedores'},
 {grupo:'Operaciones',ruta:'/whatsapp',heading:/WhatsApp/,slug:'whatsapp'},
 {grupo:'Finanzas',ruta:'/contabilidad',heading:/Contabilidad/,slug:'contabilidad'},
 {grupo:'Comercial',ruta:'/seo',heading:/SEO y Analítica/,slug:'seo'},
 {grupo:'Configuración',ruta:'/configuracion',heading:/Configuración/,slug:'configuracion'}
];

async function abrirSeccion(page,ruta,etiqueta) {
  const link=page.locator('a[href="'+ruta+'"]:visible').first();
  if(await link.count()) return link.click();
  const barra=page.locator('.barra-inferior-movil:visible').getByRole('button',{name:new RegExp('^'+etiqueta.split(' ')[0],'i')});
  if(await barra.count()) return barra.first().click();
  await page.getByRole('button',{name:'Más',exact:true}).last().click();
  await page.getByRole('dialog',{name:'Más opciones'}).getByRole('button',{name:new RegExp(etiqueta,'i')}).click();
}
await mkdir('artifacts/ui',{recursive:true});
const browser = await chromium.launch({headless:true});
try {
  for(const width of [390,1280]){
    const ctx = await browser.newContext({
      viewport:{width,height:850},isMobile:width<=390,hasTouch:width<=390,
      deviceScaleFactor:1,serviceWorkers:'block'
    });
    await ctx.addInitScript(({session})=>{
      localStorage.setItem('sb-sin-configurar-auth-token',JSON.stringify(session));
    },{session});
    let noLeidos=2,anterioresNoLeidos=3,marcadas=0,automatizaciones=0,fallarBandeja=false;
    await ctx.route('https://sin-configurar.supabase.co/**',async route=>{
      const url=route.request().url();
      if(url.includes('/rpc/whatsapp_no_leidos'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{conversation_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',total:noLeidos},{conversation_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',total:anterioresNoLeidos}].filter(x=>x.total))});
      if(url.includes('/rpc/whatsapp_marcar_leido')){const args=JSON.parse(route.request().postData());if(args.p_conv==='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'){assert.equal(args.p_orden,123);noLeidos=0;}else{assert.equal(args.p_conv,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');assert.equal(args.p_orden,100);anterioresNoLeidos=0;}marcadas++;return route.fulfill({status:200,contentType:'application/json',body:'null'});}
      if(url.includes('/rpc/whatsapp_iniciar_cotizacion')){automatizaciones++;return route.fulfill({status:200,contentType:'application/json',body:'null'});}
      if(url.includes('/rpc/whatsapp_chats')){
        const args=JSON.parse(route.request().postData()), now=new Date().toISOString();
        if(fallarBandeja&&!args.p_conv)return route.abort('failed');
        const chats=[
          {id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',contacto_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',contacto:{nombre_whatsapp:'Contacto de prueba'},estado:'atencion_humana',asignado_a:userId,motivo:'residente',ultima_interaccion:now,actividad_chat:now,ultimo_entrante:now,total:2,atenciones:[{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',estado:'cerrada',iniciada_en:'2026-12-01T10:00:00Z'},{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',estado:'atencion_humana'}],ultimo_mensaje:{tipo:'texto',direccion:'entrante',contenido:'Hola, necesito ayuda con la comunidad y tengo una consulta bastante larga.',creado_en:now}},
          {id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',contacto_id:'ffffffff-ffff-4fff-8fff-ffffffffffff',contacto:{nombre_whatsapp:'Otro contacto'},estado:'cerrada',motivo:'otro',ultima_interaccion:'2026-12-02T14:00:00Z',actividad_chat:'2026-12-02T14:00:00Z',total:2,atenciones:[{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',estado:'cerrada'}],ultimo_mensaje:{tipo:'audio',direccion:'entrante',contenido:'',creado_en:'2026-12-02T14:00:00Z'}}
        ];
        return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(args.p_conv?chats.filter(x=>x.atenciones.some(a=>a.id===args.p_conv)):chats)});
      }
      if(url.includes('/rest/v1/whatsapp_messages?')){
        const ids=new URL(url).searchParams.get('conversation_id');assert.match(ids,/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/);assert.match(ids,/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/);
        return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',conversation_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',direccion:'entrante',tipo:'imagen',contenido:'',estado:'recibido',creado_en:new Date().toISOString(),metadatos:{media_id:'12345678'},orden:123},{id:'11111111-1111-4111-8111-111111111111',conversation_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',direccion:'entrante',tipo:'texto',contenido:'Mensaje de atención anterior',estado:'recibido',creado_en:'2026-12-01T10:00:00Z',orden:100},...Array.from({length:18},(_,i)=>({id:'scroll-message-'+i,conversation_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',direccion:'saliente',tipo:'texto',contenido:'Mensaje histórico '+i+' para comprobar desplazamiento en un chat extenso.',estado:'leido',creado_en:'2026-12-01T09:00:00Z',orden:50+i}))])});
      }
      if(url.includes('/functions/v1/whatsapp-media'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,url:'https://sin-configurar.supabase.co/qa-photo.png',nombre:'QA.png',mime:'image/png',bytes:68,vence_en:Date.now()+300000})});
      if(url.endsWith('/qa-photo.png'))return route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY0kAAAAASUVORK5CYII=','base64')});
      if(url.includes('/rpc/whatsapp_config_publica'))return route.fulfill({status:200,contentType:'application/json',body:'{"habilitado":true}'});
      if(url.includes('/rest/v1/perfiles?')&&new URL(url).searchParams.get('select')==='id,nombre')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{id:userId,nombre:'QA Coproactiva'}])});
      if(url.includes('/rest/v1/perfiles?'))return route.fulfill({
        status:200,contentType:'application/json',
        body:JSON.stringify({id:userId,nombre:'QA Coproactiva',rol:'superadmin',
          activo:true,bottom_nav:[],email:'qa-local@coproactiva.test'})
      });
      if(url.includes('/auth/v1/user'))return route.fulfill({
        status:200,contentType:'application/json',body:JSON.stringify(session.user)
      });
      if(url.includes('/functions/v1/seo-propuestas'))return route.fulfill({
        status:200,contentType:'application/json',body:JSON.stringify({propuestas:[]})
      });
      if(url.includes('/functions/v1/'))return route.fulfill({
        status:200,contentType:'application/json',
        body:JSON.stringify({disponible:false,version:{conectado:false},error:'QA aislada',
          google:{disponible:false},problemas:[],paginas:[]})
      });
      return route.fulfill({status:200,contentType:'application/json',body:'[]'});
    });
    const page=await ctx.newPage();
    for(const area of areas){
      await page.goto(base+'/',{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:/Hola/}).waitFor({timeout:20000});
      const grupoHome=area.grupo==='Comercial'?'Comercial':
        area.grupo==='Operaciones'?'Operaciones de comunidades':
        area.grupo==='Finanzas'?'Gestión contable / Finanzas':null;
      if(grupoHome){
        await page.getByRole('button',{name:'Mostrar opciones de '+grupoHome}).click();
        const opcion=area.grupo==='Comercial'?'Leads y prospectos':
          area.grupo==='Operaciones'?'Panel de operaciones':'Resumen financiero';
        await page.getByRole('button',{name:opcion,exact:true}).click();
      }else{
        await page.getByRole('button',{name:'Administración y ajustes'}).click();
        await page.locator('#home-administracion').getByRole('button',{name:'Configuración',exact:true}).click();
      }
      const primera=area.grupo==='Comercial'?'/pipeline':
        area.grupo==='Operaciones'?'/inicio':
        area.grupo==='Finanzas'?'/contabilidad':'/configuracion';
      await page.waitForURL(u=>u.pathname===primera,{timeout:17000});
      if(area.ruta!==primera){
        // La homologación examina la pantalla visual sin reiniciar la PWA.
        // El recorrido real por enlaces laterales se comprueba por separado.
        await page.evaluate(destino=>{
          history.pushState(null,'',destino);
          dispatchEvent(new PopStateEvent('popstate'));
        },area.ruta);
        await page.waitForURL(u=>u.pathname===area.ruta,{timeout:17000});
      }
      await page.getByRole('heading',{name:area.heading}).first().waitFor({timeout:17000});
      const aspecto = await page.evaluate(()=>{
        const modulo=document.querySelector('.pantalla.modulo-unificado, .wa-page.modulo-unificado');
        if(!modulo)return {missing:true,ruta:location.pathname};
        const style=getComputedStyle(modulo);
        const html=document.documentElement;
        const encabezado=modulo.querySelector('.modulo-cabecera, .wa-header');
        const contenido=modulo.querySelector(':scope > .cuerpo, :scope > .seo-cuerpo, :scope > .contabilidad-cuerpo');
        const px=nodo=>nodo ? parseFloat(getComputedStyle(nodo).paddingLeft) : null;
        return {
          ruta:location.pathname,
          fondo:style.backgroundColor,
          radio:style.getPropertyValue('--radio-tarjeta').trim(),
          ancho:window.innerWidth,
          documento:html.scrollWidth,
          encabezado:!!encabezado,
          lateralCabecera:px(encabezado),
          lateralContenido:px(contenido)
        };
      });
      assert.ok(!aspecto.missing,area.slug+' sin estilo global '+JSON.stringify(aspecto));
      assert.equal(aspecto.radio,'16px',area.slug+' debe heredar radio corporativo');
      assert.equal(aspecto.fondo,'rgb(247, 244, 240)',area.slug+' fondo cálido');
      assert.ok(aspecto.encabezado,area.slug+' sin encabezado homogéneo');
      {
        assert.ok(aspecto.lateralContenido!==null,
          area.slug+' sin contenedor principal '+JSON.stringify(aspecto));
        assert.ok(Math.abs(aspecto.lateralCabecera-aspecto.lateralContenido)<=1,
          area.slug+' cabecera y contenido deben estar alineados a '+width+
          'px '+JSON.stringify(aspecto));
      }
      if(width<=390)assert.ok(aspecto.documento<=aspecto.ancho+2,
        'Desbordamiento de '+area.slug+' '+JSON.stringify(aspecto));
      if(area.slug==='whatsapp'){
        const layout=await page.locator('.wa-page').evaluate(root=>{const h=root.querySelector('h1').getBoundingClientRect();const body=root.querySelector('.wa-body').getBoundingClientRect();const tabs=root.querySelector('.wa-tabs').getBoundingClientRect();const status=root.querySelector('.wa-status').getBoundingClientRect();return {h:h.left,tabs:tabs.left,body:body.left,status:status.left};});
        assert.ok(Math.abs(layout.h-layout.tabs)<=1,'WhatsApp: título y bandeja desalineados '+JSON.stringify(layout));
        if(width<=390)assert.ok(Math.abs(layout.h-layout.status)<=1,'WhatsApp: estado desalineado');
        await page.locator('.wa-contact').first().waitFor();
        assert.equal(await page.locator('.wa-contact').count(),2);
        await page.locator('.wa-globo-chat').getByText('5',{exact:true}).waitFor();
        assert.match(await page.locator('.wa-contact-preview').first().innerText(),/Hola, necesito ayuda/);
        assert.equal(await page.locator('.wa-contact-preview').nth(1).innerText(),'Mensaje de voz');
        const filas=await page.locator('.wa-contact').evaluateAll(es=>es.map(e=>({height:e.getBoundingClientRect().height,overflow:e.scrollWidth-e.clientWidth})));
        assert.ok(filas.every(f=>f.height<=92&&f.overflow<=1),'Chats compactos sin desbordamiento: '+JSON.stringify(filas));
        if(width<=390){
          fallarBandeja=true;
          await page.evaluate(()=>window.dispatchEvent(new Event('online')));
          await page.getByText('No se pudo actualizar la bandeja. Se conserva la información ya cargada.',{exact:true}).waitFor({timeout:20000});
          assert.equal(await page.locator('.wa-contact').count(),2,'Conservar chats durante el fallo de red');
          fallarBandeja=false;
          await page.getByRole('button',{name:'Reintentar',exact:true}).click();
          await page.getByText('No se pudo actualizar la bandeja. Se conserva la información ya cargada.',{exact:true}).waitFor({state:'hidden',timeout:15000});
          assert.equal(await page.locator('.wa-contact').count(),2,'Recuperar bandeja sin error persistente');
        }
        await page.locator('.wa-contact').first().click();
        await page.getByRole('heading',{name:'Contacto de prueba',exact:true}).waitFor();
        await page.getByRole('button',{name:'Ampliar fotografía'}).waitFor({timeout:15000});
        await page.getByRole('button',{name:'Ampliar fotografía'}).click();
        await page.getByRole('dialog',{name:'Fotografía ampliada'}).waitFor();
        await page.getByText('Mensaje de atención anterior',{exact:true}).waitFor();
        assert.equal(marcadas,2,'El chat agrupa y marca las dos atenciones para el usuario actual');
        await page.getByRole('button',{name:'Cerrar',exact:true}).click();
        assert.equal(await page.getByRole('dialog',{name:'Fotografía ampliada'}).count(),0);
        if(width<=390){
          const hist=page.locator('.wa-history');
          await page.waitForFunction(()=>{const h=document.querySelector('.wa-history');return h&&h.scrollHeight>h.clientHeight+200&&h.scrollTop>100;});
          const bounds=await page.evaluate(()=>{const h=document.querySelector('.wa-history'),c=document.querySelector('.wa-compose'),n=document.querySelector('.barra-inferior-movil');return {height:h.clientHeight,content:h.scrollHeight,composer:c.getBoundingClientRect().bottom,viewport:window.visualViewport?.height||innerHeight,navHidden:!n||getComputedStyle(n).display==='none'};});
          assert.ok(bounds.height>80&&bounds.content>bounds.height,'Historial con scroll real '+JSON.stringify(bounds));
          assert.ok(bounds.composer<=bounds.viewport+2&&bounds.navHidden,'Compositor visible y sin navegación superpuesta '+JSON.stringify(bounds));
          await hist.hover();await page.mouse.wheel(0,-500);
          await page.waitForFunction(()=>{const h=document.querySelector('.wa-history');return h.scrollHeight-h.clientHeight-h.scrollTop>150;});
          await page.evaluate(()=>window.dispatchEvent(new Event('online')));
          await page.waitForTimeout(400);
          assert.ok(await hist.evaluate(h=>h.scrollHeight-h.clientHeight-h.scrollTop>150),'Actualizar no debe arrastrar al final mientras se lee');
          await hist.hover();await page.mouse.wheel(0,2000);
          await page.waitForFunction(()=>{const h=document.querySelector('.wa-history');return h.scrollHeight-h.clientHeight-h.scrollTop<5;});
        }
        const clip=page.locator('.wa-compose').getByRole('button',{name:'Seleccionar mensaje automatizado'});
        await clip.click();
        const picker=page.getByRole('region',{name:'Seleccionar mensaje automatizado'});
        assert.equal(await picker.locator('.wa-template-option').count(),4);
        await picker.getByRole('button',{name:/Cambio de administración/}).click();
        const intro=page.getByLabel('Mensaje inicial');
        assert.match(await intro.inputValue(),/cotización de administración/);
        await intro.fill('Texto editado de prueba');
        assert.match(await page.locator('.wa-automation-preview').innerText(),/Texto editado de prueba/);
        await page.getByRole('button',{name:'Cambiar',exact:true}).click();
        await picker.getByRole('button',{name:/Auditoría/}).click();
        assert.match(await intro.inputValue(),/auditoría/);
        await page.getByRole('button',{name:'Cancelar',exact:true}).click();
        assert.equal(automatizaciones,0,'Abrir, seleccionar y cancelar no debe enviar mensajes');
        if(width<=390){
          assert.equal(await page.locator('.wa-contact').count(),0,'La bandeja no debe coexistir con el chat móvil');
          await page.getByRole('button',{name:'Volver a conversaciones',exact:true}).click();
          await page.locator('.wa-contact').first().waitFor();
        }
      }
      if(area.slug==='plantillas-correo') {
        const ayuda=page.locator('.plantillas-correo-ayuda').first();
        const criterios=ayuda.locator('.plantillas-correo-criterios');
        assert.equal(await criterios.isVisible(),false,'Ayuda debe iniciar plegada');
        await ayuda.locator('summary').click();
        assert.equal(await criterios.isVisible(),true,'Ayuda conserva las convenciones');
        assert.ok((await criterios.innerText()).includes('Variables frecuentes'));
        await ayuda.locator('summary').click();
        await page.getByRole('button',{name:/Nueva plantilla/}).click();
        const insertar=page.locator('.plantillas-correo-ayuda-editor');
        assert.equal(await insertar.locator('.plantillas-correo-variables').isVisible(),false);
        await insertar.locator('summary').click();
        const variable=insertar.locator('button').first();
        const valor=await variable.innerText();
        await variable.click();
        assert.equal(await page.getByLabel('Mensaje',{exact:true}).inputValue(),valor);
        await page.getByRole('button',{name:'Cancelar',exact:true}).click();
      }
      await page.screenshot({
        path:'artifacts/ui/homologado-'+area.slug+'-'+width+'.png',
        fullPage:false
      });
      console.log('UI '+area.slug+' @ '+width+': OK');
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
