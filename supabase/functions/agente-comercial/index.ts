// Agente comercial: ejecuta en orden los pasos de las automatizaciones encoladas
// (agente_ejecuciones). Invocado por cron con el token interno del worker.
// Cada paso es idempotente; si uno falla, los siguientes no se ejecutan y la
// ejecución se reintenta con espera creciente. Nunca envía correos.
import { createClient } from 'npm:@supabase/supabase-js@2.48.1';
import { sincronizarCarpetaProspecto } from '../_compartido/drive-prospecto.ts';
import { siguientePaso, esperaReintento, MAX_INTENTOS } from '../_shared/agente-pasos.mjs';

const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
async function rpc(db:any,name:string,args:any={}){const {data,error}=await db.rpc(name,args);if(error)throw error;return data;}

async function ejecutar(db:any,e:any){
  const hecho=(paso:string)=>e.pasos?.[paso]?.estado==='ok';
  const registrar=(paso:string,estado:string,resultado:any={},error:string|null=null)=>rpc(db,'agente_paso_registrar',{p_id:e.id,p_paso:paso,p_estado:estado,p_resultado:resultado,p_error:error});
  let paso='';
  try{
    for(;;){
      paso=siguientePaso(e.pasos,e.estado);
      if(!paso)break;
      if(paso==='propuesta'){const r=await rpc(db,'agente_paso_propuesta',{p_id:e.id});await registrar(paso,'ok',r);e.pasos={...e.pasos,propuesta:{estado:'ok',resultado:r}};continue;}
      if(paso==='seguimiento'){const r=await rpc(db,'agente_paso_seguimiento',{p_id:e.id});await registrar(paso,'ok',r);e.pasos={...e.pasos,seguimiento:{estado:'ok',resultado:r}};continue;}
      if(paso==='carpeta'){
        const r:any=await sincronizarCarpetaProspecto(db,e.prospecto_id);
        if(!r?.carpeta?.id)throw new Error('Drive no devolvió la carpeta del prospecto');
        const res={carpeta_id:r.carpeta.id,nombre:r.carpeta.name,etapa:r.etapa};
        await registrar(paso,'ok',res);e.pasos={...e.pasos,carpeta:{estado:'ok',resultado:res}};continue;
      }
      if(paso==='borrador'){
        const r:any=await rpc(db,'agente_paso_borrador',{p_id:e.id});
        if(r?.bloqueo){await registrar(paso,'bloqueado',r,r.bloqueo);await rpc(db,'agente_finalizar',{p_id:e.id,p_estado:'bloqueado',p_bloqueo:r.bloqueo,p_reintento:'15 minutes'});return 'bloqueado';}
        await registrar(paso,'ok',r);
        // Pendiente de aprobación: se revisa cada 15 min por si cambia el PDF o la propuesta.
        await rpc(db,'agente_finalizar',{p_id:e.id,p_estado:'pendiente_aprobacion',p_bloqueo:null,p_reintento:'15 minutes'});
        return 'pendiente_aprobacion';
      }
    }
    await rpc(db,'agente_finalizar',{p_id:e.id,p_estado:'completado',p_bloqueo:null,p_reintento:null});
    return 'completado';
  }catch(err:any){
    const msg=String(err?.message??err).slice(0,250);
    await registrar(paso||'desconocido','error',{},msg).catch(()=>{});
    const intentos=Number(e.intentos||1);
    if(intentos>=MAX_INTENTOS){
      await rpc(db,'agente_finalizar',{p_id:e.id,p_estado:'bloqueado',p_bloqueo:'Falló '+paso+' tras '+intentos+' intentos: '+msg,p_reintento:'6 hours'});
      return 'bloqueado';
    }
    await rpc(db,'agente_finalizar',{p_id:e.id,p_estado:'error_recuperable',p_bloqueo:paso+': '+msg,p_reintento:esperaReintento(intentos)});
    return 'error_recuperable';
  }
}

Deno.serve(async req=>{
  if(req.method!=='POST')return json({error:'Método no permitido'},405);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const interno=req.headers.get('X-Coproactiva-Worker');
  if(!interno)return json({error:'Sin permiso'},403);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(interno)))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const {data:cfg,error}=await db.from('whatsapp_config').select('cron_token_hash').eq('id',true).single();
  if(error||hash!==cfg?.cron_token_hash)return json({error:'Sin permiso'},403);
  const limite=Date.now()+40000,resultados:Record<string,number>={};
  try{
    while(Date.now()<limite){
      const e=await rpc(db,'agente_reclamar');
      if(!e)break;
      if(e.cancelada){resultados.cancelado=(resultados.cancelado||0)+1;continue;}
      const r=await ejecutar(db,e);
      resultados[r]=(resultados[r]||0)+1;
    }
    return json({ok:true,resultados});
  }catch{return json({error:'No se pudo procesar'},500);}
});
