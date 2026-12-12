import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useSesion } from '../../lib/sesion';
import Icono from '../../componentes/Icono';
import {useWhatsAppAlertas} from '../../componentes/WhatsAppAlertas';
import WhatsAppMedia from '../../componentes/WhatsAppMedia';
import {nombreChat,inicialesChat,resumenChat,horaChat} from '../../lib/whatsappVista';
import WhatsAppAgente from '../../componentes/WhatsAppAgente';
import './WhatsApp.css';
const CentroInteligencia=lazy(()=>import('./CentroInteligencia'));

const STATES={bot:'Bot',esperando_usuario:'Bot',derivada:'Pendiente',atencion_humana:'Atención humana',cerrada:'Cerrada'};
const MOTIVES={residente:'Residente / copropietario',cotizacion:'Cotización',postulacion:'Postulación',proveedor:'Proveedor',otro:'Otro motivo'};
const AUTOMATION_MESSAGES=[
 {id:'administracion',title:'Cambio de administración',intro:'Perfecto. Para continuar con la cotización de administración, te enviaré unas preguntas para conocer mejor tu comunidad.'},
 {id:'primera_administracion',title:'Primera administración',intro:'Con gusto podemos ayudarte con la primera administración. Te enviaré unas preguntas para preparar la propuesta.'},
 {id:'auditoria',title:'Auditoría',intro:'Para preparar una propuesta de auditoría, te enviaré unas preguntas sobre tu comunidad.'},
 {id:'asesoria',title:'Asesoría',intro:'Para orientarte con una propuesta de asesoría, te enviaré unas preguntas sobre tu comunidad.'}
];
const date=v=>v?new Date(v).toLocaleString('es-CL',{dateStyle:'short',timeStyle:'short'}):'-';
export default function WhatsApp() {
 const {perfil}=useSesion();
 if(!perfil?.activo||!['admin','superadmin'].includes(perfil.rol))return <Navigate to="/" replace/>;
 return <WhatsAppInterno perfil={perfil}/>;
}
function WhatsAppInterno({perfil}) {
 const {vista}=useParams();const [params,setParams]=useSearchParams();const configView=vista==='configuracion',flowsView=vista==='automatizaciones',inteligenciaView=vista==='inteligencia';
 const {lecturas}=useWhatsAppAlertas();
 const [chatDirecto,setChatDirecto]=useState(null);
 const [autoOpen,setAutoOpen]=useState(false),[autoService,setAutoService]=useState(''),[autoComuna,setAutoComuna]=useState(''),[autoIntro,setAutoIntro]=useState('Perfecto. Para continuar con la cotización, te enviaré unas preguntas para conocer mejor tu comunidad.');
 const historyRef=useRef(null),scrollBottom=useRef(true),viewportRef=useRef(null);
 const [mobile,setMobile]=useState(()=>window.matchMedia('(max-width: 899px)').matches);
 useEffect(()=>{const mq=window.matchMedia('(max-width: 899px)');const change=()=>setMobile(mq.matches);mq.addEventListener('change',change);return()=>mq.removeEventListener('change',change);},[]);
 const [items,setItems]=useState([]),[selected,setSelected]=useState(null),[messages,setMessages]=useState([]),[events,setEvents]=useState([]),[admins,setAdmins]=useState([]);
 const [page,setPage]=useState(0);
 const [historialId,setHistorialId]=useState(null);
 const seleccionadoRef=useRef(selected);seleccionadoRef.current=selected;
 const ultimoMarcado=useRef({});
 const [previewError,setPreviewError]=useState(false),[olderAvailable,setOlderAvailable]=useState(false),[olderBusy,setOlderBusy]=useState(false);
 const historySequence=useRef(0),olderLoaded=useRef(false),olderRequest=useRef(0);
 const secuenciaCarga=useRef(0);
 const [filter,setFilter]=useState(()=>params.get('estado')==='derivada'?'derivada':'todas'),[query,setQuery]=useState(''),[answer,setAnswer]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [loadError,setLoadError]=useState(''),[historyError,setHistoryError]=useState(''),[settingsError,setSettingsError]=useState('');
 const [config,setConfig]=useState(null),[missing,setMissing]=useState(null),[owner,setOwner]=useState(''),[enabled,setEnabled]=useState(false);
 const [communities,setCommunities]=useState([]),[community,setCommunity]=useState('');
 const [units,setUnits]=useState([]),[unit,setUnit]=useState(''),[validationNote,setValidationNote]=useState(''),[draft,setDraft]=useState('');
 useEffect(()=>{if(params.get('estado')==='derivada'){setFilter('derivada');setPage(0);}},[params]);
 const load=useCallback(async()=>{
   const turno=++secuenciaCarga.current;
   const result=await supabase.rpc('whatsapp_chats',{p_estado:filter,p_busqueda:query,p_pagina:page});
   if(turno!==secuenciaCarga.current)return;
   if(result.error){setLoadError(result.error.message);setLoading(false);return;}
   setLoadError('');
   const filas=result.data??[];
   if(!filas.length){setItems([]);setPreviewError(false);setLoading(false);return;}
   setPreviewError(false);setItems(filas);
   setLoading(false);
 },[filter,query,page]);
 useEffect(()=>{const t=setTimeout(load,250);const timer=setInterval(()=>{if(document.visibilityState==='visible')load();},10000);const resume=()=>{if(document.visibilityState==='visible')load();};window.addEventListener('online',resume);document.addEventListener('visibilitychange',resume);return()=>{clearTimeout(t);clearInterval(timer);window.removeEventListener('online',resume);document.removeEventListener('visibilitychange',resume);secuenciaCarga.current++;};},[load]);
 const settingsSequence=useRef(0);
 const loadSettings=useCallback(async()=>{
   const turno=++settingsSequence.current;
   const [a,c]=await Promise.all([supabase.from('perfiles').select('id,nombre').eq('activo',true).in('rol',['admin','superadmin']).order('nombre'),supabase.rpc('whatsapp_config_publica')]);
   if(turno!==settingsSequence.current)return;
   if(!a.error)setAdmins(Array.isArray(a.data)?a.data:[]);
   if(!c.error){setConfig(c.data);setOwner(c.data?.responsable_recepcion??'');setEnabled(Boolean(c.data?.habilitado));}
   setSettingsError(a.error?.message||c.error?.message||'');
 },[]);
 useEffect(()=>{loadSettings();window.addEventListener('online',loadSettings);return()=>{settingsSequence.current++;window.removeEventListener('online',loadSettings);};},[loadSettings]);
 useEffect(()=>{if(!settingsError)return;const retry=setInterval(()=>{if(document.visibilityState==='visible')loadSettings();},10000);return()=>clearInterval(retry);},[settingsError,loadSettings]);
 const listado=items.find(x=>x.id===selected||x.atenciones?.some(a=>a.id===selected));
 const directo=chatDirecto?.atenciones?.some(a=>a.id===selected)?chatDirecto:null;
 const current=listado&&directo?(new Date(listado.actividad_chat)>new Date(directo.actividad_chat)?listado:directo):listado||directo;
 const enlaceChat=params.get('conversacion');
 useEffect(()=>{
  if(!/^[0-9a-f-]{36}$/i.test(enlaceChat||'')){setSelected(null);setChatDirecto(null);return;}
  setSelected(enlaceChat);
 },[enlaceChat]);
 function abrirChat(id){setSelected(id);setChatDirecto(null);scrollBottom.current=true;const p=new URLSearchParams(params);p.set('conversacion',id);setParams(p);}
 function volverBandeja(){setSelected(null);setChatDirecto(null);setAutoOpen(false);const p=new URLSearchParams(params);p.delete('conversacion');setParams(p,{replace:true});}
 useEffect(()=>{setAutoOpen(false);setAutoService('');setAutoComuna('');setAutoIntro('Perfecto. Para continuar con la cotización, te enviaré unas preguntas para conocer mejor tu comunidad.');scrollBottom.current=true;setAnswer('');},[selected,current?.id]);
 const chatMobile=mobile&&Boolean(selected)&&!configView&&!flowsView;
 useEffect(()=>{
   if(!chatMobile)return;
   const body=document.body,old=body.style.overflow,html=document.documentElement,oldHtml=html.style.overflow;
   const el=viewportRef.current,viewport=window.visualViewport;
   body.classList.add('wa-chat-abierto');body.style.overflow='hidden';html.style.overflow='hidden';
   const size=()=>{if(el){el.style.setProperty('--wa-viewport-height',(viewport?.height||window.innerHeight)+'px');el.style.setProperty('--wa-viewport-top',(viewport?.offsetTop||0)+'px');}};
   size();viewport?.addEventListener('resize',size);viewport?.addEventListener('scroll',size);window.addEventListener('resize',size);
   return()=>{body.classList.remove('wa-chat-abierto');body.style.overflow=old;html.style.overflow=oldHtml;viewport?.removeEventListener('resize',size);viewport?.removeEventListener('scroll',size);window.removeEventListener('resize',size);el?.style.removeProperty('--wa-viewport-height');el?.style.removeProperty('--wa-viewport-top');};
 },[chatMobile]);
 useEffect(()=>{if(historialId===selected&&scrollBottom.current&&historyRef.current)historyRef.current.scrollTop=historyRef.current.scrollHeight;},[messages,historialId,selected]);

 const history=useCallback(async()=>{
   if(!selected)return;
   const turno=++historySequence.current;
   const detail=await supabase.rpc('whatsapp_chats',{p_conv:selected});
   if(seleccionadoRef.current!==selected||turno!==historySequence.current)return;
   if(detail.error||!detail.data?.[0]){setHistoryError(detail.error?.message||'No se encontró el chat.');return;}
   const chat=detail.data[0],ids=chat.atenciones.map(a=>a.id);
   setChatDirecto(chat);
   const results=await Promise.all([
     supabase.from('whatsapp_messages').select('id,conversation_id,direccion,tipo,contenido,estado,creado_en,es_bot,metadatos,error_codigo,orden').in('conversation_id',ids).order('orden',{ascending:false}).limit(500),
     supabase.from('whatsapp_events').select('id,conversation_id,evento,detalle,creado_en,actor:perfiles(nombre)').in('conversation_id',ids).order('creado_en',{ascending:false}).limit(80)
   ]);
   if(seleccionadoRef.current!==selected||turno!==historySequence.current)return;
   setHistoryError(results.find(r=>r.error)?.error?.message||'');
   if(!results[0].error){
     const latest=results[0].data??[];
     setMessages(prev=>{
       const floor=latest.at(-1)?.orden;
       const kept=olderLoaded.current&&floor!=null?prev.filter(m=>Number(m.orden)<Number(floor)):[];
       return [...new Map([...kept,...latest].map(m=>[m.id,m])).values()].sort((a,b)=>Number(a.orden)-Number(b.orden));
     });
     if(!olderLoaded.current)setOlderAvailable(latest.length===500);
     setHistorialId(selected);
   }
   if(!results[1].error)setEvents(results[1].data??[]);
 },[selected]);
 async function loadOlder(){
   if(olderBusy||!olderAvailable||!current||!messages.length)return;
   const anchor=selected,request=++olderRequest.current,ids=current.atenciones.map(a=>a.id);
   setOlderBusy(true);scrollBottom.current=false;
   try{
     const r=await supabase.from('whatsapp_messages').select('id,conversation_id,direccion,tipo,contenido,estado,creado_en,es_bot,metadatos,error_codigo,orden').in('conversation_id',ids).lt('orden',messages[0].orden).order('orden',{ascending:false}).limit(500);
     if(seleccionadoRef.current!==anchor||request!==olderRequest.current)return;
     if(r.error){setError(r.error.message);return;}
     olderLoaded.current=true;
     setMessages(prev=>[...new Map([...(r.data??[]),...prev].map(m=>[m.id,m])).values()].sort((a,b)=>Number(a.orden)-Number(b.orden)));
     setOlderAvailable((r.data??[]).length===500);
   }finally{if(request===olderRequest.current)setOlderBusy(false);}
 }
 useEffect(()=>{historySequence.current++;olderRequest.current++;olderLoaded.current=false;setOlderAvailable(false);setOlderBusy(false);setHistoryError('');setHistorialId(null);setMessages([]);setEvents([]);setAnswer('');setDraft('');setUnit('');setValidationNote('');history();const resume=()=>{if(document.visibilityState==='visible')history();};const t=setInterval(resume,7000);window.addEventListener('online',resume);document.addEventListener('visibilitychange',resume);return()=>{clearInterval(t);window.removeEventListener('online',resume);document.removeEventListener('visibilitychange',resume);historySequence.current++;olderRequest.current++;};},[history]);
 useEffect(()=>{
  if(!current||historialId!==selected)return;
  const ordenes={};
  for(const m of messages)if(m.direccion==='entrante'&&m.conversation_id)ordenes[m.conversation_id]=Math.max(ordenes[m.conversation_id]||0,Number(m.orden));
  let activo=true;
  async function marcar(){
   if(!activo||document.visibilityState!=='visible'||seleccionadoRef.current!==selected)return;
   const pendientes=Object.entries(ordenes).filter(([id,orden])=>Number(ultimoMarcado.current[id]||0)<orden);
   await Promise.all(pendientes.map(async([id,orden])=>{
     ultimoMarcado.current[id]=orden;
     const {error}=await supabase.rpc('whatsapp_marcar_leido',{p_conv:id,p_orden:orden});
     if(error&&ultimoMarcado.current[id]===orden)delete ultimoMarcado.current[id];
   }));
   if(pendientes.length)window.dispatchEvent(new Event('coproactiva:whatsapp-cambio'));
  }
  marcar();document.addEventListener('visibilitychange',marcar);
  return()=>{activo=false;document.removeEventListener('visibilitychange',marcar);};
 },[current?.id,historialId,selected,messages]);
 useEffect(()=>{if(!selected)return;setDraft(current?.datos?.descripcion??'');},[selected,current?.datos?.descripcion]);
 async function action(name,value) {
   if(!current?.id)return;
   setBusy(true);setError('');
   const {error}=await supabase.rpc('whatsapp_accion',{p_conv:current.id,p_accion:name,p_valor:value??null});
   if(error)setError(error.message);else {if(name==='responder')setAnswer('');await Promise.all([load(),history()]);window.dispatchEvent(new CustomEvent('coproactiva:whatsapp-cambio'));if(name==='responder')supabase.functions.invoke('whatsapp-worker').then(r=>{if(r.error)setError('Mensaje en cola. Revisa su estado de envío.');});}
   setBusy(false);
 }
 async function encenderBot(){
   if(busy||!current?.id)return;
   setBusy(true);setError('');
   const {error}=await supabase.rpc('whatsapp_activar_bot',{p_conv:current.id});
   if(error)setError(error.message);else {await Promise.all([load(),history()]);window.dispatchEvent(new CustomEvent('coproactiva:whatsapp-cambio'));supabase.functions.invoke('whatsapp-worker').then(()=>Promise.all([load(),history()]));}
   setBusy(false);
 }
 async function iniciarCotizacion(){
   if(busy||!current?.id||!autoService||!autoIntro.trim())return;
   setBusy(true);setError('');
   try{
     const r=await supabase.rpc('whatsapp_iniciar_cotizacion',{p_conv:current.id,p_servicio:autoService,p_comuna:autoComuna.trim()||null,p_intro:autoIntro.trim()});
     if(r.error){setError(r.error.message);return;}
     setAutoOpen(false);scrollBottom.current=true;await Promise.all([load(),history()]);window.dispatchEvent(new CustomEvent('coproactiva:whatsapp-cambio'));
     const envio=await supabase.functions.invoke('whatsapp-worker');if(envio.error)setError('Automatización iniciada. El mensaje quedó en cola; revisa su estado.');
   }catch{setError('No se pudo completar la operación. Revisa el historial antes de reintentar.');}finally{setBusy(false);}
 }
 async function readiness(){setError('');const r=await supabase.functions.invoke('whatsapp-worker',{body:{action:'readiness'}});if(r.error)setError('No se pudo verificar la conexión.');else setMissing(r.data.missing);}
 useEffect(()=>{if(configView&&perfil.rol==='superadmin')readiness();},[configView,perfil.rol]);
 async function saveConfig(){setBusy(true);const r=await supabase.rpc('whatsapp_configurar',{p_habilitado:enabled,p_responsable:owner||null});if(r.error)setError(r.error.message);else {setConfig({habilitado:enabled,responsable_recepcion:owner});await readiness();}setBusy(false);}
 async function loadUnits(){const r=await supabase.from('comunidades').select('id,nombre').in('estado',['activo','marcha_blanca']).order('nombre');if(r.error)setError(r.error.message);else setCommunities(r.data??[]);}
 async function selectCommunity(id){setCommunity(id);setUnit('');const r=await supabase.from('unidades').select('id,numero').eq('comunidad_id',id).order('numero');if(r.error)setError(r.error.message);else setUnits(r.data??[]);}
 async function validate(){setBusy(true);const r=await supabase.rpc('whatsapp_validar',{p_conv:current.id,p_unidad:unit,p_nota:validationNote});if(r.error)setError(r.error.message);else await Promise.all([load(),history()]);setBusy(false);}
 async function createCase(){
   if(!window.confirm('¿Confirmas registrar esta solicitud en Bitácora?'))return;
   setBusy(true);setError('');
   const p=await supabase.rpc('whatsapp_preparar_solicitud',{p_conv:current.id,p_descripcion:draft});
   if(p.error){setError(p.error.message);setBusy(false);return;}
   await action('crear_bitacora');setBusy(false);
 }
 if((configView||flowsView)&&perfil.rol!=='superadmin')return <Navigate to="/whatsapp" replace/>;
 const lastIncoming=current?.ultimo_entrante||messages.filter(x=>x.direccion==='entrante'&&x.conversation_id===current?.id).at(-1)?.creado_en;
 const openWindow=lastIncoming&&Date.now()-new Date(lastIncoming).getTime()<86400000;
 const isOwner=current?.estado==='atencion_humana'&&current?.asignado_a===perfil.id;
 const visible=items;
 const unreadFor=x=>(x.atenciones??[{id:x.id}]).reduce((n,a)=>n+Number(lecturas[a.id]||0),0);
 const activeIds=new Map((current?.atenciones??[]).map(a=>[a.id,a]));
 const canAutomate=isOwner&&openWindow&&config?.habilitado&&!current?.bitacora_id&&!current?.prospecto_id&&!current?.postulante_id&&!current?.proveedor_id;
 const content=<div ref={viewportRef} className={'pantalla wa-page modulo-unificado'+(chatMobile?' wa-chat-mobile':'')}>
   {!chatMobile&&<header className="encabezado modulo-cabecera wa-header"><div className="wa-header-intro"><span className="modulo-etiqueta-area">Operaciones de comunidades</span><h1 className="h3">WhatsApp</h1><p className="chico apagado">Recepción de solicitudes y atención de administración.</p></div><span className={'wa-status '+(config?.habilitado?'habilitado':'pendiente')}><span className="wa-status-dot" aria-hidden="true"/>{config?.habilitado?'Canal habilitado':'Pendiente de conexión'}</span></header>}
   <div className="cuerpo modulo-contenido wa-body">
   {!chatMobile&&<nav className="wa-tabs ui-pestanas" aria-label="WhatsApp"><NavLink to="/whatsapp" end>Bandeja</NavLink><NavLink to="/whatsapp/inteligencia">Inteligencia</NavLink>{perfil.rol==='superadmin'&&<><NavLink to="/whatsapp/automatizaciones">Automatizaciones</NavLink><NavLink to="/whatsapp/configuracion">Configuración</NavLink></>}</nav>}
   {error&&<p className="aviso aviso-critico" role="alert">{error}</p>}
   {(settingsError||(!chatMobile&&loadError)||(selected&&historyError))&&<div className="aviso" role="status"><span>No se pudo actualizar {selected&&historyError?'el chat':settingsError?'la configuración':'la bandeja'}. Se conserva la información ya cargada.</span> <button type="button" className="boton boton-texto" onClick={()=>{if(loadError)load();if(historyError&&selected)history();if(settingsError)loadSettings();}}>Reintentar</button></div>}
   {inteligenciaView?<Suspense fallback={<p className="cargando">Cargando…</p>}><CentroInteligencia perfil={perfil}/></Suspense>
   :flowsView?<div className="tarjeta wa-box"><h2>Flujos de recepción</h2><p>Versión 2.0 · Recepción inteligente</p><ul><li>Residente: identificación (si es necesaria) → descripción en un mensaje → confirmación → Bitácora o revisión humana.</li><li>Cotización: datos de contacto y comunidad → confirmación → Prospectos (origen WhatsApp).</li><li>Postulación: nombre, comuna y área → currículum a contacto@coproactiva.cl.</li><li>Proveedor: presentación de servicios a contacto@coproactiva.cl.</li><li>Otro: nombre y motivo → atención humana.</li></ul><p>Las fotografías, documentos, audio y video compatibles pueden consultarse dentro de cada conversación. El archivo se guarda de forma privada; las imágenes y PDF se pueden vincular a una Bitácora validada. Durante una atención humana activa el bot permanece en silencio. Al volver a saludar en una atención derivada o tras 24 horas sin actividad ofrece retomar o iniciar otra consulta. Escribir Menú permite iniciar una nueva atención.</p><p>Las conversaciones cerradas vuelven al menú inicial con un nuevo mensaje. Cerrar una conversación no finaliza su Bitácora.</p></div>
   :configView?<div className="tarjeta wa-box"><h2>Conectar WhatsApp Cloud API</h2><p>El número actual usa WhatsApp Business. La recepción automática requiere conectarlo a Meta antes de habilitar el canal.</p><p>Webhook: <code>https://vnjqzpbtcccpnxngoqfx.supabase.co/functions/v1/whatsapp-webhook</code></p><p>Configura las credenciales de Meta como secretos de las funciones. No se guardan ni se muestran en esta pantalla.</p>{missing===null?<p>Verificando conexión…</p>:missing.length?<><p>Configuración pendiente:</p><ul>{missing.map(x=><li key={x}><code>{x}</code></li>)}</ul></>:<p>Credenciales configuradas. Verifica el webhook y prueba el número antes de habilitar.</p>}<label>Responsable de recepción automática<select value={owner} onChange={e=>setOwner(e.target.value)}><option value="">Seleccionar</option>{admins.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label><p className="chico apagado">Las Bitácoras automáticas quedarán bajo este responsable; el historial indicará que el registro lo generó el bot.</p><label><input type="checkbox" checked={enabled} disabled={missing===null||missing.length>0} onChange={e=>setEnabled(e.target.checked)}/> Habilitar recepción</label><button className="boton" disabled={busy||(!config?.habilitado&&enabled&&(missing===null||missing.length>0))} onClick={saveConfig}>Guardar</button><button className="boton boton-texto" onClick={readiness}>Verificar conexión</button></div>
   :<>{!chatMobile&&<><div className="wa-filters"><label className="sr-only" htmlFor="wa-search">Buscar conversaciones</label><input id="wa-search" placeholder="Buscar conversaciones" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/><label className="sr-only" htmlFor="wa-filter">Estado</label><select id="wa-filter" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}>{[['todas','Todas'],['bot','Bot'],['derivada','Pendientes'],['atencion_humana','Atención humana'],['cerrada','Cerradas']].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></div>
   {previewError&&<p className="chico apagado" role="status">No se pudo cargar la vista previa. Puedes abrir las conversaciones.</p>}</>}
   <div className={'wa-layout'+(current?' wa-layout-conversacion':'')}>
    {!chatMobile&&<aside className="wa-list" aria-label="Conversaciones">
     {loading?<p>Cargando…</p>:visible.length===0?<p className="apagado">{config?.habilitado?'No hay conversaciones en este filtro.':'La bandeja recibirá mensajes al conectar el número a Meta.'}</p>:visible.map(x=>{
       const nombre=nombreChat(x),iniciales=inicialesChat(nombre),m=x.ultimo_mensaje,noLeidos=unreadFor(x),activo=current?.contacto_id===x.contacto_id;
       return <button type="button" key={x.contacto_id} className={'wa-contact '+(activo?'selected':'')+(noLeidos?' wa-no-leido':'')} aria-pressed={activo} onClick={()=>abrirChat(x.id)}>
         <span className="wa-avatar" aria-hidden="true">{iniciales||<Icono nombre="telefono" size={20}/>}</span>
         <span className="wa-contact-main">
          <strong className="wa-contact-name">{nombre}</strong>
          <span className="wa-contact-preview" title={previewError?'Vista previa no disponible':resumenChat(m)}>{previewError?'Vista previa no disponible':resumenChat(m)}</span>
         </span>
         <span className="wa-contact-side">
          <time dateTime={m?.creado_en||x.ultima_interaccion}>{horaChat(m?.creado_en||x.ultima_interaccion)}</time>
          <span className={'wa-contact-estado estado-'+x.estado}>{STATES[x.estado]}</span>{noLeidos>0&&<span className="wa-globo-chat" aria-label={noLeidos+' mensajes sin leer'}>{noLeidos>99?'99+':noLeidos}</span>}
         </span>
       </button>;
     })}
     <div className="wa-pagination" aria-label="Paginación de conversaciones">
      {Number(items[0]?.total??0)>50||page>0?<><button className="boton boton-texto" disabled={page===0} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page+1} · {items[0]?.total??0} chats</span><button className="boton boton-texto" disabled={(page+1)*50>=Number(items[0]?.total??0)} onClick={()=>setPage(page+1)}>Siguiente</button></>:<span>{items[0]?.total??0} chats</span>}
     </div>
    </aside>}
   <section className="wa-detail" aria-label="Detalle de conversación">{!current?<div><button type="button" className="boton boton-texto wa-volver-bandeja" onClick={volverBandeja}>‹ Volver</button><p className="apagado">{selected?'Cargando conversación…':'Selecciona una conversación para atenderla.'}</p></div>:<><header className="wa-chat-header"><div className="wa-chat-title"><button type="button" className="wa-back" aria-label="Volver a conversaciones" onClick={volverBandeja}>‹</button><span className="wa-avatar" aria-hidden="true">{inicialesChat(nombreChat(current))}</span><div><h2>{nombreChat(current)}</h2><p>{STATES[current.estado]} · {MOTIVES[current.motivo]??'Sin motivo'}</p></div></div><details className="wa-chat-info"><summary>Datos y acciones de la conversación</summary><p>{current.contacto?.telefono}</p><p>{current.comunidad?.nombre??current.datos?.comunidad??''}{(current.unidad?.numero??current.datos?.unidad)?` · Casa ${current.unidad?.numero??current.datos?.unidad}`:''} · {current.validacion==='pendiente'?'Identidad pendiente de revisión':current.validacion==='humana'?'Identidad validada por administración':'Teléfono asociado'}</p><div className="wa-controls">{current.estado!=='cerrada'&&<><button className="boton" disabled={busy||Boolean(current.asignado_a&&current.asignado_a!==perfil.id)} onClick={()=>action('tomar')}>{isOwner?'Conversación tomada':'Tomar conversación'}</button><select aria-label="Reasignar conversación" value={current.asignado_a??''} disabled={busy} onChange={e=>e.target.value&&action('reasignar',e.target.value)}><option value="">Reasignar a…</option>{admins.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select><button className="boton boton-texto" disabled={busy} onClick={()=>window.confirm('¿Cerrar esta atención? La Bitácora seguirá abierta.')&&action('cerrar')}>Cerrar atención</button></>}{current.estado==='cerrada'&&<button className="boton" disabled={busy} onClick={()=>action('reabrir')}>Reabrir conversación</button>}{current.bitacora_id&&<Link to={`/bitacora/${current.bitacora_id}`}>Ver Bitácora</Link>}{current.prospecto_id&&<Link to="/pipeline">Ver Prospectos</Link>}{current.postulante_id&&<Link to="/proveedores/postulantes">Ver Postulantes</Link>}{current.proveedor_id&&<Link to={`/proveedores/${current.proveedor_id}`}>Ver proveedor</Link>}</div></details></header>
   <div ref={historyRef} onScroll={e=>{const el=e.currentTarget;scrollBottom.current=el.scrollHeight-el.clientHeight-el.scrollTop<120;}} className="wa-history" tabIndex={0} aria-label="Historial de mensajes">{olderAvailable&&<button type="button" className="boton boton-texto" disabled={olderBusy} onClick={loadOlder}>{olderBusy?'Cargando…':'Cargar mensajes anteriores'}</button>}{messages.map(m=><article key={m.id} className={'wa-message '+m.direccion}>{m.contenido&&<p>{m.contenido}</p>}{['imagen','documento','audio','video','sticker'].includes(m.tipo)?<WhatsAppMedia mensaje={m} bitacoraId={activeIds.get(m.conversation_id)?.bitacora_id} validacion={activeIds.get(m.conversation_id)?.validacion}/>:m.tipo==='otro'&&<small>Tipo de mensaje no compatible.</small>}<small>{date(m.creado_en)} · {m.direccion==='saliente'?`${m.es_bot?'Bot':'Administración'} · ${m.estado}`:'Recibido'}{m.error_codigo?` · ${m.error_codigo}`:''}</small></article>)}</div>
   <div className="wa-bottom"><p className="sr-only">Este canal recibe solicitudes. No compartir información privada, financiera ni gastos.</p>
   {isOwner&&!openWindow&&<p className="aviso">Pasaron 24 horas desde el último mensaje. Espera a que la persona vuelva a escribir para responder por aquí.</p>}
   {current.datos?.automatizacion_manual&&['bot','esperando_usuario'].includes(current.estado)&&<div className="wa-automation-active"><span>Automatización comercial activa</span><button type="button" className="boton boton-texto" disabled={busy||Boolean(current.asignado_a&&current.asignado_a!==perfil.id)} onClick={()=>action('tomar')}>Retomar atención</button></div>}
   {current.estado==='cerrada'&&<div className="wa-automation-active wa-bot-switch apagado"><span>Conversación cerrada. Reábrela para responder.</span><div className="wa-controls"><button type="button" className="boton" disabled={busy} onClick={()=>action('reabrir')}>Reabrir</button></div></div>}
   {current.estado!=='cerrada'&&!(current.datos?.automatizacion_manual&&['bot','esperando_usuario'].includes(current.estado))&&(()=>{
     const botOn=!['derivada','atencion_humana'].includes(current.estado),ajena=Boolean(current.asignado_a&&current.asignado_a!==perfil.id);
     return <div className={'wa-automation-active wa-bot-switch'+(botOn?'':' apagado')}><span>{botOn?'Bot encendido en este chat':'Bot apagado en este chat'}</span><div className="wa-controls">
       {!botOn&&!isOwner&&<button type="button" className="boton boton-texto" disabled={busy||ajena} onClick={()=>action('tomar')}>Tomar conversación</button>}
       <button type="button" className="boton boton-texto" disabled={busy||ajena} title={botOn?'El bot deja de responder y tú atiendes el chat':'El bot vuelve a responder desde el saludo cuando la persona escriba'} onClick={botOn?()=>action('tomar'):encenderBot}>{botOn?'Apagar bot':'Encender bot'}</button>
     </div></div>;
   })()}
   {canAutomate&&autoOpen&&!autoService&&<div id="wa-automation-picker" className="wa-automation-form wa-automation-picker" role="region" aria-label="Seleccionar mensaje automatizado">
     <div className="wa-picker-heading"><strong>Mensajes automatizados</strong><button type="button" className="wa-icon-button" aria-label="Cerrar selector" onClick={()=>setAutoOpen(false)}>×</button></div>
     <p className="chico apagado">Selecciona el mensaje que quieres enviar.</p>
     {AUTOMATION_MESSAGES.map(template=><button type="button" key={template.id} className="wa-template-option" onClick={()=>{setAutoService(template.id);setAutoIntro(template.intro);}}><Icono nombre="plantilla" size={22}/><span><strong>{template.title}</strong><small>{template.intro}</small></span></button>)}
   </div>}
   {canAutomate&&autoOpen&&autoService&&<form id="wa-automation-picker" className="wa-automation-form" onSubmit={e=>{e.preventDefault();iniciarCotizacion();}}>
    <strong>Recopilar datos comerciales</strong><p className="chico apagado">El bot hará las preguntas pendientes y registrará el prospecto al confirmar. Puedes retomar la atención en cualquier momento.</p>
    <div className="wa-picker-heading"><span><Icono nombre="plantilla"/> {AUTOMATION_MESSAGES.find(x=>x.id===autoService)?.title}</span><button type="button" className="boton boton-texto" onClick={()=>setAutoService('')}>Cambiar</button></div>
    <label>Comuna (si ya la conoces)<input value={autoComuna} maxLength={100} onChange={e=>setAutoComuna(e.target.value)} placeholder="Ej. San Miguel"/></label>
    <label>Mensaje inicial<textarea value={autoIntro} maxLength={600} onChange={e=>setAutoIntro(e.target.value)} required/></label>
    <p className="wa-automation-preview">{autoIntro}<br/><br/>¿Cuál es el nombre del edificio o comunidad?</p>
    <div className="wa-controls"><button type="button" className="boton boton-texto" onClick={()=>{setAutoOpen(false);setAutoService('');}}>Cancelar</button><button className="boton" disabled={busy||!autoService||!autoIntro.trim()}>Enviar e iniciar bot</button></div>
   </form>}
   <form onSubmit={e=>{e.preventDefault();if(isOwner&&openWindow&&answer.trim())action('responder',answer);}} className="wa-compose"><label className="sr-only" htmlFor="wa-answer">Respuesta de administración</label><textarea id="wa-answer" value={answer} maxLength={3500} disabled={!isOwner||!openWindow} onChange={e=>setAnswer(e.target.value)} placeholder={current.estado==='cerrada'?'Reabre la conversación para responder':isOwner?'Mensaje':'Toma la conversación para responder'}/><button type="button" className="wa-icon-button wa-clip" aria-label="Seleccionar mensaje automatizado" title="Mensajes automatizados" aria-expanded={canAutomate&&autoOpen} aria-controls={canAutomate&&autoOpen?'wa-automation-picker':undefined} disabled={busy||!canAutomate} onClick={()=>{setAutoService('');setAutoOpen(!autoOpen);}}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.4 11.6l-8.9 8.9a5.5 5.5 0 0 1-7.8-7.8L15 2.4a3.5 3.5 0 0 1 4.9 4.9L9.7 17.5a1.5 1.5 0 0 1-2.1-2.1l9.2-9.2"/></svg></button><button className="boton wa-send" aria-label="Enviar mensaje" title="Enviar" disabled={busy||!isOwner||!openWindow||!answer.trim()||!config?.habilitado}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/></svg></button></form></div><details className="wa-more"><summary>Validación, registros y trazabilidad</summary>
   <WhatsAppAgente key={current.id} conversacion={current} perfil={perfil}/>
   {isOwner&&current.motivo==='residente'&&<details className="wa-box"><summary>Validación y registro de solicitud</summary>{current.validacion==='pendiente'&&<><p>Confirma la identidad por un canal confiable conocido. Declarar una casa o un RUT no basta.</p><button className="boton boton-texto" onClick={loadUnits}>Elegir comunidad y casa</button><select aria-label="Comunidad validada" value={community} onChange={e=>selectCommunity(e.target.value)}><option value="">Seleccionar comunidad</option>{communities.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select><select aria-label="Comunidad y casa validada" value={unit} onChange={e=>setUnit(e.target.value)}><option value="">Seleccionar casa</option>{units.map(x=><option key={x.id} value={x.id}>Casa {x.numero}</option>)}</select><label>Cómo se verificó la identidad<textarea value={validationNote} maxLength={1000} onChange={e=>setValidationNote(e.target.value)}/></label><button className="boton" disabled={busy||!unit||validationNote.trim().length<10} onClick={validate}>Registrar validación</button></>}{!current.bitacora_id&&<><label>Descripción de la solicitud<textarea value={draft} maxLength={3500} onChange={e=>setDraft(e.target.value)}/></label><button className="boton" disabled={busy||current.validacion==='pendiente'||!draft.trim()} onClick={createCase}>Confirmar y crear Bitácora</button></>}</details>}
   <details className="wa-box"><summary>Atenciones anteriores</summary>{(current.atenciones??[]).filter(a=>a.id!==current.id).slice().reverse().map(a=><div key={a.id} className="wa-controls"><span>{date(a.iniciada_en)} · {STATES[a.estado]} · {MOTIVES[a.motivo]??'Sin motivo'}</span>{a.bitacora_id&&<Link to={`/bitacora/${a.bitacora_id}`}>Bitácora</Link>}{a.prospecto_id&&<Link to="/pipeline">Prospecto</Link>}{a.proveedor_id&&<Link to={`/proveedores/${a.proveedor_id}`}>Proveedor</Link>}{a.postulante_id&&<Link to="/proveedores/postulantes">Postulante</Link>}</div>)}</details><details className="wa-box"><summary>Trazabilidad</summary>{events.map(e=><p className="chico" key={e.id}>{date(e.creado_en)} · {e.evento.replaceAll('_',' ')} · {e.actor?.nombre??'Sistema'}</p>)}</details></details></>}</section></div></>}
 </div></div>;
 return chatMobile?createPortal(content,document.body):content;
}
