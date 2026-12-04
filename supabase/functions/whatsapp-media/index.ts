import {createClient} from 'npm:@supabase/supabase-js@2.48.1';
const BUCKET='whatsapp-chat-privado',MAX=20*1024*1024;
const MIME:Record<string,string>={
 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf',
 'audio/ogg':'ogg','audio/mpeg':'mp3','audio/mp4':'m4a','audio/aac':'aac','audio/amr':'amr',
 'video/mp4':'mp4','video/3gpp':'3gp','text/plain':'txt',
 'application/msword':'doc','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx',
 'application/vnd.ms-excel':'xls','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx',
 'application/vnd.ms-powerpoint':'ppt','application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx'
};
const BITACORA=new Set(['image/jpeg','image/png','image/webp','application/pdf']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADERS={'Access-Control-Allow-Origin':'https://app.coproactiva.cl','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:HEADERS});
const fail=(code:string)=>{throw new Error(code);};
async function bucket(db:any){
 const {data,error}=await db.storage.getBucket(BUCKET);
 if(!error&&data){if(data.public)fail('archivo_no_privado');return;}
 const created=await db.storage.createBucket(BUCKET,{public:false,fileSizeLimit:MAX,allowedMimeTypes:Object.keys(MIME)});
 if(created.error){const check=await db.storage.getBucket(BUCKET);if(check.error||check.data?.public)fail('almacenamiento_no_disponible');}
}
async function bounded(res:Response){
 if(!res.ok||!res.body)fail('descarga_meta_'+res.status);
 if(Number(res.headers.get('content-length')||0)>MAX)fail('archivo_grande');
 const reader=res.body!.getReader();let size=0;const chunks:Uint8Array[]=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX)fail('archivo_grande');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 if(!size)fail('archivo_vacio');const result=new Uint8Array(size);let pos=0;for(const x of chunks){result.set(x,pos);pos+=x.length;}return result;
}
async function archive(db:any,m:any){
 const {data:old,error:oe}=await db.from('whatsapp_media_archivo').select('*').eq('mensaje_id',m.id).maybeSingle();if(oe)fail('consulta_archivo');
 if(old?.estado==='guardado')return old;
 const attempt=Number(old?.intentos||0)+1;
 let mime='',bytes:Uint8Array;
 try{
  const meta=m.metadatos||{};
  const path=String(meta.storage_path||'');
  if(path&&/^[0-9a-f-]{36}\/whatsapp-[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/i.test(path)&&path.includes('/whatsapp-'+m.id+'.')){
   const r=await db.storage.from('bitacora').download(path);if(r.error||!r.data)fail('archivo_bitacora_no_disponible');
   mime=String(r.data.type||meta.mime_type||'').split(';')[0].trim().toLowerCase();bytes=new Uint8Array(await r.data.arrayBuffer());
  }else{
   const id=String(meta.media_id||'');if(!/^\d{5,30}$/.test(id))fail('sin_referencia');
   const version=Deno.env.get('WHATSAPP_GRAPH_VERSION')||'',token=Deno.env.get('WHATSAPP_ACCESS_TOKEN')||'';
   if(!/^v\d+\.\d+$/.test(version)||!token)fail('meta_no_configurada');
   const headers={Authorization:'Bearer '+token};
   const infoRes=await fetch('https://graph.facebook.com/'+version+'/'+id,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!infoRes.ok)fail('meta_'+infoRes.status);
   const info=await infoRes.json();
   if(!info?.url)fail('sin_url_meta');
   const url=new URL(info.url);
   if(url.protocol!=='https:'||!['lookaside.fbsbx.com','lookaside.facebook.com','graph.facebook.com'].includes(url.hostname)||url.username||url.password||url.port)fail('url_meta_invalida');
   mime=String(info.mime_type||meta.mime_type||'').split(';')[0].trim().toLowerCase();
   if(!MIME[mime])fail('tipo_no_permitido');
   if(Number(info.file_size||0)>MAX)fail('archivo_grande');
   const res=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(20000)});
   bytes=await bounded(res);
   if(Number(info.file_size||0)>0&&bytes.length!==Number(info.file_size))fail('tamano_no_coincide');
   if(typeof info.sha256==='string'&&/^[a-f0-9]{64}$/i.test(info.sha256)){
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
    if(digest!==info.sha256.toLowerCase())fail('integridad_archivo');
   }
  }
  if(!MIME[mime]||!bytes.length||bytes.length>MAX)fail('tipo_o_tamano_no_permitido');
  await bucket(db);
  const ruta=m.conversation_id+'/'+m.id+'.'+MIME[mime];
  const nombre=String(meta.filename||('WhatsApp-'+m.tipo+'-'+m.id.slice(0,8)+'.'+MIME[mime])).replace(/[\\/\u0000-\u001f\u007f]/g,'_').slice(0,180);
  const up=await db.storage.from(BUCKET).upload(ruta,bytes,{contentType:mime,upsert:true});if(up.error)fail('guardar_archivo');
  const record={mensaje_id:m.id,ruta,mime,nombre,bytes:bytes.length,estado:'guardado',intentos:attempt,reintentar_en:new Date().toISOString(),actualizado_en:new Date().toISOString(),error_codigo:null};
  const write=await db.from('whatsapp_media_archivo').upsert(record);if(write.error)fail('registrar_archivo');
  return record;
 }catch(e){
  const code=e instanceof Error&&/^[a-z0-9_]+$/.test(e.message)?e.message:'descarga_interrumpida';
  const permanent=['sin_referencia','tipo_no_permitido','archivo_grande','tipo_o_tamano_no_permitido'].includes(code);
  const fallo={mensaje_id:m.id,estado:permanent?'no_disponible':'error',intentos:attempt,reintentar_en:new Date(Date.now()+Math.min(60,2**attempt)*60000).toISOString(),actualizado_en:new Date().toISOString(),error_codigo:code};
  await db.from('whatsapp_media_archivo').upsert(fallo,{onConflict:'mensaje_id',ignoreDuplicates:true});
  await db.from('whatsapp_media_archivo').update(fallo).eq('mensaje_id',m.id).neq('estado','guardado');
  throw new Error(code);
 }
}
async function getMessage(db:any,id:string){
 if(!UUID.test(id))fail('mensaje_invalido');
 const r=await db.from('whatsapp_messages').select('id,conversation_id,tipo,metadatos').eq('id',id).maybeSingle();
 if(r.error||!r.data||!['imagen','documento','audio','video','sticker'].includes(r.data.tipo))fail('mensaje_no_disponible');
 return r.data;
}
async function linkBitacora(db:any,m:any,a:any){
 if(!BITACORA.has(a.mime)||a.bytes>10*1024*1024)fail('formato_bitacora_no_permitido');
 const c=await db.from('whatsapp_conversations').select('bitacora_id,validacion').eq('id',m.conversation_id).single();
 if(c.error||!c.data?.bitacora_id||c.data.validacion==='pendiente')fail('bitacora_no_vinculada_o_sin_validar');
 const path=c.data.bitacora_id+'/whatsapp-'+m.id+'.'+MIME[a.mime];
 const original=await db.storage.from(BUCKET).download(a.ruta);if(original.error||!original.data)fail('archivo_no_disponible');
 const up=await db.storage.from('bitacora').upload(path,original.data,{contentType:a.mime,upsert:true});if(up.error)fail('guardar_bitacora');
 const result=await db.rpc('whatsapp_adjunto_guardado',{p_message:m.id,p_path:path,p_bytes:a.bytes,p_mime:a.mime,p_error:null});
 if(result.error)fail('vincular_bitacora');
 return c.data.bitacora_id;
}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return json({});
 if(req.method!=='POST')return json({error:'metodo_no_permitido'},405);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 let internal=false,admin=false;
 const supplied=req.headers.get('X-Coproactiva-Worker');
 if(supplied){
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(supplied)))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const cfg=await db.from('whatsapp_config').select('cron_token_hash').eq('id',true).single();internal=!cfg.error&&Boolean(cfg.data?.cron_token_hash)&&cfg.data.cron_token_hash===hash;
 }else{
  const jwt=req.headers.get('authorization')?.replace(/^Bearer /i,'');
  if(jwt){const auth=await db.auth.getUser(jwt);if(!auth.error&&auth.data?.user){const p=await db.from('perfiles').select('rol,activo').eq('id',auth.data.user.id).single();admin=!p.error&&p.data?.activo&&['admin','superadmin'].includes(p.data.rol);}}
 }
 if(!internal&&!admin)return json({error:'sin_permiso'},403);
 let body:any;try{body=await req.json();}catch{return json({error:'json_invalido'},400);}
 try{
  if(body.action==='archivar_pendientes'&&internal){
   const pending=await db.rpc('whatsapp_media_pendientes',{p_limite:3});if(pending.error)fail('cola_no_disponible');
   let guardados=0,errores=0;
   for(const x of pending.data||[]){try{await archive(db,await getMessage(db,x.mensaje_id));guardados++;}catch{errores++;}}
   return json({ok:true,guardados,errores});
  }
  if(internal&&body.action==='archivar'&&typeof body.mensaje_id==='string'){
   const a=await archive(db,await getMessage(db,body.mensaje_id));return json({ok:true,mime:a.mime,bytes:a.bytes});
  }
  if(!admin||!['ver','descargar','vincular'].includes(body.action))return json({error:'sin_permiso'},403);
  const m=await getMessage(db,String(body.mensaje_id||''));
  const a=await archive(db,m);
  if(body.action==='vincular')return json({ok:true,bitacora_id:await linkBitacora(db,m,a)});
  const signed=await db.storage.from(BUCKET).createSignedUrl(a.ruta,300,body.action==='descargar'?{download:a.nombre}:{});
  if(signed.error||!signed.data?.signedUrl)fail('enlace_no_disponible');
  return json({ok:true,url:signed.data.signedUrl,nombre:a.nombre,mime:a.mime,bytes:a.bytes,vence_en:Date.now()+300000});
 }catch(e){
  const error=e instanceof Error&&/^[a-z0-9_]+$/.test(e.message)?e.message:'archivo_no_disponible';
  return json({ok:false,error},422);
 }
});