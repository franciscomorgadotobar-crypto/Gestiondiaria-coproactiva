export function slugSEO(texto){
 return String(texto||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100).replace(/-+$/,'');
}
export function esquemaEditorialSEO(titulo){
 return '## Introducción\nExplica qué problema busca resolver el artículo y a quién está dirigido.\n\n## Qué debe revisar la comunidad\nDesarrolla los puntos principales con fuentes oficiales y experiencia verificable.\n\n## Pasos recomendados\n- Incorporar acciones prácticas y verificables.\n- Confirmar requisitos normativos antes de publicarlos.\n\n## Cómo puede ayudar Coproactiva\nExplica el servicio relacionado sin prometer resultados no demostrados.\n\n## Conclusión\nResume el siguiente paso para el comité.';
}
export function bloquesEditoriales(texto){
 const out=[];let para=[];
 const flush=()=>{if(para.length){out.push({tipo:'p',texto:para.join(' ')});para=[]}};
 for(const raw of String(texto||'').split(/\r?\n/)){
  const l=raw.trim();
  if(!l){flush();continue}
  if(/^#{2,3}\s+/.test(l)){flush();out.push({tipo:l.startsWith('### ')?'h3':'h2',texto:l.replace(/^#{2,3}\s+/,'')})}
  else if(/^[-*]\s+/.test(l)){flush();const value=l.replace(/^[-*]\s+/,'');if(out.at(-1)?.tipo==='ul')out.at(-1).items.push(value);else out.push({tipo:'ul',items:[value]})}
  else para.push(l);
 }
 flush();return out;
}
export function validarEditorialSEO(d,estado='borrador'){
 const errores=[];
 if(!d.titulo?.trim()||d.titulo.length>180)errores.push('Título editorial requerido (máximo 180 caracteres).');
 if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.slug||'')||d.slug.length<3||d.slug.length>100)errores.push('URL: utiliza letras minúsculas, números y guiones.');
 if((d.titulo_seo||'').length>80)errores.push('Título SEO: máximo 80 caracteres.');
 if((d.descripcion||'').length>200)errores.push('Descripción: máximo 200 caracteres.');
 if((d.cuerpo||'').length>40000)errores.push('Texto demasiado extenso.');
 const fuentes=Array.isArray(d.fuentes)?d.fuentes:[];
 if(fuentes.length>20||fuentes.some(f=>!/^https:\/\/[^\s]+$/.test(f)||f.length>500))errores.push('Fuentes: hasta 20 enlaces HTTPS.');
 if(d.imagen_url&&!/^\/assets\/[a-zA-Z0-9_.-]+\.(webp|png|jpg|jpeg)$/i.test(d.imagen_url))errores.push('Imagen: utiliza una ruta existente en /assets/ del sitio.');
 if(estado!=='borrador'&&((d.titulo_seo||'').trim().length<5||(d.descripcion||'').trim().length<10||(d.cuerpo||'').trim().length<100||!fuentes.length))errores.push('Completa título SEO, descripción, texto y fuentes para revisión.');
 return errores;
}
export function nuevoEditorialSEO(titulo='',clave=null){
 return {id:null,oportunidad_clave:clave,slug:slugSEO(titulo),titulo,titulo_seo:titulo.slice(0,80),descripcion:'',cuerpo:'',fuentes:[],cta:'Solicitar diagnóstico',imagen_url:'',fecha_programada:'',estado:'borrador',version:null};
}
export function datosEditorialSEO(d,estado){
 return {oportunidad_clave:d.oportunidad_clave||null,slug:d.slug,titulo:d.titulo,titulo_seo:d.titulo_seo||'',descripcion:d.descripcion||'',cuerpo:d.cuerpo||'',fuentes:d.fuentes||[],cta:d.cta||'Solicitar diagnóstico',imagen_url:d.imagen_url||'',fecha_programada:d.fecha_programada||null,estado};
}
