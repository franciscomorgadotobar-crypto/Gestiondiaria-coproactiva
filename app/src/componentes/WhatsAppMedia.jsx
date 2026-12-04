import {useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';
import Icono from './Icono';
import './WhatsAppMedia.css';
const ETIQUETAS={imagen:'Fotografía',audio:'Mensaje de voz',video:'Video',documento:'Documento',sticker:'Sticker'};
const ERRORES={sin_referencia:'El mensaje no conserva una referencia recuperable.',archivo_grande:'El archivo supera el límite de 20 MB.',tipo_no_permitido:'Formato no admitido.',bitacora_no_vinculada_o_sin_validar:'Primero valida la solicitud y crea su Bitácora.',formato_bitacora_no_permitido:'Bitácora admite imágenes y PDF de hasta 10 MB.'};
async function pedir(action,id){
 const {data,error}=await supabase.functions.invoke('whatsapp-media',{body:{action,mensaje_id:id}});
 if(error){let detalle=null;try{detalle=await error.context?.json();}catch{}throw Error(detalle?.error||'archivo_no_disponible');}
 if(!data?.ok)throw Error(data?.error||'archivo_no_disponible');
 return data;
}
export default function WhatsAppMedia({mensaje,bitacoraId,validacion}){
 const [archivo,setArchivo]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[verGrande,setVerGrande]=useState(false),[vinculado,setVinculado]=useState(false);
 const [cargar,setCargar]=useState(false);
 const [reintento,setReintento]=useState(0);
 const esImagen=mensaje.tipo==='imagen'||mensaje.tipo==='sticker';
 // Las imágenes se cargan cuando entran al área visible; audio/documentos al pulsar.
 useEffect(()=>{
  if(!esImagen)return;const nodo=document.getElementById('wa-media-'+mensaje.id);if(!nodo)return;
  const io=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setCargar(true);io.disconnect();}},{rootMargin:'120px'});
  io.observe(nodo);return()=>io.disconnect();
 },[mensaje.id,esImagen]);
 useEffect(()=>{
  if(!cargar)return;let activo=true;setBusy(true);setError('');
  pedir('ver',mensaje.id).then(x=>{if(activo)setArchivo(x);}).catch(e=>{if(activo)setError(ERRORES[e.message]||'No se pudo recuperar el archivo. Puede haber caducado en Meta.');}).finally(()=>{if(activo)setBusy(false);});
  return()=>{activo=false;};
 },[cargar,mensaje.id,reintento]);
 useEffect(()=>{
  if(!archivo?.vence_en)return;
  const t=setTimeout(()=>setReintento(n=>n+1),Math.max(1000,archivo.vence_en-Date.now()-30000));return()=>clearTimeout(t);
 },[archivo?.vence_en]);
 async function descargar(){
  setBusy(true);setError('');try{const a=await pedir('descargar',mensaje.id);const link=document.createElement('a');link.href=a.url;link.rel='noopener noreferrer';link.click();}catch(e){setError(ERRORES[e.message]||'No se pudo descargar.');}finally{setBusy(false);}
 }
 async function vincular(){
  if(!window.confirm('¿Adjuntar este archivo al registro de Bitácora vinculado a esta conversación?'))return;
  setBusy(true);setError('');try{await pedir('vincular',mensaje.id);setVinculado(true);}catch(e){setError(ERRORES[e.message]||'No se pudo vincular el archivo.');}finally{setBusy(false);}
 }
 const titulo=ETIQUETAS[mensaje.tipo]||'Archivo';
 const puedeVincular=bitacoraId&&validacion!=='pendiente'&&archivo&&['image/jpeg','image/png','image/webp','application/pdf'].includes(archivo.mime)&&archivo.bytes<=10485760;
 return <div id={'wa-media-'+mensaje.id} className="wa-media">
  {archivo&&esImagen?<button type="button" className="wa-media-imagen" aria-label="Ampliar fotografía" onClick={()=>setVerGrande(true)}><img src={archivo.url} alt="Imagen recibida por WhatsApp" loading="lazy" onError={()=>setError('No se pudo mostrar la imagen. Pulsa reintentar.')}/></button>
   :archivo?.mime.startsWith('audio/')?<audio controls preload="metadata" src={archivo.url}/>
   :archivo?.mime.startsWith('video/')?<video controls playsInline preload="metadata" src={archivo.url}/>
   :<div className="wa-media-archivo"><Icono nombre="documento" size={24}/><span><strong>{archivo?.nombre||titulo}</strong>{archivo&&<small>{(archivo.bytes/1048576).toFixed(2)} MB</small>}</span></div>}
  {!archivo&&!busy&&<button type="button" className="boton boton-secundario" onClick={()=>{setCargar(true);setReintento(n=>n+1);}}>{error?'Reintentar':'Abrir '+titulo.toLowerCase()}</button>}
  {busy&&<small role="status">Recuperando archivo…</small>}
  {error&&<p role="alert" className="chico apagado">{error}</p>}
  {archivo&&<div className="wa-media-acciones">
    {error&&<button type="button" className="boton boton-texto" onClick={()=>setReintento(n=>n+1)}>Reintentar</button>}
    <button type="button" className="boton boton-texto" disabled={busy} onClick={descargar}>Descargar</button>
    {puedeVincular&&<button type="button" className="boton boton-texto" disabled={busy||vinculado} onClick={vincular}>{vinculado?'Vinculado a Bitácora':'Adjuntar a Bitácora'}</button>}
  </div>}
  {verGrande&&archivo&&<div className="wa-media-modal" role="dialog" aria-modal="true" aria-label="Fotografía ampliada" onClick={()=>setVerGrande(false)} onKeyDown={e=>{if(e.key==='Escape')setVerGrande(false);}}>
   <button type="button" autoFocus className="boton boton-secundario" onClick={()=>setVerGrande(false)}>Cerrar</button><img src={archivo.url} alt="Fotografía ampliada"/>
  </div>}
 </div>;
}
