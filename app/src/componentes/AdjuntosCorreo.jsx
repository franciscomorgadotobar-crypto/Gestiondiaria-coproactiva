import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import Icono from './Icono';
import {normalizarBusquedaCorreo} from '../lib/plantillasCorreo';
import SelectorCarpetaDrive from './SelectorCarpetaDrive';
import EnlacesSegurosDocumento from './EnlacesSegurosDocumento';
import './AdjuntosCorreo.css';

const MAX_BYTES=8*1024*1024;
const MAX_ARCHIVOS=3;
const ACCEPT='.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv';
const permitidos=new Set(['application/pdf','image/jpeg','image/png','image/webp','text/plain','text/csv',
 'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation']);
const textoTamano=b=>(Number(b)/1048576).toFixed(2).replace('.',',')+' MB';

/* Selector de archivos físicos para correo. Los bytes se transmiten solo desde
 * Drive al SMTP en la Edge Function; aquí se manejan únicamente IDs internos. */
export default function AdjuntosCorreo({seleccion=[],onChange,guardadosDrive={},onGuardarChange=()=>{},usuarioId='',prospectoId='',prospectoNombre='',adjuntoSugerido='',onInsertarEnlace=null}){
 const [biblioteca,setBiblioteca]=useState([]);
 const [comunidades,setComunidades]=useState([]);
 const [documentosGestor,setDocumentosGestor]=useState([]);
 const [origen,setOrigen]=useState('biblioteca');
 const [explorar,setExplorar]=useState(false);
 const [filtro,setFiltro]=useState('');
 const [categoria,setCategoria]=useState('General');
 const [error,setError]=useState('');
 const [aviso,setAviso]=useState('');
 const [ocupado,setOcupado]=useState(false);
 const [cargando,setCargando]=useState(true);
 const [seleccionandoCarpeta,setSeleccionandoCarpeta]=useState(null);
 const cargar=async()=>{
  setCargando(true);
  const [b,c,d]=await Promise.all([
   supabase.functions.invoke('correo-archivos',{body:{action:'list'}}),
   supabase.from('drive_archivos_comunidad')
    .select('id,nombre,mime,tamano,comunidad_id,creado_en')
    .is('eliminado_en',null).order('creado_en',{ascending:false}).limit(150),
   supabase.from('documentos_gestion').select('id,tipo,titulo,estado,version,contenido,actualizado_en')
    .in('estado',['aprobado','emitido']).order('actualizado_en',{ascending:false}).limit(80)
  ]);
  if(b.error||!b.data?.ok)setError(b.data?.error||b.error?.message||'No se pudo abrir la biblioteca.');
  else setBiblioteca(b.data.archivos||[]);
  if(!c.error)setComunidades(c.data||[]);
  if(!d.error)setDocumentosGestor(d.data||[]);
  setCargando(false);
 };
 useEffect(()=>{let activo=true;
  const run=async()=>{try{await cargar();}catch(e){if(activo)setError(e.message);}};
  run();return()=>{activo=false;};
 },[]);
 const opciones=useMemo(()=>{
   const todos=origen==='biblioteca'?biblioteca.map(f=>({...f,ref:'b:'+f.id})):
    origen==='comunidad'?comunidades.map(f=>({...f,ref:'c:'+f.id,categoria:'Documento de comunidad'})):[];
   const nombre=normalizarBusquedaCorreo(prospectoNombre);
   const coincide=f=>Boolean(nombre.length>=4&&normalizarBusquedaCorreo(f.nombre).includes(nombre));
   return todos.filter(f=>normalizarBusquedaCorreo(f.nombre).includes(normalizarBusquedaCorreo(filtro)))
     .sort((a,b)=>Number(coincide(b))-Number(coincide(a)));
 },[biblioteca,comunidades,origen,filtro,prospectoNombre]);
 const mapa=useMemo(()=>new Map([
   ...biblioteca.map(f=>['b:'+f.id,f]),
   ...comunidades.map(f=>['c:'+f.id,f])
 ]),[biblioteca,comunidades]);
 const tamanoTotal=seleccion.reduce((n,ref)=>n+Number(mapa.get(ref)?.tamano||0),0);
 function alternar(ref){
   if(ocupado)return;
   setError('');
   if(seleccion.includes(ref)){
    const restantes=seleccion.filter(x=>x!==ref);
    if(guardadosDrive[ref]){
     const siguiente={...guardadosDrive};
     delete siguiente[ref];
     onGuardarChange(siguiente);
    }
    if(seleccionandoCarpeta===ref)setSeleccionandoCarpeta(null);
    return onChange(restantes);
   }
   const documento=mapa.get(ref);
   if(!documento)return setError('Archivo no disponible, actualiza la biblioteca.');
   if(!permitidos.has(documento.mime))return setError('Este formato no puede enviarse como adjunto.');
   if(seleccion.length>=MAX_ARCHIVOS)return setError('Máximo tres archivos por correo.');
   if(tamanoTotal+Number(documento.tamano)>MAX_BYTES)return setError('Los archivos juntos no deben superar 8 MB.');
   onChange([...seleccion,ref]);
 }
 async function adjuntarDocumentoGestor(documento){
   if(ocupado)return;
   if(seleccion.length>=MAX_ARCHIVOS)return setError('Máximo tres archivos por correo.');
   setOcupado(true);setError('');setAviso('');
   try{
    const {generarPdfDocumento,nombrePdfDocumento}=await import('../lib/documentosPdf');
    const blob=generarPdfDocumento(documento);
    if(blob.size+tamanoTotal>MAX_BYTES)throw new Error('Este PDF supera el límite total de 8 MB');
    const nombre=nombrePdfDocumento(documento.titulo);
    const archivo=new File([blob],nombre,{type:'application/pdf'});
    const fd=new FormData();fd.append('action','upload');fd.append('categoria','Informes');fd.append('archivo',archivo,nombre);
    const {data,error:e}=await supabase.functions.invoke('correo-archivos',{body:fd});
    if(e||!data?.ok)throw new Error(data?.error||e?.message||'No fue posible adjuntar el documento');
    setBiblioteca(anterior=>[data.archivo,...anterior]);
    onChange([...seleccion,'b:'+data.archivo.id]);
    setAviso('PDF generado y adjuntado desde el Gestor documental: '+nombre);
   }catch(e){setError(e.message||'No fue posible generar el PDF');}
   finally{setOcupado(false);}
 }
 async function subir(event){
   const files=Array.from(event.target.files||[]);
   event.target.value='';
   if(!files.length)return;
   setOcupado(true);setError('');setAviso('');
   let count=0,seleccionados=[...seleccion],total=tamanoTotal;
   for(const archivo of files){
    if(seleccionados.length>=MAX_ARCHIVOS||total+archivo.size>MAX_BYTES){
     setError('Máximo tres archivos, 8 MB entre todos. Los demás no se subieron.');break;
    }
    if(!archivo.size||!archivo.name.match(/\.(pdf|jpe?g|png|webp|docx?|xlsx?|pptx?|txt|csv)$/i)){
     setError('Formato no admitido o archivo vacío: '+archivo.name);continue;
    }
    const fd=new FormData();
    fd.append('action','upload');fd.append('categoria',categoria);fd.append('archivo',archivo,archivo.name);
    try {
     const {data,error}=await supabase.functions.invoke('correo-archivos',{body:fd});
     if(error||!data?.ok)throw new Error(data?.error||error?.message||'Error al guardar');
     count++;total+=archivo.size;
     seleccionados.push('b:'+data.archivo.id);
     setBiblioteca(prev=>[data.archivo,...prev]);
    }catch(e){setError(archivo.name+': '+e.message);}
   }
   onChange(seleccionados);
   if(count)setAviso(count===1?'Archivo incorporado a la biblioteca y adjuntado.':count+' archivos incorporados a la biblioteca y adjuntados.');
   setOcupado(false);
 }
 return <section className="correo-adjuntos" aria-label="Adjuntos del correo">
  <div className="correo-adjuntos-cabecera">
   <strong>Adjuntos del correo</strong>
   <span className="micro apagado">{seleccion.length}/{MAX_ARCHIVOS} archivos · {textoTamano(tamanoTotal)} / 8 MB</span>
  </div>
  {adjuntoSugerido&&<p className="correo-adjuntos-indicacion"><strong>Adjunto indicado por la plantilla:</strong> {adjuntoSugerido}</p>}
  {!seleccion.length&&<p className="correo-adjuntos-vacio">Aún no hay archivos adjuntos. Elige un archivo o súbelo desde tu dispositivo.</p>}
  {!!seleccion.length&&<div className="correo-adjuntos-resumen">
   <strong>Archivos que se enviarán ({seleccion.length})</strong>
   <p className="micro apagado">Se incluyen como archivos físicos en este correo.</p>
   {seleccion.map(ref=><article className="correo-adjuntos-tarjeta" key={ref}>
    <div className="correo-adjuntos-doc">
     <span className="correo-adjuntos-nombre"><strong>{mapa.get(ref)?.nombre||'Archivo no disponible'}</strong></span>
     <span className="micro apagado">{textoTamano(mapa.get(ref)?.tamano||0)}</span>
     <button type="button" className="boton boton-texto" disabled={ocupado} onClick={()=>alternar(ref)} aria-label={'Quitar '+(mapa.get(ref)?.nombre||'archivo')}>Quitar</button>
    </div>
    <details className="correo-adjuntos-opciones" open={guardadosDrive[ref]?.carpeta_id?true:undefined}>
     <summary>Opciones de archivo{guardadosDrive[ref]?.carpeta_id?' · Copia en Drive':''}</summary>
    <div className="correo-guardar-drive">
     <label className="correo-guardar-drive-check">
      <input type="checkbox" checked={Boolean(guardadosDrive[ref]?.carpeta_id)}
       aria-label={'Guardar copia permanente de '+(mapa.get(ref)?.nombre||'este documento')+' en Google Drive'}
       onChange={e=>{
        if(e.target.checked)setSeleccionandoCarpeta(ref);
        else {
         const siguiente={...guardadosDrive};
         delete siguiente[ref];
         onGuardarChange(siguiente);
        }
       }}/>
      <span><strong>Guardar copia permanente en Google Drive</strong>
       <small>Selecciona una carpeta solo para este documento.</small></span>
     </label>
     {guardadosDrive[ref]?.carpeta_id&&<div className="correo-guardar-drive-destino">
      <span>Carpeta: {guardadosDrive[ref].ruta||guardadosDrive[ref].carpeta_nombre}</span>
      <button type="button" className="boton boton-secundario" onClick={()=>setSeleccionandoCarpeta(ref)}>Cambiar carpeta</button>
     </div>}
    </div>
    {ref.startsWith('b:')&&mapa.get(ref)?.mime==='application/pdf'&&
      <EnlacesSegurosDocumento archivo={mapa.get(ref)}
        onInsertarEnCorreo={onInsertarEnlace}
        onInsertarSoloEnlace={onInsertarEnlace?url=>{onInsertarEnlace(url);alternar(ref);}:null}/>}
    </details>
   </article>)}
  </div>}
  <div className="correo-adjuntos-acciones">
   <label className="correo-adjuntos-cargar">
    <Icono nombre="adjuntar" size={18}/> {ocupado?'Preparando archivo…':'Subir archivo'}
    <input type="file" multiple accept={ACCEPT} disabled={ocupado} onChange={subir} aria-label="Adjuntar desde teléfono o computador"/>
   </label>
   <button type="button" className="boton boton-secundario" aria-expanded={explorar} onClick={()=>setExplorar(v=>!v)}>
    <Icono nombre="carpeta" size={18}/> {explorar?'Ocultar archivos':'Elegir archivos existentes'}
   </button>
  </div>
  <details className="correo-adjuntos-opciones">
   <summary>Opciones de subida y creación</summary>
   <label className="campo">Categoría en biblioteca
    <select value={categoria} onChange={e=>setCategoria(e.target.value)}>
     {['General','Comercial','Presentaciones','Propuestas','Contratos','Informes','Otros'].map(x=><option key={x}>{x}</option>)}
    </select>
   </label>
   <div className="correo-adjuntos-gestor">
    <Link target="_blank" rel="noopener noreferrer"
     to={'/documentos?origen=correo'+(prospectoId?'&prospecto='+encodeURIComponent(prospectoId):'')}>
     Abrir gestor documental para crear un documento
    </Link>
    <small>Se abrirá en otra pestaña para conservar el borrador. Los documentos aprobados o emitidos pueden adjuntarse como PDF real.</small>
   </div>
  </details>
  {error&&<p className="aviso aviso-critico" role="alert">{error}</p>}
  {aviso&&<p className="aviso" role="status">{aviso}</p>}
  {explorar&&<div className="correo-adjuntos-explorador">
   <strong>Elegir archivos existentes</strong>
   <div className="correo-adjuntos-origen" role="group" aria-label="Origen de los adjuntos">
    <button type="button" className={origen==='biblioteca'?'activo':''} aria-pressed={origen==='biblioteca'} onClick={()=>{setOrigen('biblioteca');setFiltro('');}}>Biblioteca interna</button>
    <button type="button" className={origen==='comunidad'?'activo':''} aria-pressed={origen==='comunidad'} onClick={()=>{setOrigen('comunidad');setFiltro('');}}>Documentos de comunidades</button>
    <button type="button" className={origen==='gestor'?'activo':''} aria-pressed={origen==='gestor'} onClick={()=>{setOrigen('gestor');setFiltro('');}}>Gestor documental</button>
   </div>
   <input aria-label="Buscar adjuntos" type="search" placeholder="Buscar por nombre…" value={filtro} onChange={e=>setFiltro(e.target.value)}/>
   {cargando?<p className="micro apagado">Cargando biblioteca…</p>
   :origen==='gestor'?<div className="correo-adjuntos-lista">
    {documentosGestor.filter(d=>normalizarBusquedaCorreo(d.titulo).includes(normalizarBusquedaCorreo(filtro))).map(d=>
      <div className="correo-adjuntos-doc" key={d.id}>
       <span className="correo-adjuntos-nombre">{d.titulo} - v{d.version}</span>
       <button type="button" className="boton boton-secundario" disabled={ocupado||seleccion.length>=MAX_ARCHIVOS}
        onClick={()=>adjuntarDocumentoGestor(d)}>Adjuntar PDF</button>
      </div>)}
    {!documentosGestor.some(d=>normalizarBusquedaCorreo(d.titulo).includes(normalizarBusquedaCorreo(filtro)))&&<p className="micro apagado">No hay documentos aprobados o emitidos que coincidan.</p>}
   </div>:<div className="correo-adjuntos-lista">
    {opciones.map(doc=><label key={doc.ref} className={'correo-adjuntos-doc correo-adjuntos-elegible'+(seleccion.includes(doc.ref)?' seleccionado':'')}>
     <input type="checkbox" disabled={ocupado} checked={seleccion.includes(doc.ref)} onChange={()=>alternar(doc.ref)}/>
     <span className="correo-adjuntos-nombre"><strong>{doc.nombre}</strong>
      <small>{textoTamano(doc.tamano)}{doc.categoria?' · '+doc.categoria:''}</small>
      {prospectoNombre.trim().length>=4&&normalizarBusquedaCorreo(doc.nombre).includes(normalizarBusquedaCorreo(prospectoNombre))&&<small>Coincide con el nombre del prospecto</small>}
     </span>
     <span className="correo-adjuntos-estado">{seleccion.includes(doc.ref)?'Adjuntado':'+ Adjuntar'}</span>
    </label>)}
    {!opciones.length&&<p className="micro apagado">No hay archivos que coincidan. Puedes subir uno desde tu dispositivo.</p>}
   </div>}
   <button type="button" className="boton boton-secundario" onClick={()=>setExplorar(false)}>Listo · {seleccion.length} adjunto{seleccion.length===1?'':'s'}</button>
  </div>}
  {seleccionandoCarpeta&&seleccion.includes(seleccionandoCarpeta)&&
   <SelectorCarpetaDrive usuarioId={usuarioId} seleccionActual={guardadosDrive[seleccionandoCarpeta]}
    documentoNombre={mapa.get(seleccionandoCarpeta)?.nombre||'Documento seleccionado'}
    onCerrar={()=>setSeleccionandoCarpeta(null)}
    onElegir={carpeta=>{
     onGuardarChange({...guardadosDrive,[seleccionandoCarpeta]:{...carpeta,operacion_id:crypto.randomUUID()}});
     setSeleccionandoCarpeta(null);
    }}/>}
 </section>;
}
