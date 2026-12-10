import { createClient } from 'npm:@supabase/supabase-js@2.48.1';
import { verifySignature, safeMessage } from '../_shared/whatsapp-security.mjs';
import { drain, ready, rpc, phoneId } from '../_shared/whatsapp-worker.ts';
const response=(body:string,status=200)=>new Response(body,{status});
// El historial de coexistencia puede traer miles de mensajes en un solo webhook.
const MAX_BODY=16*1024*1024;
Deno.serve(async req=>{
  const url=new URL(req.url);
  if(req.method==='GET') {
    const token=Deno.env.get('WHATSAPP_VERIFY_TOKEN');
    if(token&&url.searchParams.get('hub.mode')==='subscribe'&&url.searchParams.get('hub.verify_token')===token)return response(url.searchParams.get('hub.challenge')??'');
    return response('Forbidden',403);
  }
  if(req.method!=='POST')return response('Method not allowed',405);
  if(!ready())return response('Channel not connected',503);
  if(Number(req.headers.get('content-length')??0)>MAX_BODY)return response('Too large',413);
  const raw=await req.text();if(raw.length>MAX_BODY)return response('Too large',413);
  if(!await verifySignature(raw,req.headers.get('x-hub-signature-256'),Deno.env.get('WHATSAPP_APP_SECRET')))return response('Forbidden',403);
  let event:any;try{event=JSON.parse(raw);}catch{return response('Invalid JSON',400);}
  if(event.object!=='whatsapp_business_account')return response('Invalid event',400);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const lotes:number[]=[];
  try {
    const phone=await phoneId(db);
    for(const entry of event.entry??[])for(const change of entry.changes??[]) {
      const value=change.value;
      if(change.field==='account_update') {
        // Cambios de la cuenta (p. ej. alta o baja de la coexistencia). Solo se registra el tipo de evento.
        await rpc(db,'whatsapp_evento_cuenta',{p_evento:String(value?.event??'desconocido'),p_detalle:{waba_id:String(entry.id??'').slice(0,30),numero:String(value?.phone_number??'').slice(0,20)}});
        continue;
      }
      if(value?.metadata?.phone_number_id!==phone) {
        if(value?.metadata?.phone_number_id)console.warn('WhatsApp: evento para otro phone_number_id',String(value.metadata.phone_number_id).slice(0,30),change.field);
        continue;
      }
      if(change.field==='history') {
        // Se guarda primero y se procesa aparte; el historial nunca activa respuestas del bot.
        const lote=await rpc(db,'whatsapp_historial_recibir',{p_valor:value});if(lote)lotes.push(Number(lote));
        continue;
      }
      if(change.field==='smb_message_echoes') {
        // Coexistence: mensajes enviados a mano desde la app del teléfono. Pausan el bot en esa conversación.
        for(const echo of value.message_echoes??[]) {
          const timestamp=Number(echo.timestamp)*1000;if(!Number.isFinite(timestamp)||!echo.to)continue;
          const safe=safeMessage(echo);
          await rpc(db,'whatsapp_eco_manual',{p_wa_id:String(echo.to).replace(/\D/g,''),p_meta_id:echo.id,p_tipo:safe.tipo,p_contenido:safe.contenido,p_fecha:new Date(timestamp).toISOString(),p_metadatos:safe.metadatos});
        }
        continue;
      }
      if(change.field!=='messages')continue;
      for(const status of value.statuses??[]) {
        const state={delivered:'entregado',read:'leido',failed:'fallido'}[status.status];
        if(state)await rpc(db,'whatsapp_delivery',{p_meta_id:status.id,p_estado:state});
      }
      for(const message of value.messages??[]) {
        const person=(value.contacts??[]).find((x:any)=>x.wa_id===message.from);
        const timestamp=Number(message.timestamp)*1000;if(!Number.isFinite(timestamp))continue;
        const safe=safeMessage(message);
        await rpc(db,'whatsapp_ingresar',{p_wa_id:message.from,p_nombre:person?.profile?.name??null,p_meta_id:message.id,p_tipo:safe.tipo,p_contenido:safe.contenido,p_fecha:new Date(timestamp).toISOString(),p_metadatos:safe.metadatos});
      }
    }
  } catch {return response('Persistence unavailable',503);}
  // Persisted first; cron will recover work if this background task is interrupted.
  EdgeRuntime.waitUntil((async()=>{
    for(const lote of lotes){try{await rpc(db,'whatsapp_historial_procesar',{p_lote:lote});}catch{console.error('Historial pendiente; cron lo retomará');}}
    await drain(db);
  })().catch(()=>console.error('WhatsApp worker pending; cron will recover')));
  return response('EVENT_RECEIVED');
});
