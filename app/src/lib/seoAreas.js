export const SEO_AREAS = [['resumen','Dashboard'],['oportunidades','Oportunidades'],['contenidos','Contenidos'],['plan','Plan de trabajo'],['seguimiento','Resultados']];
export const SEO_HERRAMIENTAS = ['consultas','analytics','business','tecnico','velocidad','tagmanager','conexiones'];
export function areaSEO(vista){
 if(vista==='diagnostico')return 'oportunidades';
 return SEO_AREAS.some(([id])=>id===vista)?vista:'resumen';
}
export function inventarioSEO(sitemap=[],search=null){
 const map=new Map();
 const agregar=(raw,fuente,metricas=null)=>{
  try {
   const u=new URL(raw);
   if(u.protocol!=='https:'||!['www.coproactiva.cl','coproactiva.cl'].includes(u.hostname))return;
   const ruta=u.pathname;
   if(!/^\/[a-zA-Z0-9/_.-]*$/.test(ruta)||ruta.includes('..')||ruta.includes('//'))return;
   const actual=map.get(ruta)||{ruta,sitemap:false,metricas:null};
   if(fuente==='sitemap')actual.sitemap=true;
   if(metricas)actual.metricas=metricas;
   actual.tipo=ruta==='/'?'Portada':ruta==='/blog/'?'Blog':ruta.startsWith('/blog-')||ruta.startsWith('/blog/')?'Artículo':ruta.startsWith('/servicios/')?'Servicio':ruta.includes('san-bernardo')?'Página local':'Otra página';
   map.set(ruta,actual);
  }catch{}
 };
 for(const url of sitemap||[])agregar(url,'sitemap');
 if(search?.disponible)for(const p of search.paginas||[])agregar(p.clave,'google',{clicks:p.clicks,impresiones:p.impresiones,ctr:p.ctr,posicion:p.posicion});
 return [...map.values()].sort((a,b)=>a.ruta.localeCompare(b.ruta));
}
export function rutasInventarioPendientes(inventario,revisadas=[]){
 const set=new Set(['/',...revisadas]);
 return inventario.filter(p=>!set.has(p.ruta)).map(p=>p.ruta);
}
