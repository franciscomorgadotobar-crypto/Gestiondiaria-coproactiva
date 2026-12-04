export function resumenSEO(snapshot){
 if(!snapshot?.datos)return null;
 const d=snapshot.datos,crm=d.crm||{},f=d.formularios||{},o=d.oportunidades||{},c=d.contenidos||{};
 const n=x=>Math.max(0,Number(x)||0);
 return {fecha:snapshot.fecha,capturadoEn:snapshot.capturado_en,total:n(crm.total),web:n(crm.web),ganados:n(crm.ganados_web),propuestas:n(crm.propuestas_web),perdidos:n(crm.perdidos_web),nuevos:n(crm.nuevos_web_28d),etapas:crm.etapas_web||{},formularios:n(f.total),utm:n(f.con_utm),organicoDeclarado:n(f.organico_declarado),cobertura:n(f.total)?n(f.con_utm)/n(f.total):null,pendientes:n(o.pendiente),planificadas:n(o.planificada),borradores:n(c.borrador),revision:n(c.revision),publicados:n(c.publicado),mejoras:n(d.mejoras_publicadas),programados:n(d.editorial_7d),atrasados:n(d.editorial_atrasado)};
}
