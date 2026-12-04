/**
 * Verificación de campana única en la app con sesión y APIs simuladas.
 * No toca usuarios ni datos de producción.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const base=process.env.UI_QA_URL || 'http://127.0.0.1:5173';
const id='aaaaaaa0-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ahora=Math.floor(Date.now()/1000);
const jwt=[
  Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),
  Buffer.from(JSON.stringify({sub:id,role:'authenticated',exp:ahora+7200})).toString('base64url'),
  'firma-de-prueba'
].join('.');
const sesion={
  access_token:jwt,token_type:'bearer',expires_in:7200,expires_at:ahora+7200,
  refresh_token:'solo-qa',user:{id,aud:'authenticated',role:'authenticated',
    email:'campana@coproactiva.test',app_metadata:{provider:'email',providers:['email']},
    user_metadata:{},created_at:new Date().toISOString()}
};
const notificacion={
  id:'ddddddd0-dddd-4ddd-8ddd-dddddddddddd',tipo:'correo_apertura',
  titulo:'Apertura detectada',mensaje:'Cliente abrió correo de prueba',
  prospecto_id:'eeeeeee0-eeee-4eee-8eee-eeeeeeeeeeee',
  correo_origen:'crm',correo_registro_id:null,proveedor_id:null,bitacora_id:null,
  creado_en:new Date().toISOString(),leida:false
};
const rutas=['/','/inicio','/pipeline','/proveedores','/comunidades','/contabilidad','/notificaciones'];
const anchos=[320,360,390,412,768,1280];
await mkdir('artifacts/ui/campana-global',{recursive:true});
const navegador=await chromium.launch({headless:true});
try {
  for(const ancho of anchos){
    const contexto=await navegador.newContext({
      viewport:{width:ancho,height:800},deviceScaleFactor:1,
      isMobile:ancho<=390,hasTouch:ancho<=390,serviceWorkers:'block'
    });
    await contexto.addInitScript(s=>localStorage.setItem('sb-sin-configurar-auth-token',JSON.stringify(s)),sesion);
    let leida=false, lecturas=0;
    await contexto.route('https://sin-configurar.supabase.co/**',async route=>{
      const u=new URL(route.request().url()),ruta=u.pathname;
      let total=1;
      if(ruta.includes('/rest/v1/whatsapp_conversations'))total=3;
      if(ruta.includes('/rest/v1/notificaciones_mantenimiento'))total=0;
      else if(ruta.includes('/rest/v1/notificaciones')&&u.searchParams.get('leida')==='eq.false'&&leida)total=0;
      const headers={'content-range':total?'0-0/'+total:'*/0','access-control-expose-headers':'content-range'};
      const responder=body=>route.fulfill({
        status:200,contentType:'application/json',headers,
        body:route.request().method()==='HEAD'?'':JSON.stringify(body)
      });
      if(ruta.includes('/rpc/whatsapp_no_leidos'))return responder([{conversation_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',total:3}]);
      if(ruta.includes('/auth/v1/user'))return responder(sesion.user);
      if(ruta.includes('/rest/v1/perfiles'))return responder(
        u.searchParams.has('id')
          ? {id,nombre:'QA Coproactiva',rol:'superadmin',activo:true,bottom_nav:[]}
          : []);
      if(ruta.includes('/rest/v1/notificaciones_mantenimiento'))return responder([]);
      if(ruta.includes('/rest/v1/notificaciones')){
        if(route.request().method()==='PATCH'){
          assert.equal(u.searchParams.get('destinatario_id'),'eq.'+id);
          assert.equal(JSON.parse(route.request().postData()).leida,true);
          leida=true;lecturas++;return responder([]);
        }
        return responder([{...notificacion,leida}]);
      }
      if(ruta.includes('/functions/v1/'))return responder({
        disponible:false,searchConsole:{disponible:false},analytics:{disponible:false},
        resumen:{},paginas:[],problemas:[]
      });
      return responder([]);
    });
    const page=await contexto.newPage();
    const errores=[];
    page.on('pageerror',e=>errores.push(e.message));
    for(const ruta of rutas){
      await page.goto(base+ruta,{waitUntil:'domcontentloaded',timeout:25000});
      leida=false;
      const boton=page.locator('.campana-contenedor > .campana:not(.campana-wa):visible');
      const whatsapp=page.locator('.campana-wa:visible');
      await boton.first().waitFor({timeout:17000});
      assert.equal(await boton.count(),1,'Debe haber exactamente una campana visible en '+ruta+' @ '+ancho);
      await whatsapp.waitFor({timeout:10000});
      assert.equal(await whatsapp.count(),1,'Un acceso WhatsApp separado');
      await whatsapp.locator('.wa-globo').getByText('3',{exact:true}).waitFor();
      if(ruta==='/'){
        const ajustes=page.getByRole('button',{name:'Administración y ajustes',exact:true});
        const menu=page.locator('#home-administracion');
        await ajustes.click();await menu.waitFor();
        const m=await menu.evaluate(el=>{
          const r=el.getBoundingClientRect(),buttons=[...el.querySelectorAll('button')].map(b=>{const x=b.getBoundingClientRect();return {left:x.left,right:x.right,height:x.height};});
          return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,buttons};
        });
        assert.ok(m.left>=12&&m.right<=m.width-12,'Ajustes sale del viewport '+ancho+': '+JSON.stringify(m));
        assert.ok(m.top>=0&&m.bottom<=m.height,'Ajustes recortado verticalmente '+ancho);
        assert.ok(m.scrollWidth<=m.width+1,'Ajustes provoca scroll horizontal '+ancho);
        assert.ok(m.buttons.length>=4&&m.buttons.every(b=>b.left>=m.left&&b.right<=m.right&&b.height>=44),'Opciones recortadas o no táctiles '+ancho);
        await page.screenshot({path:'artifacts/ui/campana-global/ajustes-'+ancho+'.png'});
        await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
        assert.equal(await ajustes.getAttribute('aria-expanded'),'false');
        await ajustes.click();await menu.waitFor();
        await boton.click();await menu.waitFor({state:'hidden'});
        await page.keyboard.press('Escape');
      }
      await boton.click();
      const popup=page.locator('.campana-panel:visible');
      await popup.waitFor({timeout:5000});
      const metrics=await popup.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,
          width:innerWidth,height:innerHeight,body:document.documentElement.scrollWidth,
          enBody:el.parentElement===document.body,
          scrollInterno:getComputedStyle(el.querySelector('.campana-panel-lista')).overflowY};
      });
      assert.ok(metrics.enBody,'Panel no está en portal '+ruta);
      assert.ok(metrics.left>=-1 && metrics.right<=metrics.width+1,'Panel desbordado horizontalmente '+ruta+' '+ancho+': '+JSON.stringify(metrics));
      assert.ok(metrics.top>=0 && metrics.bottom<=metrics.height+2,'Panel desbordado verticalmente '+ruta+' '+ancho+': '+JSON.stringify(metrics));
      assert.ok(metrics.body<=metrics.width+2,'Desborde global '+ruta+' '+ancho+': '+JSON.stringify(metrics));
      assert.equal(metrics.scrollInterno,'auto');
      if(ancho<=390 && ['/', '/inicio', '/proveedores'].includes(ruta)){
        await page.screenshot({path:'artifacts/ui/campana-global/'+ruta.replaceAll('/','-').replace(/^$/,'home')+'-'+ancho+'.png'});
      }
      if(ruta==='/'){
        const anterior=lecturas;
        await popup.getByRole('button',{name:'Marcar como leída: Apertura detectada'}).click();
        await popup.getByRole('button',{name:'Marcar como leída: Apertura detectada'}).waitFor({state:'hidden'});
        assert.equal(lecturas,anterior+1);
        assert.equal(new URL(page.url()).pathname,'/');
        assert.ok(await popup.isVisible());
        leida=false;
        await page.evaluate(()=>window.dispatchEvent(new CustomEvent('coproactiva:notificaciones-cambio')));
        await popup.getByRole('button',{name:'Marcar como leída: Apertura detectada'}).waitFor();
        await popup.getByRole('button',{name:'Marcar todas como leídas'}).click();
        await popup.getByRole('button',{name:'Marcar como leída: Apertura detectada'}).waitFor({state:'hidden'});
        assert.equal(lecturas,anterior+2);
        assert.equal(new URL(page.url()).pathname,'/');
      }
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.campana-panel').count(),0,'Escape no cerró '+ruta);
      if(ruta==='/notificaciones'){
        await boton.click();
        await page.getByRole('button',{name:'Ver todas'}).click();
        assert.ok(new URL(page.url()).pathname==='/notificaciones');
      }
      if(ruta==='/notificaciones'){
        await whatsapp.click();
        await page.waitForURL('**/whatsapp');
        assert.equal(await page.locator('#wa-filter').inputValue(),'todas');
      }
      console.log('Campana '+ruta+' @ '+ancho+'px OK');
    }
    assert.deepEqual(errores,[],'Error JS '+ancho+': '+errores.join(' / '));
    await contexto.close();
  }
}finally{await navegador.close();}
