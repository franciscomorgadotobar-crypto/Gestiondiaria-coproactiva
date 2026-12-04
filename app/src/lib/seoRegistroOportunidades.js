import { normalizarConsultaSEO } from './seoEstadoOportunidades.js';
export function prepararHallazgosSEO(lista,sc,fecha=new Date().toISOString().slice(0,10)) {
 return (lista||[]).filter(x=>x.id&&x.titulo&&x.fuente&&x.clase&&x.clase!=='conexiones').map(x=>{
  const consulta=x.consulta||null;
  const esConsulta=x.clase==='consulta';
  return {clave:esConsulta?'consulta:'+normalizarConsultaSEO(consulta):x.id,
   clase:x.clase,titulo:x.titulo,ruta:x.ruta||null,consulta,fuente:x.fuente,
   evidencia:{desde:esConsulta?sc?.desde||null:x.periodo?.desde||null,hasta:esConsulta?sc?.hasta||null:x.periodo?.hasta||null,
    fecha:esConsulta?null:fecha,prioridad:x.prioridad||null,metricas:x.metricas||null,
    detalle:x.detalle||null,reglas:x.reglas||null,diagnostico:x.porQue||null,tipo:x.tipo||null,datos:x.evidencia||null}};
 }).filter(x=>x.clave.length<=600&&x.titulo.length<=500&&(!x.clave.startsWith('consulta:')||x.consulta));
}
export async function guardarHallazgosSEO(supabase,hallazgos){
 let nuevos=0;
 for(let i=0;i<hallazgos.length;i+=100){
  const {data,error}=await supabase.rpc('seo_guardar_hallazgos',{p_hallazgos:hallazgos.slice(i,i+100)});
  if(error)throw error;
  nuevos+=Number(data||0);
 }
 return nuevos;
}
