import {useMemo,useState} from 'react';
export default function SEOContenidos({inventario,auditorias,onAuditar,onAnalizarTodo,cargando,pendientes,ideas=[],onIdea}){
 const [filtro,setFiltro]=useState('');
 const visibles=useMemo(()=>inventario.filter(p=>(p.ruta+' '+p.tipo).toLowerCase().includes(filtro.toLowerCase())),[inventario,filtro]);
 return <section className="seo-inventario">
 <div className="seo-inventario-cabecera"><div><h2>Inventario de contenidos</h2><p>URLs del sitemap y páginas observadas en Google. Una URL sin métricas no equivale a una URL desindexada.</p></div><button type="button" className="boton boton-primario" disabled={cargando||!pendientes} onClick={onAnalizarTodo}>{cargando?'Analizando…':'Analizar páginas pendientes'}</button></div>
 {ideas.length>0&&<div className="seo-exec-superficie"><h3>Nuevos contenidos sugeridos</h3><p className="micro">Hipótesis editoriales. Antes de crear un artículo, comprobar cobertura existente y demanda.</p>{ideas.map(i=><article className="seo-inventario-item" key={i.id}><div><strong>{i.titulo}</strong><p className="micro">{i.porQue} · {i.fuente}</p></div><button type="button" className="boton boton-secundario" onClick={()=>onIdea(i)}>Evaluar y planificar</button></article>)}</div>}
 <p className="micro">{inventario.length} páginas conocidas · {inventario.filter(p=>p.sitemap).length} en sitemap · {pendientes} sin revisar en esta sesión</p>
 <label>Buscar página o tipo <input type="search" value={filtro} onChange={e=>setFiltro(e.target.value)} placeholder="Ej. servicios, blog"/></label>
 {!visibles.length&&<p>Sin páginas para mostrar. Actualiza la auditoría del sitio.</p>}
 {visibles.map(p=>{const audit=auditorias[p.ruta];return <article key={p.ruta} className="seo-inventario-item"><div>
 <strong>{audit?.titulo||p.ruta}</strong><p className="micro">{p.tipo} · {p.sitemap?'En sitemap':'Solo observada en Google'} · {audit?.status?('HTTP '+audit.status):'HTML pendiente'}</p>
 {p.metricas?<p className="micro">{p.metricas.impresiones??'-'} impresiones · {p.metricas.clicks??'-'} clics · posición {p.metricas.posicion==null?'-':Number(p.metricas.posicion).toFixed(1)}</p>:<p className="micro">Sin métricas disponibles en el período</p>}
 {audit&&<p className="micro">{audit.problemas?.length||0} hallazgos técnicos en esta revisión</p>}
 </div><button type="button" className="boton boton-secundario" onClick={()=>onAuditar(p.ruta)}>Abrir auditoría</button></article>})}
 </section>;
}
