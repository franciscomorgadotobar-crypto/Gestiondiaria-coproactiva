// Carpeta Drive de un prospecto del Pipeline comercial (fuente única).
// La usan correo-archivos (acción del usuario) y agente-comercial (automatización).
// Identidad estable por UUID del prospecto; nunca por coincidencia de nombre.
import {
 buscarCarpeta, crearCarpeta, driveJson, nombreSeguro, buscarPorPropiedad, obtener, esDescendiente, DriveError, admin
} from './google-drive.ts';
import { raizComercial } from './drive-correo.ts';

const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const DB='correo_archivos_drive';
// La etapa siempre se lee desde el CRM; el cliente no elige el destino.
const ETAPAS_CRM:Record<string,string>={
 nuevo:'01 Nuevo',contacto:'02 Contacto',diagnostico:'03 Diagnóstico',
 propuesta:'04 Propuesta',negociacion:'05 Negociación',ganado:'06 Ganado',perdido:'07 Perdido'
};
type Db=ReturnType<typeof admin>;
async function mover(db:Db,id:string,padres:string[],destino:string,nombre?:string){
 const remover=padres.filter(p=>p!==destino);
 const params=new URLSearchParams({supportsAllDrives:'true',fields:'id,name,parents,appProperties'});
 if(!padres.includes(destino))params.set('addParents',destino);
 if(remover.length)params.set('removeParents',remover.join(','));
 return driveJson(db,'/drive/v3/files/'+encodeURIComponent(id)+'?'+params,{
  method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(nombre?{name:nombre}:{})
 });
}
async function leerProspecto(db:Db,id:string){
 const {data,error}=await db.from('prospectos').select('id,nombre_condominio,etapa').eq('id',id).maybeSingle();
 if(error)throw error;
 if(!data)throw new DriveError(404,'Prospecto no encontrado');
 if(!ETAPAS_CRM[data.etapa])throw new DriveError(422,'Etapa comercial no reconocida');
 return data;
}
export async function sincronizarCarpetaProspecto(db:Db,id:string){
 if(!UUID.test(id))throw new DriveError(400,'Prospecto inválido');
 let p=await leerProspecto(db,id);
 const {data:propuestas,error}=await db.from('propuestas_comerciales').select('id,datos').eq('prospecto_id',id);
 if(error)throw error;
 // Identidad estable por UUID; no se busca ni se reasigna por nombre.
 let carpeta=await buscarPorPropiedad(db,'coproactiva_prospecto_id',id);
 if(!carpeta&&!propuestas?.length)return {carpeta:null,etapa:p.etapa};
 const raiz=await raizComercial(db);
 const embudo=await buscarCarpeta(db,raiz.id,'Pipeline comercial') ??
  await crearCarpeta(db,raiz.id,'Pipeline comercial',{coproactiva_tipo:'pipeline_comercial'});
 if(carpeta&&!(await esDescendiente(db,carpeta.id,embudo.id,12)))
  throw new DriveError(409,'La carpeta del prospecto está fuera del Pipeline comercial. Revisa su ubicación en Drive.');
 for(let intento=0;intento<3;intento++){
  p=await leerProspecto(db,id);
  const etiqueta=ETAPAS_CRM[p.etapa];
  const etapa=await buscarCarpeta(db,embudo.id,etiqueta) ??
   await crearCarpeta(db,embudo.id,etiqueta,{coproactiva_tipo:'etapa_crm',coproactiva_etapa:p.etapa});
  const nombre=nombreSeguro(p.nombre_condominio,'Prospecto')+' · '+id.slice(0,8);
  if(!carpeta){
   carpeta=await buscarPorPropiedad(db,'coproactiva_prospecto_id',id) ??
    await crearCarpeta(db,etapa.id,nombre,{coproactiva_tipo:'prospecto_crm',coproactiva_prospecto_id:id});
  }
  if(!(await esDescendiente(db,carpeta.id,embudo.id,12)))
   throw new DriveError(409,'La carpeta no pertenece al Pipeline comercial');
  if(!carpeta.parents?.includes(etapa.id)||carpeta.name!==nombre)
   carpeta=await mover(db,carpeta.id,carpeta.parents||[],etapa.id,nombre);
  // Recupera PDFs anteriores vinculados al prospecto que quedaron en la raíz.
  // Nunca mueve archivos de otro prospecto o una carpeta elegida manualmente.
  for(const propuesta of propuestas||[]){
   const archivoId=String(propuesta.datos?.pdfArchivado?.id||'');
   if(!UUID.test(archivoId))continue;
   const {data:a,error:e}=await db.from(DB).select('id,drive_file_id,carpeta_drive_id,categoria,mime')
    .eq('id',archivoId).is('eliminado_en',null).maybeSingle();
   if(e)throw e;
   if(!a||a.mime!=='application/pdf'||a.categoria!=='Propuestas comerciales'||!a.drive_file_id)continue;
   const meta=await obtener(db,a.drive_file_id);
   if(!meta||meta.trashed)continue;
   if(meta.parents?.includes(raiz.id)&&a.carpeta_drive_id===raiz.id)
    await mover(db,a.drive_file_id,meta.parents,carpeta.id);
   else if(!meta.parents?.includes(carpeta.id))continue;
   if(a.carpeta_drive_id!==carpeta.id){
    const {error:actualizar}=await db.from(DB).update({carpeta_drive_id:carpeta.id}).eq('id',a.id);
    if(actualizar)throw actualizar;
   }
  }
  // Reconciliar si otra sesión cambió la etapa durante el movimiento.
  const vigente=await leerProspecto(db,id);
  if(vigente.etapa===p.etapa&&vigente.nombre_condominio===p.nombre_condominio)
   return {carpeta:{id:carpeta.id,name:carpeta.name},etapa:p.etapa,etiqueta};
 }
 throw new DriveError(409,'El prospecto cambió durante la sincronización. Reintenta.');
}

