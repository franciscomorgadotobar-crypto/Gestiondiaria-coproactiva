import {createClient} from 'npm:@supabase/supabase-js@2.48.1';
import * as push from 'jsr:@negrel/webpush@0.5.0';
const HEADERS={'Access-Control-Allow-Origin':'https://app.coproactiva.cl','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
const json=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:HEADERS});
const DEFAULT={mensajes:true,archivos:true,atencion:true,badge:true,silencio:false};
const prefs=(p:any)=>Object.fromEntries(Object.entries(DEFAULT).map(([k,v])=>[k,typeof p?.[k]==='boolean'?p[k]:v]));
function endpointValido(endpoint:string){
 try{const u=new URL(endpoint);return endpoint.length<=2048&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(
 (u.hostname==='fcm.googleapis.com'&&u.pathname.startsWith('/fcm/send/'))||
 (['updates.push.services.mozilla.com','push.services.mozilla.com'].includes(u.hostname)&&u.pathname.startsWith('/wpush/'))||
 (u.hostname==='web.push.apple.com'||u.hostname.endsWith('.web.push.apple.com'))||
 (u.hostname==='wns.windows.com'||u.hostname.endsWith('.notify.windows.com')));}
 catch{return false;}
}
function clavesValidas(k:any){return /^[A-Za-z0-9_-]{87}$/.test(String(k?.p256dh||''))&&/^[A-Za-z0-9_-]{22}$/.test(String(k?.auth||''));}
async function appKeys(db:any){
 let r=await db.from('whatsapp_push_claves').select('claves').eq('id',true).maybeSingle();
 if(r.error)throw Error('claves_no_disponibles');
 if(!r.data){
  const generated=await push.generateVapidKeys({extractable:true});
  const exported=await push.exportVapidKeys(generated);
  const save=await db.from('whatsapp_push_claves').upsert({id:true,claves:exported},{onConflict:'id',ignoreDuplicates:true});
  if(save.error)throw Error('claves_no_disponibles');
  r=await db.from('whatsapp_push_claves').select('claves').eq('id',true).single();
 }
 if(r.error||!r.data)throw Error('claves_no_disponibles');
 return await push.importVapidKeys(r.data.claves,{extractable:true});
}
async function enviar(db:any,d:any,payload:any){
 if(!endpointValido(d.endpoint)||!clavesValidas(d.claves))throw Error('suscripcion_invalida');
 const app=await push.ApplicationServer.new({contactInformation:'mailto:contacto@coproactiva.cl',vapidKeys:await appKeys(db)});
 await app.subscribe({endpoint:d.endpoint,keys:d.claves}).pushTextMessage(JSON.stringify(payload),{ttl:300});
}
async function actualiza(db:any,d:any,changes:any){
 // No modificar una suscripción que cambió de cuenta o fue reactivada.
 const r=await db.from('whatsapp_push_dispositivos').update(changes).eq('endpoint',d.endpoint).eq('usuario_id',d.usuario_id).eq('lease_hasta',d.lease_hasta);
 if(r.error)throw Error('actualizar_dispositivo');
}
async function despacho(db:any){
 const {data,error}=await db.rpc('whatsapp_push_reclamar');if(error)throw Error('cola_no_disponible');
 let enviados=0,fallos=0;
 for(const d of data||[]){
  try{
   const r=await db.rpc('whatsapp_push_lote',{p_usuario:d.usuario_id,p_orden:d.ultimo_orden});if(r.error)throw Error('lote_no_disponible');
   const lote=r.data||[],p=prefs(d.preferencias);
   const nuevos=lote.filter((m:any)=>m.no_leido&&(p.mensajes||p.archivos&&['imagen','documento','audio','video','sticker'].includes(m.tipo)||p.atencion&&m.estado==='derivada'));
   if(nuevos.length){
    // Revalidar perfil y suscripción justo antes de enviar.
    const current=await db.from('whatsapp_push_dispositivos').select('endpoint,usuario_id,lease_hasta').eq('endpoint',d.endpoint).eq('usuario_id',d.usuario_id).eq('lease_hasta',d.lease_hasta).maybeSingle();
    const profile=await db.from('perfiles').select('activo,rol').eq('id',d.usuario_id).maybeSingle();
    if(current.error||profile.error||!current.data||!profile.data?.activo||!['admin','superadmin'].includes(profile.data.rol))continue;
    const chats=[...new Set(nuevos.map((m:any)=>m.conversation_id))];
    const total=await db.rpc('whatsapp_push_total',{p_usuario:d.usuario_id});
    await enviar(db,d,{tipo:'whatsapp',cantidad:nuevos.length,badge:p.badge?Number(total.data??nuevos.length):null,silencio:p.silencio,conversacion:chats.length===1?chats[0]:null});
    enviados++;
   }
   await actualiza(db,d,{ultimo_orden:lote.at(-1)?.orden??d.ultimo_orden,lease_hasta:new Date().toISOString(),reintentar_en:new Date().toISOString(),actualizado_en:new Date().toISOString()});
  }catch(e){
   fallos++;const status=(e as any)?.response?.status;
   if(status===404||status===410)await db.from('whatsapp_push_dispositivos').delete().eq('endpoint',d.endpoint).eq('usuario_id',d.usuario_id).eq('lease_hasta',d.lease_hasta);
   else await actualiza(db,d,{lease_hasta:new Date().toISOString(),reintentar_en:new Date(Date.now()+120000).toISOString()}).catch(()=>{});
  }
 }
 return {ok:true,enviados,fallos};
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return json({});
 if(req.method!=='POST')return json({error:'metodo'},405);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 let body:any;try{body=await req.json();}catch{return json({error:'json'},400);}
 const internal=req.headers.get('X-Coproactiva-Worker');
 if(internal){
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(internal)))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const cfg=await db.from('whatsapp_config').select('cron_token_hash').eq('id',true).single();
  if(cfg.error||!cfg.data?.cron_token_hash||hash!==cfg.data.cron_token_hash)return json({error:'sin_permiso'},403);
  try{
   if(body.action==='inicializar'){const keys=await appKeys(db);return json({ok:true,publicKey:await push.exportApplicationServerKey(keys)});}
   if(body.action==='despachar')return json(await despacho(db));
  }catch{return json({error:'no_disponible'},500);}
  return json({error:'accion'},400);
 }
 const jwt=req.headers.get('authorization')?.replace(/^Bearer /i,'');
 if(!jwt)return json({error:'sin_permiso'},403);
 const auth=await db.auth.getUser(jwt);const uid=auth.data?.user?.id;
 if(auth.error||!uid)return json({error:'sin_permiso'},403);
 const profile=await db.from('perfiles').select('rol,activo').eq('id',uid).maybeSingle();
 if(profile.error||!profile.data?.activo||!['admin','superadmin'].includes(profile.data.rol))return json({error:'sin_permiso'},403);
 try{
  if(body.action==='clave')return json({ok:true,publicKey:await push.exportApplicationServerKey(await appKeys(db))});
  const endpoint=String(body.endpoint||body.suscripcion?.endpoint||'');
  if(!endpointValido(endpoint))return json({error:'suscripcion_invalida'},400);
  const existing=await db.from('whatsapp_push_dispositivos').select('*').eq('endpoint',endpoint).maybeSingle();
  if(existing.error)throw Error('consulta');
  if(body.action==='estado')return json({ok:true,activo:existing.data?.usuario_id===uid,preferencias:existing.data?.usuario_id===uid?existing.data.preferencias:DEFAULT});
  if(body.action==='desactivar'){
   const r=await db.from('whatsapp_push_dispositivos').delete().eq('endpoint',endpoint).eq('usuario_id',uid);
   if(r.error)throw Error('borrar');return json({ok:true});
  }
  if(body.action==='activar'){
   const claves=body.suscripcion?.keys;if(!clavesValidas(claves))return json({error:'claves_invalidas'},400);
   const last=await db.from('whatsapp_messages').select('orden').order('orden',{ascending:false}).limit(1).maybeSingle();
   if(last.error)throw Error('lectura');
   const record={endpoint,usuario_id:uid,claves,preferencias:prefs(body.preferencias),ultimo_orden:existing.data?.usuario_id===uid?existing.data.ultimo_orden:last.data?.orden??0,lease_hasta:new Date().toISOString(),reintentar_en:new Date().toISOString(),actualizado_en:new Date().toISOString()};
   const r=await db.from('whatsapp_push_dispositivos').upsert(record);if(r.error)throw Error('guardar');return json({ok:true});
  }
  if(existing.data?.usuario_id!==uid)return json({error:'sin_permiso'},403);
  if(body.action==='preferencias'){
   const r=await db.from('whatsapp_push_dispositivos').update({preferencias:prefs(body.preferencias)}).eq('endpoint',endpoint).eq('usuario_id',uid);if(r.error)throw Error('guardar');return json({ok:true});
  }
  if(body.action==='prueba'){
   await enviar(db,existing.data,{tipo:'prueba',cantidad:0,badge:null,silencio:existing.data.preferencias?.silencio??false});return json({ok:true});
  }
  return json({error:'accion'},400);
 }catch{return json({error:'no_disponible'},422);}
});