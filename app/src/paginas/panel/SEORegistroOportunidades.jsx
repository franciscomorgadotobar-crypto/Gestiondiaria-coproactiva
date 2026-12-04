import {useCallback,useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
const ESTADOS={pendiente:'Pendiente',planificada:'Planificada',postergada:'Postergada',descartada:'Descartada',resuelta:'Resuelta manualmente'};
export default function SEORegistroOportunidades({revision,estadoGuardado,claveInicial,soloPlan=false,onCambio,onLimpiarClave}){
 const [filas,setFilas]=useState([]),[error,setError]=useState(''),[cargando,setCargando]=useState(false),[pagina,setPagina]=useState(0),[seleccion,setSeleccion]=useState(null),[eventos,setEventos]=useState([]),[histError,setHistError]=useState(''),[histPagina,setHistPagina]=useState(0),[histCargando,setHistCargando]=useState(false),[nota,setNota]=useState(''),[guardando,setGuardando]=useState(false),[filtro,setFiltro]=useState('todos');
 const cargar=useCallback(async()=>{
  setCargando(true);setError('');
  try{let q=supabase.from('seo_oportunidades').select('clave,clase,titulo,ruta,consulta,fuente,creada_en,estado_gestion,nota_gestion');
   if(claveInicial)q=q.eq('clave',claveInicial);
   else if(soloPlan)q=q.eq('estado_gestion','planificada');
   else if(filtro!=='todos')q=q.eq('estado_gestion',filtro);
   const {data,error}=await q.order('creada_en',{ascending:false}).order('clave').range(pagina*25,pagina*25+24);
   if(error)throw error;setFilas(data||[]);
   if(claveInicial&&data?.length){setSeleccion(claveInicial);setNota(data[0].nota_gestion||'');}
  }catch(e){setError(e.message||'No se pudo cargar el registro SEO.');}finally{setCargando(false);}
 },[pagina,claveInicial,soloPlan,filtro]);
 useEffect(()=>{void cargar()},[cargar,revision]);
 useEffect(()=>{setPagina(0);setHistPagina(0);setSeleccion(null)},[claveInicial,filtro,soloPlan]);
 useEffect(()=>{
  let activo=true;setEventos([]);setHistError('');
  if(!seleccion)return;
  setHistCargando(true);
  supabase.from('seo_oportunidades_eventos').select('id,tipo,evidencia,propuesta_id,creado_en,actor_id').eq('oportunidad_clave',seleccion).order('creado_en',{ascending:false}).order('id',{ascending:false}).range(histPagina*25,histPagina*25+24).then(({data,error})=>{
    if(!activo)return;if(error)setHistError(error.message);else setEventos(data||[]);setHistCargando(false);
  },e=>{if(activo){setHistError(e.message);setHistCargando(false)}});
  return()=>{activo=false};
 },[seleccion,histPagina,revision]);
 async function decidir(f,estado){
  setGuardando(true);setHistError('');
  try{
   const {error}=await supabase.rpc('seo_decidir_hallazgo',{p_clave:f.clave,p_estado:estado,p_nota:nota.trim()});
   if(error)throw error;
   setFilas(prev=>prev.map(x=>x.clave===f.clave?{...x,estado_gestion:estado,nota_gestion:nota.trim()}:x));
   setHistPagina(0);onCambio?.();
  }catch(e){setHistError(e.message||'No se pudo registrar la decisión');}finally{setGuardando(false)}
 }
 return <section className="seo-inventario">
 <div className="seo-inventario-cabecera"><div><h2>{soloPlan?'Hallazgos planificados':'Registro de oportunidades'}</h2><p>Hallazgos, evidencias y decisiones. Una gestión manual no equivale a una publicación verificada.</p></div><button type="button" className="boton boton-secundario" onClick={cargar} disabled={cargando}>Actualizar registro</button></div>
 {estadoGuardado&&<p role="status" className="micro">{estadoGuardado}</p>}
 {claveInicial?<button type="button" className="boton boton-secundario" onClick={onLimpiarClave}>Ver todas las oportunidades</button>:!soloPlan&&<label>Estado de gestión <select value={filtro} onChange={e=>setFiltro(e.target.value)}><option value="todos">Todos</option>{Object.entries(ESTADOS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
 {error&&<p role="alert">{error}</p>}
 {cargando&&<p>Cargando registro…</p>}
 {!cargando&&!error&&!filas.length&&<p>{claveInicial?'Hallazgo aún no guardado. Actualiza los datos y vuelve a consultar.':'No hay hallazgos guardados en esta página.'}</p>}
 {filas.map(f=><article className="seo-inventario-item" key={f.clave}>
 <div><strong>{f.titulo}</strong><p className="micro">{f.fuente} · {f.ruta||f.consulta||f.clase} · {ESTADOS[f.estado_gestion]||'Pendiente'}</p>
 <button type="button" className="boton boton-secundario" onClick={()=>{setSeleccion(seleccion===f.clave?null:f.clave);setHistPagina(0);setNota(f.nota_gestion||'')}}>{seleccion===f.clave?'Cerrar historial':'Ver evidencia e historial'}</button>
 {seleccion===f.clave&&<div><p className="micro">Identidad: {f.clave}</p>
 <label>Observación de gestión<textarea value={nota} onChange={e=>setNota(e.target.value)} maxLength={1200} rows={3}/></label>
 <div className="seo-herramientas">{Object.entries(ESTADOS).filter(([k])=>k!==f.estado_gestion).map(([k,v])=><button type="button" className="boton boton-secundario" key={k} disabled={guardando} onClick={()=>decidir(f,k)}>{k==='pendiente'?'Reabrir':v}</button>)}</div>
 {histCargando&&<p>Cargando historial…</p>}{histError&&<p role="alert">{histError}</p>}
 {!histCargando&&!histError&&!eventos.length&&<p>Sin eventos en esta página.</p>}
 {eventos.map(e=><div key={e.id} className="seo-hallazgo">
 <strong>{e.tipo==='decision'?'Decisión de propuesta: '+e.evidencia.estado:e.tipo==='gestion'?'Gestión: '+(ESTADOS[e.evidencia.estado]||e.evidencia.estado):'Detección'}</strong><p className="micro">{new Date(e.creado_en).toLocaleString('es-CL')}{e.evidencia.desde?' · '+e.evidencia.desde+' a '+e.evidencia.hasta:''}</p>
 {e.tipo==='decision'?<><p>{e.evidencia.ruta} · {e.evidencia.titulo_propuesto}</p><p>{e.evidencia.descripcion_propuesta}</p>{e.evidencia.observaciones&&<p>{e.evidencia.observaciones}</p>}<small>Propuesta: {e.propuesta_id}</small></>:e.tipo==='gestion'?<p>{e.evidencia.observaciones||'Sin observación'}</p>:<><p>{e.evidencia.detalle}</p><p>{e.evidencia.diagnostico}</p>{e.evidencia.metricas&&<p>Impresiones: {e.evidencia.metricas.impresiones??'-'} · Clics: {e.evidencia.metricas.clicks??'-'} · CTR: {e.evidencia.metricas.ctr==null?'-':(e.evidencia.metricas.ctr*100).toFixed(2)+'%'} · Posición: {e.evidencia.metricas.posicion??'-'}</p>}{e.evidencia.datos?.rutas?.map(r=><p className="micro" key={r}>{r}</p>)}{e.evidencia.datos?.paginasConocidas!=null&&<p className="micro">Cobertura: {e.evidencia.datos.htmlRevisados}/{e.evidencia.datos.paginasConocidas} HTML verificados</p>}{e.evidencia.datos?.consultas?.map(q=><p className="micro" key={q.consulta}>{q.consulta}: {q.impresiones} impresiones</p>)}</>}
 </div>)}
 <button type="button" disabled={!histPagina||histCargando} onClick={()=>setHistPagina(p=>p-1)}>Anterior</button> <button type="button" disabled={eventos.length<25||histCargando} onClick={()=>setHistPagina(p=>p+1)}>Siguiente</button>
 </div>}
 </div></article>)}
 {!claveInicial&&<><button type="button" disabled={!pagina||cargando} onClick={()=>{setPagina(p=>p-1);setSeleccion(null)}}>Anterior</button> <span>Página {pagina+1}</span> <button type="button" disabled={filas.length<25||cargando} onClick={()=>{setPagina(p=>p+1);setSeleccion(null)}}>Siguiente</button></>}
 </section>
}
