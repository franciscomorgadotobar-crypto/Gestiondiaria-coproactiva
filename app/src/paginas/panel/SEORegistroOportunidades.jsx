import {useCallback,useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
export default function SEORegistroOportunidades({revision,estadoGuardado}){
 const [filas,setFilas]=useState([]),[error,setError]=useState(''),[cargando,setCargando]=useState(false),[pagina,setPagina]=useState(0),[seleccion,setSeleccion]=useState(null),[eventos,setEventos]=useState([]),[histError,setHistError]=useState(''),[histPagina,setHistPagina]=useState(0),[histCargando,setHistCargando]=useState(false);
 const cargar=useCallback(async()=>{
  setCargando(true);setError('');
  try{const {data,error}=await supabase.from('seo_oportunidades').select('clave,clase,titulo,ruta,consulta,fuente,creada_en').order('creada_en',{ascending:false}).order('clave').range(pagina*25,pagina*25+24);
   if(error)throw error;setFilas(data||[]);
  }catch(e){setError(e.message||'No se pudo cargar el registro SEO.');}finally{setCargando(false);}
 },[pagina]);
 useEffect(()=>{void cargar()},[cargar,revision]);
 useEffect(()=>{
  let activo=true;setEventos([]);setHistError('');
  if(!seleccion)return;
  setHistCargando(true);
  supabase.from('seo_oportunidades_eventos').select('id,tipo,evidencia,propuesta_id,creado_en').eq('oportunidad_clave',seleccion).order('creado_en',{ascending:false}).order('id',{ascending:false}).range(histPagina*25,histPagina*25+24).then(({data,error})=>{
    if(!activo)return;if(error)setHistError(error.message);else setEventos(data||[]);setHistCargando(false);
  },e=>{if(activo){setHistError(e.message);setHistCargando(false)}});
  return()=>{activo=false};
 },[seleccion,histPagina,revision]);
 return <section className="seo-inventario">
 <div className="seo-inventario-cabecera"><div><h2>Registro de oportunidades</h2><p>Hallazgos guardados, evidencias y decisiones vinculadas. Las señales no son publicaciones.</p></div><button type="button" className="boton boton-secundario" onClick={cargar} disabled={cargando}>Actualizar registro</button></div>
 {estadoGuardado&&<p role="status" className="micro">{estadoGuardado}</p>}
 {error&&<p role="alert">{error}</p>}
 {cargando&&<p>Cargando registro…</p>}
 {!cargando&&!error&&!filas.length&&<p>No hay hallazgos guardados en esta página.</p>}
 {filas.map(f=><article className="seo-inventario-item" key={f.clave}>
 <div><strong>{f.titulo}</strong><p className="micro">{f.fuente} · {f.ruta||f.consulta||f.clase}</p>
 <button type="button" className="boton boton-secundario" onClick={()=>{setSeleccion(seleccion===f.clave?null:f.clave);setHistPagina(0)}}>{seleccion===f.clave?'Cerrar historial':'Ver evidencia e historial'}</button>
 {seleccion===f.clave&&<div><p className="micro">Identidad: {f.clave}</p>
 {histCargando&&<p>Cargando historial…</p>}{histError&&<p role="alert">{histError}</p>}
 {!histCargando&&!histError&&!eventos.length&&<p>Sin eventos en esta página.</p>}
 {eventos.map(e=><div key={e.id} className="seo-hallazgo">
 <strong>{e.tipo==='decision'?'Decisión: '+e.evidencia.estado:'Detección'}</strong><p className="micro">{new Date(e.creado_en).toLocaleString('es-CL')}{e.evidencia.desde?' · '+e.evidencia.desde+' a '+e.evidencia.hasta:''}</p>
 {e.tipo==='decision'?<><p>{e.evidencia.ruta} · {e.evidencia.titulo_propuesto}</p><p>{e.evidencia.descripcion_propuesta}</p>{e.evidencia.observaciones&&<p>{e.evidencia.observaciones}</p>}<small>Propuesta: {e.propuesta_id}</small></>:<><p>{e.evidencia.detalle}</p>{e.evidencia.metricas&&<p>Impresiones: {e.evidencia.metricas.impresiones??'-'} · Clics: {e.evidencia.metricas.clicks??'-'} · CTR: {e.evidencia.metricas.ctr==null?'-':(e.evidencia.metricas.ctr*100).toFixed(2)+'%'} · Posición: {e.evidencia.metricas.posicion??'-'}</p>}</>}
 </div>)}
 <button type="button" disabled={!histPagina||histCargando} onClick={()=>setHistPagina(p=>p-1)}>Anterior</button> <button type="button" disabled={eventos.length<25||histCargando} onClick={()=>setHistPagina(p=>p+1)}>Siguiente</button>
 </div>}
 </div></article>)}
 <button type="button" disabled={!pagina||cargando} onClick={()=>{setPagina(p=>p-1);setSeleccion(null)}}>Anterior</button> <span>Página {pagina+1}</span> <button type="button" disabled={filas.length<25||cargando} onClick={()=>{setPagina(p=>p+1);setSeleccion(null)}}>Siguiente</button>
 </section>
}
