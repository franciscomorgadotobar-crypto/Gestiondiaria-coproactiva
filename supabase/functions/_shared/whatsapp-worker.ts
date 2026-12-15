import { flow, metaPayload, COMUNAS_RM, direccionValida } from './whatsapp-flow.mjs';
import { comprenderMensaje } from './whatsapp-comprension.mjs';
import { crearLlamador, mejorasActivas } from './whatsapp-modelo.ts';
import { avisarDerivacion, acusarEspera, acusarRetomada } from './whatsapp-avisos.ts';
import { classifyResident, interpretReception, riskSignal } from './whatsapp-ai.mjs';
import { combinarLote, esperaAcotada } from './whatsapp-lote.mjs';
import { planMemoria } from './whatsapp-memoria-plan.mjs';
import { planCopiloto } from './whatsapp-copiloto.mjs';
import { auditarPlan, esCritico, planSeguro, senalesInterlocutor } from './whatsapp-auditor.mjs';
export const requiredSecrets = ['WHATSAPP_APP_SECRET','WHATSAPP_VERIFY_TOKEN','WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_GRAPH_VERSION'];
export function ready() { return requiredSecrets.every(key=>Boolean(Deno.env.get(key))); }
export async function rpc(db:any,name:string,args:any={}) {const {data,error}=await db.rpc(name,args);if(error)throw error;return data;}
// El ID del número vive en whatsapp_config.phone_number_id; el secreto WHATSAPP_PHONE_NUMBER_ID queda solo como respaldo.
let phoneCache={id:'',at:0};
export async function phoneId(db:any):Promise<string> {
  if(phoneCache.id&&Date.now()-phoneCache.at<60000)return phoneCache.id;
  const {data}=await db.from('whatsapp_config').select('phone_number_id').eq('id',true).single();
  phoneCache={id:String(data?.phone_number_id||Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')||''),at:Date.now()};
  return phoneCache.id;
}
// Fotos y PDF de residentes: se descargan de Meta y se adjuntan cuando la solicitud ya tiene registro en bitácora.
const ADJUNTO_TIPOS:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
export async function guardarAdjuntos(db:any,deadline:number) {
  const {data:pendientes,error}=await db.rpc('whatsapp_adjuntos_pendientes');if(error)throw error;
  const version=Deno.env.get('WHATSAPP_GRAPH_VERSION')!,token=Deno.env.get('WHATSAPP_ACCESS_TOKEN')!;
  for(const a of pendientes??[]) {
    if(Date.now()>deadline)break;
    try {
      const info=await (await fetch(`https://graph.facebook.com/${version}/${a.media_id}`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)})).json();
      if(!info?.url)throw new Error('sin_url_'+String(info?.error?.code??''));
      const mime=String(info.mime_type??a.mime??'').split(';')[0].trim();
      const ext=ADJUNTO_TIPOS[mime];if(!ext)throw new Error('tipo_no_permitido');
      if(Number(info.file_size??0)>10*1024*1024)throw new Error('muy_grande');
      const res=await fetch(info.url,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(20000)});
      if(!res.ok)throw new Error('descarga_'+res.status);
      const bytes=new Uint8Array(await res.arrayBuffer());
      if(!bytes.length||bytes.length>10*1024*1024)throw new Error('tamano_invalido');
      const path=`${a.bitacora_id}/whatsapp-${a.message_id}.${ext}`;
      const up=await db.storage.from('bitacora').upload(path,bytes,{contentType:mime,upsert:true});
      if(up.error)throw new Error('storage_'+String(up.error.message??'').slice(0,60));
      await rpc(db,'whatsapp_adjunto_guardado',{p_message:a.message_id,p_path:path,p_bytes:bytes.length,p_mime:mime,p_error:null});
    } catch(e:any) {
      await rpc(db,'whatsapp_adjunto_guardado',{p_message:a.message_id,p_path:null,p_bytes:null,p_mime:null,p_error:String(e?.message??e).slice(0,120)}).catch(()=>{});
    }
  }
}
export async function drain(db:any) {
  if(!ready())return {ready:false};
  const token=await rpc(db,'whatsapp_worker_claim');if(!token)return {busy:true};
  const deadline=Date.now()+45000;let processed=0;
  try {
    const phone=await phoneId(db);
    const {data:aiConfig}=await db.from('whatsapp_config').select('ia_habilitada,flujo_rapido,agrupacion_activa,memoria_modo,auditor_modo').eq('id',true).single();
    // Agrupación: varios textos seguidos de un mismo contacto se responden una sola vez.
    const agrupar=aiConfig?.agrupacion_activa===true;
    // Memoria por contacto: 'sombra' registra sin usarla al responder; 'activa' también la usa.
    // Se guarda en la misma transacción del lote, por eso requiere la agrupación activa.
    const memoriaModo=agrupar&&['sombra','activa'].includes(aiConfig?.memoria_modo)?aiConfig.memoria_modo:'apagada';
    const auditorModo=['sombra','bloqueo'].includes(aiConfig?.auditor_modo)?aiConfig.auditor_modo:'apagado';
    const aiKey=Deno.env.get('GROQ_API_KEY')?.trim();
    const fast=aiConfig?.flujo_rapido===true;
    const aiEnabled=aiConfig?.ia_habilitada===true;
    let rechazos=0;
    let llamador:any;
    const enviarPendientes=async()=>{
      while(Date.now()<deadline) {
        const {data:list,error}=await db.from('whatsapp_messages').select('id').eq('estado','pendiente').order('orden').limit(1);
        if(error)throw error;if(!list?.length)break;
        const item=await rpc(db,'whatsapp_preparar_envio',{p_token:token,p_message:list[0].id});if(!item)continue;
        const version=Deno.env.get('WHATSAPP_GRAPH_VERSION')!;
        if(!/^v\d+\.\d+$/.test(version)) {await rpc(db,'whatsapp_envio_resultado',{p_token:token,p_message:item.id,p_estado:'fallido',p_error:'version_api_invalida'});continue;}
        try {
          const response=await fetch(`https://graph.facebook.com/${version}/${phone}/messages`,{
            method:'POST',headers:{Authorization:`Bearer ${Deno.env.get('WHATSAPP_ACCESS_TOKEN')}`,'Content-Type':'application/json'},body:JSON.stringify(metaPayload(item.to,item.reply)),signal:AbortSignal.timeout(12000)
          });
          const payload=await response.json();
          const metaId=payload?.messages?.[0]?.id;
          await rpc(db,'whatsapp_envio_resultado',{p_token:token,p_message:item.id,p_estado:response.ok&&metaId?'enviado':response.status>=500?'incierto':'fallido',p_meta_id:metaId??null,p_error:response.ok&&metaId?null:String(payload?.error?.code??response.status)});
        } catch {
          await rpc(db,'whatsapp_envio_resultado',{p_token:token,p_message:item.id,p_estado:'incierto',p_error:'respuesta_meta_no_confirmada'});
        }
      }
    };
    // Varias rondas: si entra un mensaje mientras se envía, se atiende sin esperar al cron.
    for(let ronda=0;ronda<4&&Date.now()<deadline;ronda++) {
      while(processed<30&&Date.now()<deadline) {
        let m:any,lote:any[]=[];
        if(agrupar) {
          const sel=await rpc(db,'whatsapp_lote_siguiente',{p_token:token});
          if(!sel)break;
          const ids:string[]=Array.isArray(sel.ids)?sel.ids:[];
          if(!ids.length)break;
          const {data:filas,error:le}=await db.from('whatsapp_messages').select('*').in('id',ids).order('orden');
          if(le)throw le;
          lote=filas??[];if(!lote.length)break;
          if(!sel.listo) {
            // Una señal de riesgo no espera el silencio: se atiende de inmediato.
            const urgente=lote.some((x:any)=>x.tipo==='texto'&&riskSignal(String(x.contenido??'')));
            if(!urgente) {
              await enviarPendientes();
              const espera=esperaAcotada(sel.espera_ms,deadline-Date.now());
              if(espera===null)break;
              await new Promise(r=>setTimeout(r,espera));
              continue;
            }
          }
          m=combinarLote(lote);
        } else {
          const {data:messages,error}=await db.from('whatsapp_messages').select('*').eq('direccion','entrante').is('procesado_en',null).order('orden').limit(1);
          if(error)throw error;m=messages?.[0];if(!m)break;lote=[m];
        }
        const {data:c,error:ce}=await db.from('whatsapp_conversations').select('*').eq('id',m.conversation_id).single();if(ce)throw ce;
        const {data:contact,error:te}=await db.from('whatsapp_contacts').select(memoriaModo==='apagada'?'wa_id,nombre_whatsapp':'wa_id,nombre_whatsapp,memoria,memoria_version').eq('id',c.contacto_id).single();if(te)throw te;
        let contexts=[],communities=[];
        const {data:testProfile,error:testError}=await db.from('whatsapp_contactos_prueba').select('activo,nombre,comunidad,unidad').eq('contacto_id',c.contacto_id).maybeSingle();
        if(testError)throw testError;
        const residentPick=c.paso_actual==='motivo'&&['residente','soy residente','residente/copropietario','1'].includes(String(m.contenido).trim().toLowerCase());
        const input=String(m.contenido??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
        const active=['bot','esperando_usuario'].includes(c.estado);
        const checkPhone=residentPick||(fast&&active&&(['inicio','retomar','motivo','adm_aclarar'].includes(c.paso_actual)||input==='menu'));
        if(checkPhone&&!testProfile?.activo)contexts=await rpc(db,'whatsapp_contextos',{p_telefono:contact.wa_id});
        if(residentPick||(fast&&active&&['inicio','motivo','prov_motivo','aviso_externo_detalle','res_libre'].includes(c.paso_actual))){
          if(fast&&(contexts.length===0||/\b(?:proveedor|contratista|visitante|repartidor|tecnico)\b/.test(input))){const {data:list,error:communityError}=await db.from('comunidades').select('nombre').in('estado',['activo','marcha_blanca']).order('nombre').limit(10);if(!communityError)communities=(list??[]).map((x:any)=>x.nombre);}
        }
        const freeText=m.tipo==='texto'&&['bot','esperando_usuario'].includes(c.estado)&&((c.paso_actual==='res_libre')||(fast&&['inicio','motivo','info_servicios','info_auditoria','info_cotizar','res_menu','prueba_inicio','prov_motivo','aviso_externo_detalle'].includes(c.paso_actual)));
        const reception=fast&&freeText&&['inicio','motivo','res_libre','info_servicios','info_auditoria','info_cotizar'].includes(c.paso_actual)?await interpretReception(db,String(m.contenido??''),aiEnabled?aiKey:undefined,fetch,String(c.datos?.recepcion_contexto??'')):undefined;
        const category=reception?.category??(fast&&aiEnabled&&freeText?await classifyResident(db,String(m.contenido??''),aiKey):undefined);
        // Textos anteriores de esta atención, para recuperar datos ya entregados ("ya te lo mandé").
        let textosPrevios:string[]=[];
        if(memoriaModo==='activa'&&String(c.paso_actual).startsWith('cot_')){
          const {data:prev}=await db.from('whatsapp_messages').select('contenido').eq('conversation_id',c.id).eq('direccion','entrante').eq('tipo','texto').not('procesado_en','is',null).order('orden',{ascending:false}).limit(15);
          textosPrevios=(prev??[]).map((x:any)=>String(x.contenido??'')).reverse();
        }
        // Mejoras 2.6: solo para los números habilitados (WHATSAPP_MEJORAS_MODO).
        const mejoras=fast&&!testProfile?.activo&&mejorasActivas(contact.wa_id);
        // Bot encendido de nuevo: se lee lo ya conversado (cliente y administración) para no partir de cero.
        let conversacion:string[]=[];
        if(mejoras&&c.datos?.retomado){
          const {data:previos}=await db.from('whatsapp_messages').select('direccion,contenido,orden').eq('conversation_id',c.id).eq('tipo','texto').neq('id',m.id).order('orden',{ascending:false}).limit(12);
          const lista=(previos??[]).filter((x:any)=>String(x.contenido??'').trim()).reverse();
          conversacion=lista.map((x:any)=>(x.direccion==='entrante'?'Cliente: ':'Coproactiva: ')+String(x.contenido??'').slice(0,400));
          if(!textosPrevios.length)textosPrevios=lista.filter((x:any)=>x.direccion==='entrante').map((x:any)=>String(x.contenido??''));
        }
        let comprension:any=null;
        const pasoComprension=String(c.paso_actual??'');
        if(mejoras&&aiEnabled&&m.tipo==='texto'&&active&&String(m.contenido??'').trim().length>2&&!riskSignal(String(m.contenido??''))
          &&((pasoComprension.startsWith('cot_')&&!['cot_confirmar','cot_corregir'].includes(pasoComprension))||(['motivo'].includes(pasoComprension)&&reception?.intent==='detalle'))){
          try{
            if(llamador===undefined)llamador=await crearLlamador();
            const {data:cupo,error:cupoError}=llamador?await db.rpc('whatsapp_ia_reservar'):{data:false,error:null};
            if(llamador&&!cupoError&&cupo===true){
              const {data:prev}=await db.from('whatsapp_messages').select('contenido').eq('conversation_id',c.id).eq('direccion','entrante').eq('tipo','texto').not('procesado_en','is',null).order('orden',{ascending:false}).limit(6);
              const historial=(prev??[]).map((x:any)=>String(x.contenido??'')).reverse();
              const datos=c.datos??{};
              const conocidos=['servicio','comunidad','comuna','direccion','unidades','nombre','email'].filter(k=>datos[k]!==undefined&&datos[k]!==null&&datos[k]!=='');
              comprension=await comprenderMensaje(llamador,{paso:pasoComprension,mensaje:String(m.contenido??''),historial,conversacion,conocidos,comunas:COMUNAS_RM,direccionValida} as any);
              if(!comprension)console.warn('WhatsApp comprensión: respaldo con reglas');
            }
          }catch{console.warn('WhatsApp comprensión: no disponible');comprension=null;}
        }
        const plan:any=flow(c,m,contexts,{fast,natural:fast,category,intent:reception?.intent,communities,profileName:contact.nombre_whatsapp,contactPhone:contact.wa_id,testProfile,memoria:memoriaModo==='activa'?contact.memoria:null,textosPrevios,mejoras,comprension});
        if(memoriaModo!=='apagada'&&!testProfile?.activo){
          // Copiloto: con una persona atendiendo, el agente no responde; solo extrae datos.
          const fuente={mensaje_id:m.id,conversacion_id:c.id};
          const mem=(['derivada','atencion_humana'].includes(c.estado)||c.agente_modo==='copiloto')
            ?(m.tipo==='texto'?planCopiloto(contact.memoria,contact.memoria_version,String(m.contenido??''),fuente):null)
            :planMemoria(contact.memoria,contact.memoria_version,plan,fuente);
          if(mem)plan.memoria=mem;
        }
        // Auditor independiente: revisa la respuesta antes de enviarla. En modo bloqueo,
        // lo crítico no sale: la conversación pasa a una persona con un texto seguro.
        let hallazgos:any[]=[],bloqueado=false;
        if(auditorModo!=='apagado'&&['bot','esperando_usuario'].includes(c.estado)&&!testProfile?.activo){
          hallazgos=auditarPlan(plan,{conversacion:c,entrada:String(m.contenido??'')});
          if(m.tipo==='texto')for(const s of senalesInterlocutor(String(m.contenido??'')))hallazgos.push({categoria:s,severidad:'media',detalle:'Señal del interlocutor',origen:'interlocutor'});
          if(auditorModo==='bloqueo'&&esCritico(hallazgos)){bloqueado=true;Object.assign(plan,planSeguro(plan));}
        }
        try {
          const agrupados=Array.isArray(m.metadatos?.agrupados)?lote.slice(1).map((x:any)=>x.id):[];
          const committed=agrupar
            ?await rpc(db,'whatsapp_process_commit_lote',{p_token:token,p_message:m.id,p_revision:c.revision,p_plan:plan,p_agrupados:agrupados,p_ultimo_orden:lote[lote.length-1].orden})
            :await rpc(db,'whatsapp_process_commit',{p_token:token,p_message:m.id,p_revision:c.revision,p_plan:plan});
          // Con agrupación, un rechazo suele significar que llegó otro mensaje mientras se
          // preparaba la respuesta: se vuelve a armar el lote (con un límite de intentos).
          if(!committed){if(agrupar&&++rechazos<=4)continue;break;}
          // Con las mejoras, pasar a una persona avisa al equipo (campanita y correo).
          if(mejoras&&plan?.state==='derivada'&&c.estado!=='derivada')await avisarDerivacion(db,{nombre:contact.nombre_whatsapp,telefono:contact.wa_id,motivo:plan.motive??c.motivo,datos:plan.data}).catch(()=>console.error('Aviso WhatsApp no enviado'));
          // Con las mejoras, quien ya esperaba a una persona recibe confirmación y el equipo un aviso.
          if(mejoras&&['derivada','atencion_humana'].includes(c.estado)){
            const acusado=await acusarEspera(db,{conversacion:c,entradas:lote,contacto:contact}).catch(()=>{console.error('Acuse WhatsApp no enviado');return true;});
            // Vuelve después de 24 h o más: el modelo lee la conversación y escribe un acuse que la entiende.
            const llamar=aiEnabled?async(sistema:string,consulta:string,esquema:any)=>{
              if(llamador===undefined)llamador=await crearLlamador();
              if(!llamador)throw new Error('sin_modelo');
              const {data:cupo,error:cupoError}=await db.rpc('whatsapp_ia_reservar');
              if(cupoError||cupo!==true)throw new Error('sin_cupo');
              return llamador(sistema,consulta,esquema);
            }:undefined;
            if(!acusado)await acusarRetomada(db,{conversacion:c,entradas:lote,contacto:contact,llamar}).catch(()=>console.error('Acuse retomada no enviado'));
          }
          if(hallazgos.length)await rpc(db,'whatsapp_auditoria_registrar',{p_conv:c.id,p_message:m.id,p_paso:String(c.paso_actual??''),p_hallazgos:hallazgos,p_bloqueado:bloqueado}).catch(()=>console.error('Auditoría no registrada'));
        } catch {
          // A failed registration must hand off, never claim that a case exists.
          await rpc(db,'whatsapp_process_error',{p_token:token,p_message:m.id,p_revision:c.revision});
        }
        processed++;
      }
      await enviarPendientes();
      if(!agrupar||Date.now()>deadline-3000)break;
      const {count,error:pe}=await db.from('whatsapp_messages').select('id',{count:'exact',head:true}).eq('direccion','entrante').is('procesado_en',null);
      if(pe||!count)break;
    }
    try {await guardarAdjuntos(db,deadline);} catch {console.error('Adjuntos pendientes; se reintentará');}
    return {ready:true,processed};
  } finally {await rpc(db,'whatsapp_worker_release',{p_token:token});}
}
