import {normalizarConsultaSEO as norm} from './seoEstadoOportunidades.js';
const relevantes=/administr|condomini|copropiedad|edificios|gastos comunes|comite|asamblea|morosidad/;
const temaDef=[
 {id:'cambio-administrador',titulo:'Cómo cambiar de administrador de condominio',palabras:/cambi(ar|o).*administr|administrador saliente/,porQue:'Ayuda a comités que evalúan contratar una nueva administración.'},
 {id:'honorarios',titulo:'Cuánto cuesta contratar una administración de condominios',palabras:/honorarios|cuanto cuesta|precio.*administr|costo.*administr/,porQue:'Aclara los factores de cotización sin inventar tarifas de mercado.'},
 {id:'rendicion-cuentas',titulo:'Qué debe contener una rendición mensual de cuentas',palabras:/rendicion|rendir cuentas|rendicion mensual/,porQue:'Explica la transparencia financiera y el control del comité.'},
 {id:'presupuesto-anual',titulo:'Cómo preparar el presupuesto anual de un condominio',palabras:/presupuesto anual|presupuesto.*condominio/,porQue:'Ayuda a planificar los gastos comunes y la conservación.'},
 {id:'entrega-documental',titulo:'Documentos que debe entregar un administrador saliente',palabras:/entrega documental|documentos.*administrador|administrador.*documentos/,porQue:'Facilita el traspaso ordenado de administración.'}
];
export function oportunidadesIntegrales({sc,inventario=[],auditorias={},sitemapVerificado=false}={}){
 const lista=[];
 for(const q of sc?.disponible?(sc.consultas||[]):[]){
  const consulta=String(q.clave||'').trim(), normal=norm(consulta);
  const impresiones=Number(q.impresiones),posicion=Number(q.posicion);
  if(!consulta||!relevantes.test(normal)||!Number.isFinite(posicion)||!Number.isFinite(impresiones))continue;
  if(impresiones>=10&&posicion>20&&posicion<=50){
   lista.push({id:'contenido:posicion:'+normal,clase:'contenido',tipo:'Mejorar',titulo:'Revisar cobertura de: '+consulta,consulta,prioridad:impresiones>=100?'Alta':'Media',fuente:'Google Search Console',metricas:{impresiones,clicks:q.clicks??null,ctr:q.ctr??null,posicion},periodo:{desde:sc.desde,hasta:sc.hasta},detalle:'Consulta relevante en posiciones 21 a 50. Revisa las páginas que aparecen y su contenido antes de proponer cambios.',porQue:'La oportunidad es de cobertura y posicionamiento; cambiar solo el título no está justificado.',reglas:'Impresiones ≥ 10 · posición > 20 y ≤ 50 · afinidad con servicios'});
  }
 }
 const titulos=new Map();
 for(const p of inventario){
  const a=auditorias[p.ruta];
  if(a?.status!==200||!a.titulo||!a.canonical)continue;
  const canon='https://www.coproactiva.cl'+p.ruta;
  if(a.canonical!==canon)continue;
  const t=norm(a.titulo);
  if(!titulos.has(t))titulos.set(t,[]);
  titulos.get(t).push(p.ruta);
 }
 for(const [t,rutas] of titulos){
  if(rutas.length<2)continue;
  const ordenadas=[...rutas].sort();
  lista.push({id:'contenido:titulo-duplicado:'+ordenadas.join('|'),clase:'contenido',tipo:'Mejorar',titulo:'Revisar título duplicado en '+rutas.length+' páginas',ruta:ordenadas[0],prioridad:'Alta',fuente:'Auditorías HTML verificadas',detalle:'Dos o más URLs con canonical propio comparten el mismo título SEO. Revisar intención y diferenciación antes de editar.',porQue:'No se presupone canibalización; las páginas pueden tener propósitos distintos.',evidencia:{tituloNormalizado:t,rutas:ordenadas}});
 }
 if(sitemapVerificado&&inventario.some(p=>p.sitemap)){
  const corpus=inventario.map(p=>norm(p.ruta.replace(/[-_/]/g,' ')+' '+(auditorias[p.ruta]?.titulo||'')+' '+(auditorias[p.ruta]?.h1s||[]).join(' '))).join('\n');
  const revisadas=inventario.filter(p=>auditorias[p.ruta]?.status===200).length;
  for(const tema of temaDef){
   if(tema.palabras.test(corpus))continue;
   const consultas=(sc?.disponible?sc.consultas||[]:[]).filter(q=>tema.palabras.test(norm(q.clave))).map(q=>({consulta:q.clave,impresiones:q.impresiones,clicks:q.clicks,posicion:q.posicion}));
   lista.push({id:'contenido:tema:'+tema.id,clase:'contenido',tipo:'Crear',titulo:tema.titulo,prioridad:consultas.length?'Alta':'Media',fuente:consultas.length?'Inventario web + Search Console':'Inventario web + criterio editorial',detalle:'Tema no identificado en las rutas y títulos conocidos. Confirmar cobertura del texto antes de crear otro artículo.',porQue:tema.porQue,periodo:consultas.length?{desde:sc.desde,hasta:sc.hasta}:null,evidencia:{paginasConocidas:inventario.length,htmlRevisados:revisadas,consultas,hipotesisEditorial:!consultas.length}});
  }
 }
 return lista.filter(x=>x.id.length<=600&&x.titulo.length<=500).sort((a,b)=>Number(b.prioridad==='Alta')-Number(a.prioridad==='Alta')||(b.metricas?.impresiones||0)-(a.metricas?.impresiones||0));
}
