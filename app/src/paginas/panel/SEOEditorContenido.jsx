import {useCallback,useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {slugSEO,esquemaEditorialSEO,bloquesEditoriales,validarEditorialSEO,nuevoEditorialSEO,datosEditorialSEO} from '../../lib/seoEditorial';
const ESTADOS={borrador:'Borrador',revision:'En revisión',aprobado:'Aprobado',preparando:'Preparando PR',preparado:'PR preparado',integrado:'Integrado, falta verificar',publicado:'Publicado y verificado',error_preparacion:'Error de preparación'};
function VistaPrevia({d}){
 const [movil,setMovil]=useState(false);
 return <section className="seo-editor-preview"><div className="seo-herramientas"><strong>Vista previa editorial</strong><button type="button" className="boton boton-texto" aria-pressed={!movil} onClick={()=>setMovil(false)}>Escritorio</button><button type="button" className="boton boton-texto" aria-pressed={movil} onClick={()=>setMovil(true)}>Móvil</button></div>
 <div className={'seo-editor-articulo '+(movil?'movil':'')}><p className="micro">Blog · Coproactiva</p><h2>{d.titulo||'Título del artículo'}</h2><p>{d.descripcion}</p>
 {/^\/assets\/[a-zA-Z0-9_.-]+\.(webp|png|jpg|jpeg)$/i.test(d.imagen_url||'')&&<img src={'https://www.coproactiva.cl'+d.imagen_url} alt={d.titulo}/>}
 {bloquesEditoriales(d.cuerpo).map((b,i)=>b.tipo==='h2'?<h3 key={i}>{b.texto}</h3>:b.tipo==='h3'?<h4 key={i}>{b.texto}</h4>:b.tipo==='ul'?<ul key={i}>{b.items.map((x,j)=><li key={j}>{x}</li>)}</ul>:<p key={i}>{b.texto}</p>)}
 {!!d.fuentes?.length&&<><h3>Fuentes</h3><ul>{d.fuentes.map((s,i)=><li key={i}>{s}</li>)}</ul></>}
 <p><strong>{d.cta}</strong></p></div>
 <div className="seo-hallazgo"><small>Vista previa de resultado de búsqueda (orientativa)</small><p><strong>{d.titulo_seo||'Título SEO'}</strong></p><p className="micro">coproactiva.cl/blog/{d.slug||'articulo'}/</p><p>{d.descripcion||'Meta descripción'}</p></div></section>
}
export default function SEOEditorContenido({ideas=[],ideaInicial=null,onIdeaUsada}){
 const [filas,setFilas]=useState([]),[d,setD]=useState(null),[error,setError]=useState(''),[aviso,setAviso]=useState(''),[cargando,setCargando]=useState(false),[guardando,setGuardando]=useState(false),[versiones,setVersiones]=useState([]),[verHistorial,setVerHistorial]=useState(false),[filtro,setFiltro]=useState('todos'),[pagina,setPagina]=useState(0),[vista,setVista]=useState('listado');
 const cargar=useCallback(async()=>{setCargando(true);setError('');try{
 let q=supabase.from('seo_contenidos').select('*');if(filtro!=='todos')q=q.eq('estado',filtro);
 const {data,error}=await q.order('editado_en',{ascending:false}).range(pagina*25,pagina*25+24);
 if(error)throw error;setFilas(data||[]);
 }catch(e){setError(e.message||'No se pudieron cargar los borradores');}finally{setCargando(false)}},[filtro,pagina]);
 useEffect(()=>{void cargar()},[cargar]);
 useEffect(()=>{if(ideaInicial){setD(nuevoEditorialSEO(ideaInicial.titulo,ideaInicial.id));setVista('editor');setVerHistorial(false);onIdeaUsada?.()}},[ideaInicial,onIdeaUsada]);
 function abrir(row){setD({...row,fuentes:row.fuentes||[],fecha_programada:row.fecha_programada||''});setVista('editor');setVerHistorial(false);setVersiones([]);setError('');setAviso('')}
 function cambiar(k,v){setD(old=>({...old,[k]:v,...(k==='titulo'&&!old.id&&!old.slug?{slug:slugSEO(v)}:{})}));setAviso('')}
 async function guardar(estado){
 if(!d)return;
 const errores=validarEditorialSEO(d,estado);
 if(errores.length){setError(errores.join(' '));return}
 setGuardando(true);setError('');setAviso('');
 try{
  const {data,error}=await supabase.rpc('seo_guardar_contenido',{p_datos:datosEditorialSEO(d,estado),p_id:d.id||null,p_version:d.version||null});
  if(error)throw error;
  setD({...data,fuentes:data.fuentes||[],fecha_programada:data.fecha_programada||''});
  setAviso('Versión '+data.version+' guardada: '+ESTADOS[data.estado]);await cargar();
 }catch(e){setError(e.message||'No se pudo guardar el contenido');}finally{setGuardando(false)}
 }
 async function historial(){
 if(!d?.id)return;
 setVerHistorial(v=>!v);if(verHistorial)return;
 try{const {data,error}=await supabase.from('seo_contenido_versiones').select('version,estado,datos,creado_en').eq('contenido_id',d.id).order('version',{ascending:false}).limit(50);if(error)throw error;setVersiones(data||[])}catch(e){setError(e.message||'No se pudo consultar historial')}
 }
 async function publicacion(accion){
 if(!d?.id)return;
 let confirmacion='';
 if(accion==='publicar'){confirmacion=window.prompt('Revisa el PR y escribe PUBLICAR para integrar el artículo en la web pública.');if(confirmacion!=='PUBLICAR')return}
 setGuardando(true);setError('');setAviso('');
 try{const {data,error}=await supabase.functions.invoke('seo-contenidos-publicacion',{body:{accion,id:d.id,version:d.version,confirmacion}});
 if(error){let mensaje=error.message;try{mensaje=(await error.context.json()).error||mensaje}catch{}throw Error(mensaje)}
 if(data.error)throw Error(data.error);
 if(data.contenido)setD({...data.contenido,fuentes:data.contenido.fuentes||[],fecha_programada:data.contenido.fecha_programada||''});
 setAviso(data.aviso||'Estado actualizado.');await cargar();
 }catch(e){setError(e.message||'No se pudo completar la publicación')}finally{setGuardando(false)}
 }
 const editable=d&&['borrador','revision'].includes(d.estado);
 return <section className="seo-inventario seo-editor">
 <div className="seo-inventario-cabecera"><div><h2>Gestión editorial</h2><p>Borradores, revisión, versiones y calendario. Ningún borrador se publica automáticamente.</p></div><button type="button" className="boton boton-primario" onClick={()=>abrir(nuevoEditorialSEO())}>Nuevo contenido</button></div>
 <div className="seo-herramientas"><button type="button" className="boton boton-secundario" onClick={()=>setVista('listado')}>Borradores</button><button type="button" className="boton boton-secundario" onClick={()=>setVista('calendario')}>Calendario</button>{d&&<button type="button" className="boton boton-secundario" onClick={()=>setVista('editor')}>Editor</button>}</div>
 {error&&<p role="alert" className="seo-aviso seo-aviso-error">{error}</p>}{aviso&&<p role="status">{aviso}</p>}
 {vista==='listado'&&<><label>Estado <select value={filtro} onChange={e=>{setFiltro(e.target.value);setPagina(0)}}><option value="todos">Todos</option>{Object.entries(ESTADOS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {cargando&&<p>Cargando contenidos…</p>}{!cargando&&!filas.length&&<p>Aún no hay contenidos guardados.</p>}
 {filas.map(f=><article className="seo-inventario-item" key={f.id}><div><strong>{f.titulo}</strong><p className="micro">{ESTADOS[f.estado]} · v{f.version}{f.fecha_programada?' · '+f.fecha_programada:''}</p></div><button className="boton boton-secundario" type="button" onClick={()=>abrir(f)}>Abrir</button></article>)}
 <div className="seo-herramientas"><button type="button" disabled={!pagina||cargando} onClick={()=>setPagina(v=>v-1)}>Anterior</button><span>Página {pagina+1}</span><button type="button" disabled={filas.length<25||cargando} onClick={()=>setPagina(v=>v+1)}>Siguiente</button></div>
 {!!ideas.length&&<><h3>Ideas detectadas</h3>{ideas.map(i=><article className="seo-inventario-item" key={i.id}><div><strong>{i.titulo}</strong><p className="micro">{i.porQue}</p></div><button className="boton boton-secundario" type="button" onClick={()=>abrir(nuevoEditorialSEO(i.titulo,i.id))}>Crear borrador</button></article>)}</>}
 </>}
 {vista==='calendario'&&<Calendario onAbrir={abrir}/>}
 {vista==='editor'&&d&&<>
 <p className="micro">{ESTADOS[d.estado]} {d.version?'· Versión '+d.version:''}</p>
 <div className="seo-editor-grid"><div className="seo-editor-form">
 <label>Título editorial <input disabled={!editable} value={d.titulo} maxLength={180} onChange={e=>cambiar('titulo',e.target.value)}/></label>
 <label>Slug de URL <input disabled={!editable} value={d.slug} maxLength={100} onChange={e=>cambiar('slug',e.target.value)}/></label>
 {editable&&<button type="button" className="boton boton-texto" onClick={()=>cambiar('slug',slugSEO(d.titulo))}>Generar slug desde título</button>}
 <label>Título SEO ({(d.titulo_seo||'').length}/80) <input disabled={!editable} value={d.titulo_seo} maxLength={80} onChange={e=>cambiar('titulo_seo',e.target.value)}/></label>
 <label>Meta descripción ({(d.descripcion||'').length}/200) <textarea disabled={!editable} value={d.descripcion} rows={3} maxLength={200} onChange={e=>cambiar('descripcion',e.target.value)}/></label>
 {editable&&<button type="button" className="boton boton-secundario" disabled={!!d.cuerpo.trim()} onClick={()=>cambiar('cuerpo',esquemaEditorialSEO(d.titulo))}>Insertar esquema editorial</button>}
 <label>Artículo (## encabezado, ### subtítulo, - lista) <textarea disabled={!editable} value={d.cuerpo} rows={15} maxLength={40000} onChange={e=>cambiar('cuerpo',e.target.value)}/></label>
 <label>Fuentes verificadas (un enlace HTTPS por línea) <textarea disabled={!editable} value={d.fuentes.join('\n')} rows={4} onChange={e=>cambiar('fuentes',e.target.value.split('\n'))} onBlur={()=>cambiar('fuentes',d.fuentes.map(s=>s.trim()).filter(Boolean))}/></label>
 <label>Imagen de portada (ruta existente del sitio) <input disabled={!editable} value={d.imagen_url} placeholder="/assets/imagen.webp" onChange={e=>cambiar('imagen_url',e.target.value)}/></label>
 <label>Llamada a la acción <input disabled={!editable} value={d.cta} maxLength={100} onChange={e=>cambiar('cta',e.target.value)}/></label>
 <label>Fecha propuesta de publicación <input disabled={!editable} type="date" value={d.fecha_programada} onChange={e=>cambiar('fecha_programada',e.target.value)}/></label>
 <div className="seo-herramientas">
 {editable&&<button type="button" className="boton boton-primario" disabled={guardando} onClick={()=>guardar('borrador')}>Guardar borrador</button>}
 {editable&&d.id&&<button type="button" className="boton boton-secundario" disabled={guardando} onClick={()=>guardar('revision')}>Enviar a revisión</button>}
 {d.estado==='revision'&&<button type="button" className="boton boton-secundario" disabled={guardando} onClick={()=>guardar('aprobado')}>Aprobar versión revisada</button>}
 {d.estado==='aprobado'&&<button type="button" className="boton boton-secundario" disabled={guardando} onClick={()=>guardar('borrador')}>Reabrir para editar</button>}
 {['aprobado','preparando','error_preparacion'].includes(d.estado)&&<button type="button" className="boton boton-primario" disabled={guardando} onClick={()=>publicacion('preparar')}>Preparar PR web</button>}
 {d.estado==='preparado'&&<button type="button" className="boton boton-primario" disabled={guardando} onClick={()=>publicacion('publicar')}>Publicar versión revisada</button>}
 {['preparado','integrado'].includes(d.estado)&&<button type="button" className="boton boton-secundario" disabled={guardando} onClick={()=>publicacion('verificar')}>Verificar publicación</button>}
 {d.pr_url&&<a href={d.pr_url} target="_blank" rel="noopener noreferrer">Revisar PR GitHub</a>}
 {d.estado==='publicado'&&<a href={'https://www.coproactiva.cl/blog/'+d.slug+'/'} target="_blank" rel="noopener noreferrer">Ver artículo publicado</a>}
 {d.id&&<button type="button" className="boton boton-texto" onClick={historial}>Historial de versiones</button>}
 </div>
 {d.verificacion_detalle&&<p className="micro">{d.verificacion_detalle}</p>}
 <p className="micro">Las fuentes y afirmaciones normativas deben revisarse antes de aprobar. La fecha programada es planificación, no publicación automática.</p>
 </div><VistaPrevia d={d}/></div>
 {verHistorial&&<div><h3>Versiones guardadas</h3>{versiones.map(v=><details className="seo-hallazgo" key={v.version}><summary>v{v.version} · {ESTADOS[v.estado]} · {new Date(v.creado_en).toLocaleString('es-CL')}</summary><h4>{v.datos.titulo}</h4><p>{v.datos.descripcion}</p><pre className="seo-editor-version">{v.datos.cuerpo}</pre></details>)}</div>}
 </>}
 </section>
}
function Calendario({onAbrir}){
 const [filas,setFilas]=useState([]),[error,setError]=useState(''),[pagina,setPagina]=useState(0);
 useEffect(()=>{let activo=true;supabase.from('seo_contenidos').select('*').not('fecha_programada','is',null).order('fecha_programada',{ascending:true}).range(pagina*30,pagina*30+29).then(({data,error})=>{if(!activo)return;if(error)setError(error.message);else setFilas(data||[])},e=>{if(activo)setError(e.message)});return()=>{activo=false}},[pagina]);
 return <div><h3>Calendario editorial</h3>{error&&<p role="alert">{error}</p>}{!filas.length&&!error&&<p>Sin contenidos con fecha programada.</p>}{filas.map(f=><article key={f.id} className="seo-inventario-item"><div><strong>{f.fecha_programada} · {f.titulo}</strong><p className="micro">{ESTADOS[f.estado]}</p></div><button type="button" className="boton boton-secundario" onClick={()=>onAbrir(f)}>Abrir</button></article>)}<button type="button" disabled={!pagina} onClick={()=>setPagina(v=>v-1)}>Anterior</button> <button type="button" disabled={filas.length<30} onClick={()=>setPagina(v=>v+1)}>Siguiente</button></div>
}
