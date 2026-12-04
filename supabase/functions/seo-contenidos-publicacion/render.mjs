// Render de artículos: solo texto escapado, sin HTML de usuario.
export const SITE='https://www.coproactiva.cl';
export const escapar=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export function rutaArticulo(d){
 if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.slug)||d.slug.length<3||d.slug.length>100)throw Error('Slug inválido.');
 return '/blog/'+d.slug+'/';
}
export function validarArticulo(d){
 rutaArticulo(d);
 if(!/^[a-f0-9-]{36}$/i.test(d.id||''))throw Error('ID inválido.');
 for(const [k,min,max] of [['titulo',1,180],['titulo_seo',5,80],['descripcion',10,200],['cuerpo',100,40000],['cta',1,100]]){
  if(typeof d[k]!=='string'||d[k].trim().length<min||d[k].length>max)throw Error('Campo editorial inválido: '+k);
 }
 if(!Array.isArray(d.fuentes)||!d.fuentes.length||d.fuentes.length>20||d.fuentes.some(s=>typeof s!=='string'||!/^https:\/\/[^\s]+$/.test(s)||s.length>500))throw Error('Fuentes HTTPS requeridas.');
 if(d.imagen_url&&!/^\/assets\/[a-zA-Z0-9_.-]+\.(webp|png|jpg|jpeg)$/i.test(d.imagen_url))throw Error('Imagen fuera del catálogo.');
}
export function textoArticulo(texto){
 let html='',p=[],lista=[];
 const flush=()=>{if(p.length){html+='<p>'+escapar(p.join(' '))+'</p>\n';p=[]}if(lista.length){html+='<ul>'+lista.map(t=>'<li>'+escapar(t)+'</li>').join('')+'</ul>\n';lista=[]}};
 for(const raw of texto.split(/\r?\n/)){
  const l=raw.trim();if(!l){flush();continue}
  if(/^#{2,3}\s+/.test(l)){flush();const tag=l.startsWith('### ')?'h3':'h2';html+='<'+tag+'>'+escapar(l.replace(/^#{2,3}\s+/,''))+'</'+tag+'>\n'}
  else if(/^[-*]\s+/.test(l)){if(p.length)flush();lista.push(l.replace(/^[-*]\s+/,''))}
  else {if(lista.length)flush();p.push(l)}
 }flush();return html;
}
const uno=(s,re,repl,msg)=>{if(!re.test(s))throw Error(msg);return s.replace(re,()=>repl)};
const meta=(s,key,valor,attr='name')=>uno(s,new RegExp('<meta\\s+'+attr+'="'+key+'"\\s+content="[^"]*"\\s*/?>','i'),'<meta '+attr+'="'+key+'" content="'+escapar(valor)+'">','Plantilla: falta '+key);
const jsonSeguro=x=>JSON.stringify(x).replace(/</g,'\\u003c');
export function paqueteArticulo(d,blog,sitemap,huella){
 validarArticulo(d);
 if(!/^[a-f0-9]{64}$/.test(huella))throw Error('Huella inválida.');
 const ruta=rutaArticulo(d),url=SITE+ruta;
 if(blog.includes('href="'+ruta+'"')||sitemap.includes('<loc>'+url+'</loc>'))throw Error('La URL ya existe en blog o sitemap.');
 const imagen=d.imagen_url||'/assets/og-coproactiva-20260805.jpg';
 const articulo='<main id="contenido"><article class="page-wrap" style="max-width:850px;padding-top:40px;padding-bottom:48px;line-height:1.75"><p class="eyebrow"><a href="/blog/">Blog Coproactiva</a></p><h1>'+escapar(d.titulo)+'</h1><p class="lead">'+escapar(d.descripcion)+'</p>'+(d.imagen_url?'<img src="'+escapar(imagen)+'" alt="'+escapar(d.titulo)+'" style="width:100%;height:auto;border-radius:12px" loading="eager">':'')+textoArticulo(d.cuerpo)+'<h2>Fuentes</h2><ul>'+d.fuentes.map(s=>'<li><a href="'+escapar(s)+'" rel="noopener noreferrer">'+escapar(s)+'</a></li>').join('')+'</ul><p><a class="button" href="/diagnostico-condominio/" data-cta-location="blog_editorial">'+escapar(d.cta)+'</a></p><p><a href="/blog/">Volver al blog</a></p></article></main>';
 let page=uno(blog,/<main id="contenido">[\s\S]*?<\/main>/i,articulo,'Plantilla: falta contenido principal.');
 page=uno(page,/<title>[\s\S]*?<\/title>/i,'<title>'+escapar(d.titulo_seo)+'</title>','Plantilla: falta título.');
 page=meta(page,'description',d.descripcion);
 page=meta(page,'og:type','article','property');page=meta(page,'og:url',url,'property');page=meta(page,'og:title',d.titulo_seo,'property');page=meta(page,'og:description',d.descripcion,'property');page=meta(page,'og:image',SITE+imagen,'property');
 page=uno(page,/<link rel="canonical" href="[^"]*">/i,'<link rel="canonical" href="'+url+'">','Plantilla: falta canonical.');
 page=uno(page,/<script type="application\/ld\+json">[\s\S]*?<\/script>/i,'<script type="application/ld+json">'+jsonSeguro({'@context':'https://schema.org','@type':'Article',headline:d.titulo,description:d.descripcion,image:SITE+imagen,mainEntityOfPage:url,inLanguage:'es-CL',publisher:{'@type':'Organization',name:'Coproactiva',url:SITE}})+'</script>','Plantilla: falta JSON-LD.');
 page=page.replace(/((?:href|src)=")\.\.\//g,'$1/').replace(/href="index\.html"/g,'href="/blog/"');
 page=uno(page,/<\/head>/i,'<meta name="coproactiva-editorial" content="'+huella+'">\n</head>','Plantilla: falta head.');
 const card='<a class="article-card" href="'+ruta+'"><img src="'+escapar(imagen)+'" width="420" height="280" loading="lazy" alt="'+escapar(d.titulo)+'"><div class="article-card-body"><small>Gestión</small><h2>'+escapar(d.titulo)+'</h2><p>'+escapar(d.descripcion)+'</p></div></a>';
 const listado=uno(blog,/<div class="article-grid">/,'<div class="article-grid">\n'+card,'Plantilla: falta listado.');
 const mapa=uno(sitemap,/<\/urlset>/,'  <url><loc>'+url+'</loc></url>\n</urlset>','Sitemap inválido.');
 return {ruta,archivos:[{path:ruta.slice(1)+'index.html',content:page},{path:'blog/index.html',content:listado},{path:'sitemap.xml',content:mapa}]};
}
export function verificarArticulo(d,huella,html,blog,sitemap){
 const ruta=rutaArticulo(d);
 return html.includes('name="coproactiva-editorial" content="'+huella+'"')&&html.includes('<link rel="canonical" href="'+SITE+ruta+'">')&&blog.includes('href="'+ruta+'"')&&sitemap.includes('<loc>'+SITE+ruta+'</loc>');
}
export function huellaDatos(d){return JSON.stringify([d.id,d.slug,d.titulo,d.titulo_seo,d.descripcion,d.cuerpo,d.fuentes,d.cta,d.imagen_url||''])}
