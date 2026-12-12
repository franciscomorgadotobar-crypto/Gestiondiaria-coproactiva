import {jsPDF} from 'jspdf';
import {LOGO_PNG} from './logoCoproactiva.js';
import {nombreArchivoDePlantilla} from './nombresDocumentales.js';

// Las fuentes estáticas se generan desde los archivos oficiales antes de compilar.
const FUENTES_PDF = [
 ['SourceSansPro-400.ttf','SourceSansPro','normal'],
 ['SourceSansPro-700.ttf','SourceSansPro','bold'],
 ['Montserrat-300.ttf','MontserratLight','normal'],
 ['Montserrat-600.ttf','MontserratSemibold','normal'],
 ['Montserrat-700.ttf','MontserratBold','normal']
];
let fuentesPdf;
async function cargarFuentesPdf(doc){
 if(!fuentesPdf)fuentesPdf=Promise.all(FUENTES_PDF.map(async ([archivo,familia,estilo])=>{
  const respuesta=await fetch(import.meta.env.BASE_URL+'fonts/pdf/'+archivo);
  if(!respuesta.ok)throw new Error('No se pudo cargar la fuente corporativa '+archivo);
  const bytes=new Uint8Array(await respuesta.arrayBuffer());
  if(bytes[0]!==0||bytes[1]!==1||bytes[2]!==0||bytes[3]!==0)throw new Error('Fuente PDF inválida: '+archivo);
  let binario='';
  for(let i=0;i<bytes.length;i+=8192)binario+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {archivo,familia,estilo,base64:btoa(binario)};
 })).catch(error=>{fuentesPdf=null;throw error;});
 for(const f of await fuentesPdf){
  doc.addFileToVFS(f.archivo,f.base64);doc.addFont(f.archivo,f.familia,f.estilo);
  const lista=doc.getFontList();
  if(!lista[f.familia]?.includes(f.estilo)||!doc.getFont(f.familia,f.estilo)?.metadata?.Unicode)
   throw new Error('No se pudo incrustar la fuente corporativa '+f.archivo);
 }
}

// Exporta el mismo contenido interpolado de PropuestaDocumento, sin abrir
// la ventana de impresión. Las tablas y los párrafos se paginan como texto.
export async function generarPdfPropuesta(vista,cliente){
 if(!vista?.querySelector('.propuesta-presentacion'))throw new Error('La vista previa aún no está disponible.');
 const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'letter',compress:true});
 await cargarFuentesPdf(doc);
 const W=doc.internal.pageSize.getWidth(),H=doc.internal.pageSize.getHeight();
 const m=20,max=W-2*m,lim=H-24;
 const tinta=[43,49,56],naranja=[213,134,59],gris=[90,99,108];
 const logo='data:image/png;base64,'+LOGO_PNG;
 const inicio=25;
 let y=inicio;
 const texto=n=>String(n?.textContent||'').replace(/\u00a0/g,' ').trim();
 const tipografia=(size,bold=false,color=tinta,familia='SourceSansPro')=>{doc.setFont(familia,familia==='SourceSansPro'&&bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...color);};
 function pie(){
  doc.setDrawColor(230,226,222);doc.line(m,H-17,W-m,H-17);
  tipografia(8,false,gris);doc.text('Coproactiva Administración SpA',m,H-12);
  const etiqueta=doc.splitTextToSize(cliente||'Propuesta comercial',max*.46)[0];
  doc.text(etiqueta,W-m,H-12,{align:'right'});
 }
 function pagina(){pie();doc.addPage();y=inicio;}
 function regla(color=naranja){doc.setDrawColor(...color);doc.setLineWidth(.5);doc.line(m,y,W-m,y);y+=5;}
 function asegurar(h){if(y+h>lim&&y>inicio)pagina();}
 function escribir(str,{size=11,bold=false,color=tinta,gap=3,indent=0,familia='SourceSansPro',tracking=0}={}){
  if(!str)return;
  tipografia(size,bold,color,familia);const alto=size*.36+1.3;
  // El medidor tipográfico trabaja en puntos, text() en unidades del documento.
  const trackingPt=tracking*size;
  const charSpace=trackingPt*25.4/72;
  doc.setCharSpace(trackingPt);
  const lineas=doc.splitTextToSize(str,max-indent);
  doc.setCharSpace(0);
  // y representa la línea base; reservar la altura ascendente antes de títulos grandes.
  y+=Math.max(0,(size-11)*.27);
  for(const l of lineas){asegurar(alto);tipografia(size,bold,color,familia);doc.text(l,m+indent,y,{charSpace});y+=alto;}
  y+=gap;
 }
 function tabla(el){
  const rows=[...el.querySelectorAll('tr')].filter(r=>r.cells.length);
  if(!rows.length)return;
  const n=rows[0].cells.length;
  const honorarios=!!el.closest('.propuesta-honorarios');
  const portada=!!el.closest('.propuesta-portada');
  const ratios=n===2?(honorarios?[.68,.32]:[.34,.66]):n===4?[.17,.48,.15,.20]:Array(n).fill(1/n);
  const widths=ratios.map(v=>v*max);
  const head=rows[0].querySelector('th')?rows.shift():null;
  function preparar(row,header){
   const total=honorarios&&[...row.cells].every(c=>{const s=c.style.background.replace(/\s/g,'').toLowerCase();return s==='#2b3138'||s==='rgb(43,49,56)';});
   const cells=[...row.cells].map((c,i)=>{
    const size=portada?(i===0?8:11):total?(i===0?11:15):header?9:10;
    const bold=total||header||i===0||Number(c.style.fontWeight)>=600;
    const familia=header||total||portada&&i===0?'MontserratBold':bold&&i===0||portada&&bold?'MontserratSemibold':'SourceSansPro';
    tipografia(size,bold,tinta,familia);
    return {familia,lines:doc.splitTextToSize(portada&&i===0?texto(c).toUpperCase():texto(c),widths[i]-6),size,bold,right:honorarios&&i===1,accent:!!el.closest('.propuesta-atencion')&&i===0,meta:portada&&i===0};
   });
   return {cells,total,lines:Math.max(1,...cells.map(c=>c.lines.length))};
  }
  function segmento(r,offset,count,header,idx){
   const h=count*5+4;let x=m;
   r.cells.forEach((c,i)=>{
    doc.setFillColor(...(r.total?tinta:header?tinta:idx%2?[255,255,255]:[250,246,240]));
    doc.setDrawColor(232,228,224);if(portada){doc.setLineWidth(.18);doc.line(x,y-3+h,x+widths[i],y-3+h);}else doc.rect(x,y-3,widths[i],h,'FD');
    tipografia(c.size,c.bold,header||r.total?[255,255,255]:c.accent?naranja:c.meta?gris:tinta,c.familia);
    c.lines.slice(offset,offset+count).forEach((l,k)=>doc.text(l,c.right?x+widths[i]-3:x+3,y+1.8+k*5,{align:c.right?'right':'left'}));
    x+=widths[i];
   });y+=h;
  }
  const cab=head?preparar(head,true):null;
  function cabecera(){if(cab)segmento(cab,0,cab.lines,true,0);}
  const alturaTabla=(cab?cab.lines*5+4:0)+rows.reduce((sum,row)=>sum+preparar(row,false).lines*5+4,0);
  if(alturaTabla<=lim-inicio)asegurar(alturaTabla);
  if(cab){asegurar(cab.lines*5+4+(rows[0]?preparar(rows[0],false).lines*5+4:0));cabecera();}
  rows.forEach((row,i)=>{
   const r=preparar(row,false);let offset=0;
   const cabH=cab?cab.lines*5+4:0;
   if(y+r.lines*5+4>lim&&r.lines*5+4<=lim-inicio-cabH){pagina();cabecera();}
   while(offset<r.lines){
    let caben=Math.floor((lim-y-4)/5);
    if(caben<1){pagina();cabecera();caben=Math.floor((lim-y-4)/5);}
    const cantidad=Math.min(caben,r.lines-offset);
    segmento(r,offset,cantidad,false,i);offset+=cantidad;
    if(offset<r.lines){pagina();cabecera();}
   }
  });y+=6;
 }
 async function logoDesdeImagen(img){
  if(!img?.src)return null;
  const i=new Image();i.src=img.src;await i.decode();
  const canvas=document.createElement('canvas');
  const escala=Math.min(3,900/Math.max(i.naturalWidth,i.naturalHeight));
  canvas.width=Math.max(1,Math.round(i.naturalWidth*escala));canvas.height=Math.max(1,Math.round(i.naturalHeight*escala));
  canvas.getContext('2d').drawImage(i,0,0,canvas.width,canvas.height);
  return {data:canvas.toDataURL('image/png'),ratio:canvas.width/canvas.height};
 }
 async function recorrer(n){
  const tag=n.tagName;
  if(tag==='TABLE'){tabla(n);return;}
  if(tag==='IMG'){
   const img=await logoDesdeImagen(n);if(!img)throw new Error('No se pudo cargar el logotipo corporativo.');
   const w=38,h=w/img.ratio;asegurar(h+8);doc.addImage(img.data,'PNG',m,y-4,w,h);y+=h+9;regla(tinta);return;
  }
  if(n.classList.contains('propuesta-cierre')){
   const img=await logoDesdeImagen(n.querySelector('img'));
   const w=72,h=img?w/img.ratio:14.4;
   doc.addImage(img?.data||logo,'PNG',(W-w)/2,(H-h)/2,w,h);return;
  }
  if(n.classList.contains('propuesta-firma')){
   const firma=texto(n);
   if(firma){
    await document.fonts?.load?.("400 39px 'Retro Signature'");
    const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=150;
    const ctx=canvas.getContext('2d');ctx.font="78px 'Retro Signature', cursive";ctx.fillStyle='#2b3138';
    const ancho=ctx.measureText(firma).width;ctx.fillText(firma,5,105,980);
    const w=Math.min(max,Math.max(30,ancho*.18));
    // Recorta el margen derecho sin cambiar la proporción de la firma.
    const crop=document.createElement('canvas');crop.width=Math.min(1000,Math.ceil(ancho+20));crop.height=150;
    crop.getContext('2d').drawImage(canvas,0,0);asegurar(w*150/crop.width+5);doc.addImage(crop.toDataURL('image/png'),'PNG',m,y-3,w,w*150/crop.width);y+=w*150/crop.width+4;
   }return;
  }
  if(n.classList.contains('propuesta-etiqueta-portada')){y+=4;escribir(texto(n).toUpperCase(),{size:9,bold:true,color:naranja,gap:6,familia:'MontserratBold',tracking:.36});return;}
  if(tag==='H1'||tag==='H2'||tag==='H3'){
   asegurar(22);escribir(texto(n),{size:tag==='H1'?29:tag==='H2'?17:10,bold:tag!=='H1',familia:tag==='H1'?'MontserratLight':tag==='H2'?'MontserratSemibold':'MontserratBold',color:tag==='H3'?naranja:tinta,tracking:tag==='H1'?-.02:tag==='H3'?.2:-.015,gap:5});return;
  }
  if(tag==='UL'||tag==='OL'){
   for(const li of n.children){
    const str=li.children.length===2?texto(li.children[1]):texto(li).replace(/^[-\u2013•]\s*/, '');
    tipografia(11);const lines=doc.splitTextToSize(str,max-6);asegurar(Math.min(lines.length*5.3+2,lim-inicio));
    tipografia(12,true,naranja);doc.text('•',m,y);escribir(str,{indent:6,gap:3});
   }return;
  }
  if(tag==='P'){escribir(texto(n));if(n.closest('.propuesta-portada'))y+=10;return;}
  // El encabezado de sección incluye el número y el título.
  if(n.querySelector(':scope > h2')){
   asegurar(30);const numero=n.querySelector(':scope > span');
   if(numero){tipografia(13,true,naranja,'MontserratBold');doc.text(texto(numero),m,y+1.6);}
   escribir(texto(n.querySelector(':scope > h2')),{size:17,bold:true,familia:'MontserratSemibold',tracking:-.015,indent:numero?11:0,gap:3});
   regla();return;
  }
  if(!n.children.length){const t=texto(n);if(t==='·')return;escribir(t,{size:10,color:n.style.color.replace(/\s/g,'')==='rgb(213,134,59)'?naranja:gris,gap:4});return;}
  for(const child of n.children)await recorrer(child);
 }
 // El footer está en un slot; se reconstruye como pie repetido.
 const bloques=[...vista.children].filter(n=>n.getAttribute('slot')!=='footer');
 for(const b of bloques){
  if(b.style.breakBefore==='page'||b.style.pageBreakBefore==='always'){if(y>inicio)pagina();}
  // Mantener secciones cortas con su tabla cuando caben en una hoja.
  const tablaPrincipal=b.querySelector('table');
  if(b.classList.contains('propuesta-seccion')&&tablaPrincipal){
   const filas=[...tablaPrincipal.querySelectorAll('tr')];
   const n=filas[0]?.cells.length||2;
   const anchos=n===4?[.17,.48,.15,.20]:[.34,.66];
   const estimado=filas.reduce((sum,row)=>{tipografia(10,true);return sum+Math.max(1,...[...row.cells].map((cell,i)=>doc.splitTextToSize(texto(cell),max*(anchos[i]||1/n)-6).length))*5+4;},0)+30;
   if(estimado<=lim-inicio)asegurar(estimado);
  }
  await recorrer(b);
  if(b.classList.contains('propuesta-cierre'))continue;
  if(b.style.breakAfter==='page'||b.style.pageBreakAfter==='always')pagina();
  else y+=4;
 }
 pie();
 const total=doc.getNumberOfPages();
 for(let p=1;p<=total;p++){doc.setPage(p);tipografia(8,false,gris);doc.text(String(p)+' / '+total,W/2,H-7,{align:'center'});}
 doc.setProperties({title:'Propuesta comercial - '+cliente,author:'Coproactiva Administración SpA'});
 return new File([doc.output('blob')],nombreArchivoDePlantilla('propuesta_comercial',cliente),{type:'application/pdf'});
}
