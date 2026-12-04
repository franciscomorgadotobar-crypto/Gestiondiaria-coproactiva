import {withSupabase} from 'npm:@supabase/server@1';
import {createClient} from 'npm:@supabase/supabase-js@2';
import {paqueteArticulo,validarArticulo,rutaArticulo,verificarArticulo,huellaDatos,SITE} from './render.mjs';
const API='/repos/franciscomorgadotobar-crypto/web-coproactiva';
const token=Deno.env.get('COPROACTIVA_GITHUB_TOKEN')||'';
const json=(x:unknown,status=200)=>Response.json(x,{status});
async function gh(path:string,method='GET',body?:unknown,missing=false){
 if(!token)throw Error('Falta autorizar COPROACTIVA_GITHUB_TOKEN para el repositorio web.');
 const r=await fetch('https://api.github.com'+API+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(16000)});
 if(missing&&r.status===404)return null;
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error('GitHub '+r.status+': '+String(d.message||'Operación rechazada').slice(0,120));return d;
}
const path=(s:string)=>s.split('/').map(encodeURIComponent).join('/');
async function leer(p:string,ref:string,missing=false){
 const d=await gh('/contents/'+path(p)+'?ref='+encodeURIComponent(ref),'GET',undefined,missing);
 if(!d)return null;if(d.type!=='file'||d.encoding!=='base64')throw Error('Archivo GitHub no compatible.');
 return new TextDecoder().decode(Uint8Array.from(atob(d.content.replace(/\s/g,'')),c=>c.charCodeAt(0)));
}
async function huella(d:any){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(huellaDatos(d))))).map(x=>x.toString(16).padStart(2,'0')).join('')}
async function web(ruta:string){const r=await fetch(SITE+ruta+'?_seo='+Date.now(),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Web pública HTTP '+r.status);return (await r.text()).slice(0,1000000)}
async function guardar(admin:any,d:any,cambios:any,actor:string){const {data,error}=await admin.from('seo_contenidos').update({...cambios,editado_por:actor}).eq('id',d.id).eq('version',d.version).select('*').single();if(error||!data)throw Error('El estado cambió; vuelve a abrir el artículo.');return data}
async function prSeguro(d:any){
 if(!d.pr_numero||!d.pr_head_sha||!d.rama_git)throw Error('No hay PR registrado.');
 const pr=await gh('/pulls/'+d.pr_numero);
 if(pr.base?.ref!=='main'||pr.head?.ref!==d.rama_git||pr.head?.sha!==d.pr_head_sha||pr.head?.repo?.full_name!=='franciscomorgadotobar-crypto/web-coproactiva')throw Error('El PR cambió desde la revisión. No se publicará.');
 return pr;
}
export default {fetch:withSupabase({auth:'user'},async(req,ctx)=>{
 if(req.method!=='POST')return json({error:'Utiliza POST.'},405);
 const actor=String(ctx.userClaims?.id||'');const {data:perfil}=await ctx.supabase.from('perfiles').select('rol,activo').eq('id',actor).maybeSingle();
 if(!perfil?.activo||!['admin','superadmin'].includes(perfil.rol))return json({error:'Acceso restringido a administradores.'},403);
 const admin=ctx.supabaseAdmin||createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
 const body=await req.json();
 if(body.accion==='estado')return json({github:Boolean(token),puedePublicar:perfil.rol==='superadmin'});
 if(!/^[a-f0-9-]{36}$/i.test(body.id||''))throw Error('ID inválido.');
 const {data:original,error}=await admin.from('seo_contenidos').select('*').eq('id',body.id).single();
 if(error||!original)return json({error:'Artículo no encontrado.'},404);
 let d=original;validarArticulo(d);
 if(body.accion==='preparar'){
  if(!token)throw Error('Falta autorización GitHub para preparar la publicación.');
  if(!['aprobado','error_preparacion','preparando'].includes(d.estado))throw Error('Solo artículos aprobados pueden prepararse.');
  if(d.estado==='preparando'&&Date.now()-Date.parse(d.editado_en)<300000)throw Error('Preparación en curso. Reabre el artículo al finalizar.');
  const rama=d.rama_git||'seo/articulo-'+d.id;
  d=await guardar(admin,d,{estado:'preparando',rama_git:rama,verificacion_detalle:'Preparando revisión en GitHub.'},actor);
  try{
   let sha=d.pr_head_sha;
   if(!sha){
    const base=(await gh('/git/ref/heads/main')).object.sha;
    const baseCommit=await gh('/git/commits/'+base);
    const ruta=rutaArticulo(d).slice(1)+'index.html';
    if(await gh('/contents/'+path(ruta)+'?ref='+base,'GET',undefined,true))throw Error('La página ya existe; no se sobrescribirá.');
    if(d.imagen_url&&!await gh('/contents/'+path(d.imagen_url.slice(1))+'?ref='+base,'GET',undefined,true))throw Error('La imagen no existe en el sitio.');
    const [blog,sitemap]=await Promise.all([leer('blog/index.html',base),leer('sitemap.xml',base)]);
    const pack=paqueteArticulo(d,blog,sitemap,await huella(d));
    const tree=await gh('/git/trees','POST',{base_tree:baseCommit.tree.sha,tree:pack.archivos.map(a=>({...a,mode:'100644',type:'blob'}))});
    sha=(await gh('/git/commits','POST',{message:'SEO: preparar artículo '+d.slug,tree:tree.sha,parents:[base]})).sha;
    d=await guardar(admin,d,{pr_head_sha:sha},actor);
   }
   const ref=await gh('/git/ref/heads/'+path(rama),'GET',undefined,true);
   if(ref&&ref.object.sha!==sha)throw Error('Rama de revisión modificada; no se sobrescribirá.');
   if(!ref)await gh('/git/refs','POST',{ref:'refs/heads/'+rama,sha});
   const existentes=await gh('/pulls?state=all&head='+encodeURIComponent('franciscomorgadotobar-crypto:'+rama)+'&base=main');
   let pr=existentes.find((p:any)=>p.head?.sha===sha&&(p.state==='open'||p.merged_at));
   if(!pr){if(existentes.length)throw Error('El PR fue cerrado. Requiere revisión manual.');pr=await gh('/pulls','POST',{title:'SEO: '+d.titulo.slice(0,180),head:rama,base:'main',body:'Artículo aprobado en Gestión Diaria. Revisar página, listado y sitemap antes de fusionar.',draft:false})}
   d=await guardar(admin,d,{estado:'preparado',pr_numero:pr.number,pr_url:pr.html_url,verificacion_detalle:'PR listo para revisión; todavía no publicado.'},actor);
   return json({contenido:d});
  }catch(e){d=await guardar(admin,d,{estado:'error_preparacion',verificacion_detalle:String(e instanceof Error?e.message:e).slice(0,600)},actor);return json({contenido:d,aviso:d.verificacion_detalle})}
 }
 if(body.accion==='publicar'){
  if(perfil.rol!=='superadmin')return json({error:'Solo superadministradores pueden publicar.'},403);
  if(body.confirmacion!=='PUBLICAR'||body.version!==d.version||d.estado!=='preparado')throw Error('Confirma PUBLICAR sobre la versión preparada.');
  const pr=await prSeguro(d);
  if(!pr.merged_at){
   if(pr.state!=='open'||pr.draft||pr.mergeable!==true)throw Error('GitHub aún no permite fusionar este PR.');
   const cambios=await gh('/pulls/'+d.pr_numero+'/files?per_page=100');
   const esperados=[rutaArticulo(d).slice(1)+'index.html','blog/index.html','sitemap.xml'].sort();
   if(JSON.stringify(cambios.map((x:any)=>x.filename).sort())!==JSON.stringify(esperados))throw Error('El PR contiene archivos inesperados.');
   const result=await gh('/pulls/'+d.pr_numero+'/merge','PUT',{sha:d.pr_head_sha,merge_method:'squash'});
   if(!result.merged)throw Error('GitHub rechazó la integración.');
   d=await guardar(admin,d,{estado:'integrado',publicacion_sha:result.sha,verificacion_detalle:'Integrado. Falta comprobar Netlify.'},actor);
  }else d=await guardar(admin,d,{estado:'integrado',publicacion_sha:pr.merge_commit_sha,verificacion_detalle:'Integrado. Falta comprobar Netlify.'},actor);
  return json({contenido:d});
 }
 if(body.accion==='verificar'){
  if(d.estado==='preparado'){const pr=await prSeguro(d);if(!pr.merged_at)return json({contenido:d,aviso:'El PR todavía no está integrado.'});d=await guardar(admin,d,{estado:'integrado',publicacion_sha:pr.merge_commit_sha},actor)}
  if(d.estado==='publicado')return json({contenido:d});
  if(d.estado!=='integrado')throw Error('Primero se debe integrar el PR.');
  const ruta=rutaArticulo(d);
  try{const [html,blog,sitemap]=await Promise.all([web(ruta),web('/blog/'),web('/sitemap.xml')]);if(!verificarArticulo(d,await huella(d),html,blog,sitemap))throw Error('Aún no coinciden artículo, listado y sitemap en el dominio público.');
  d=await guardar(admin,d,{estado:'publicado',verificada_en:new Date().toISOString(),verificacion_detalle:'Artículo, listado y sitemap confirmados en coproactiva.cl.'},actor);return json({contenido:d})}
  catch(e){return json({contenido:d,aviso:String(e instanceof Error?e.message:e).slice(0,500)})}
 }
 return json({error:'Acción no reconocida.'},400);
 }catch(e){return json({error:String(e instanceof Error?e.message:e).slice(0,500)},409)}
})};
