const tipos={imagen:'Imagen',documento:'Documento',audio:'Mensaje de voz',video:'Video',sticker:'Sticker',otro:'Archivo'};
export function nombreChat(c){return c.contacto?.nombre_whatsapp||c.datos?.nombre||c.contacto?.telefono||'Contacto';}
export function inicialesChat(nombre){
 const palabras=String(nombre||'').trim().split(/\s+/).filter(p=>/\p{L}/u.test(p));
 return palabras.slice(0,2).map(p=>Array.from(p)[0].toLocaleUpperCase('es-CL')).join('')||'';
}
export function resumenChat(m){
 if(!m)return 'Sin mensajes registrados';
 const contenido=String(m.contenido||'').replace(/\s+/g,' ').trim();
 return (m.direccion==='saliente'?(m.es_bot?'Bot: ':'Administración: '):'')+
  (tipos[m.tipo]||contenido||(m.tipo==='interaccion'?'Respuesta interactiva':'Mensaje'));
}
export function horaChat(valor,ahora=new Date()){
 if(!valor)return '';
 const d=new Date(valor);if(!Number.isFinite(d.getTime()))return '';
 const dia=v=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit'}).format(v);
 const hoy=dia(ahora),fecha=dia(d);
 if(fecha===hoy)return new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d);
 const ayer=new Date(hoy+'T12:00:00Z');ayer.setUTCDate(ayer.getUTCDate()-1);
 if(fecha===dia(ayer))return 'Ayer';
 return new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',day:'2-digit',month:'2-digit',year:'2-digit'}).format(d);
}
