// Aviso al equipo cuando una conversación pasa a una persona: campanita de Gestión
// Diaria y correo desde la casilla de Coproactiva. Los destinatarios (ids de perfil)
// se definen en la entrada publicada, no en este repositorio público.
// El aviso al celular ya existe: lo envía whatsapp-push a quien activó las alertas.
import { acuseEspera } from './whatsapp-espera.mjs';
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const MOTIVOS:Record<string,string>={cotizacion:'Cotización',residente:'Residente',proveedor:'Proveedor',postulacion:'Postulación',otro:'Consulta general'};

export function destinatariosAviso():string[]{
  const cfg=(globalThis as any).WHATSAPP_AVISOS??{};
  return Array.isArray(cfg.perfiles)?cfg.perfiles.map(String).filter((x:string)=>/^[0-9a-f-]{36}$/i.test(x)):[];
}

export function armarAviso(p:{nombre?:string|null,telefono?:string|null,motivo?:string|null,datos?:any}){
  const d=p.datos??{};
  const nombre=String(d.nombre||p.nombre||'Contacto sin nombre').slice(0,120);
  const quien=[d.rol,d.empresa,d.comunidad?('Comunidad '+d.comunidad+(d.unidad?' '+d.unidad:'')):null].filter(Boolean).join(' · ');
  const servicio=d.servicio_nombre||({primera_administracion:'Primera administración',administracion:'Administración',auditoria:'Auditoría',asesoria:'Asesoría'} as any)[d.servicio_info||d.servicio]||'';
  const detalle=String(d.descripcion||d.recepcion_contexto||'Sin detalle').slice(0,1200);
  const tema=[MOTIVOS[String(p.motivo??'')]||'',servicio].filter(Boolean).join(' · ');
  const titulo='WhatsApp: '+nombre+' pide hablar con una persona';
  const mensaje=(tema?tema+' · ':'')+detalle.replace(/\s+/g,' ').slice(0,300)+' · Revisar en WhatsApp, Bandeja';
  const html=`<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2933;line-height:1.5">
<p><strong>${esc(nombre)}</strong> pidió hablar con una persona por WhatsApp.</p>
<p>${p.telefono?'Teléfono: +'+esc(String(p.telefono).replace(/\D/g,''))+'<br>':''}${quien?esc(quien)+'<br>':''}${tema?'Tema: '+esc(tema):''}</p>
<p style="white-space:pre-line;border-left:3px solid #c7d2de;padding-left:10px">${esc(detalle)}</p>
<p><a href="https://app.coproactiva.cl/whatsapp">Abrir la conversación en Gestión Diaria</a></p>
</div>`;
  return {titulo,mensaje:mensaje.slice(0,400),asunto:titulo.slice(0,150),html};
}

export async function avisarDerivacion(db:any,p:{nombre?:string|null,telefono?:string|null,motivo?:string|null,datos?:any}){
  const ids=destinatariosAviso();if(!ids.length)return;
  const {data:perfiles,error}=await db.from('perfiles').select('id,email,activo').in('id',ids);
  if(error){console.error('Aviso WhatsApp: no se leyeron destinatarios');return;}
  const activos=(perfiles??[]).filter((x:any)=>x.activo);
  const a=armarAviso(p);
  const ins=await db.from('notificaciones').insert(activos.map((x:any)=>({destinatario_id:x.id,tipo:'whatsapp_atencion',titulo:a.titulo.slice(0,200),mensaje:a.mensaje})));
  console.log('Aviso WhatsApp campanita: '+(ins.error?'error':'ok '+activos.length));
  const para=activos.map((x:any)=>String(x.email??'').trim()).filter((x:string)=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  if(para.length)console.log('Aviso WhatsApp correo: '+await enviarCorreo(para,a.asunto,a.html));
}

// Mismo SMTP que el resto de Gestión Diaria (contacto@coproactiva.cl). Se carga solo al
// avisar, para que un problema del correo no afecte al bot.
async function enviarCorreo(para:string[],asunto:string,html:string){
  const clave=(Deno.env.get('SMTP_CLAVE')??'').replace(/\s+/g,'');
  if(!clave)return 'sin configurar';
  const remitente=Deno.env.get('SMTP_USUARIO')??'contacto@coproactiva.cl';
  const puerto=Number(Deno.env.get('SMTP_PUERTO')??'465');
  try{
    const {SMTPClient}=await import('https://deno.land/x/denomailer@1.6.0/mod.ts');
    const cliente=new SMTPClient({connection:{hostname:Deno.env.get('SMTP_SERVIDOR')??'smtp.gmail.com',port:puerto,tls:puerto===465,auth:{username:remitente,password:clave}}});
    let r='enviado '+para.length;
    try{await cliente.send({from:`CoproActiva <${remitente}>`,to:para,subject:asunto.replace(/[\u2013\u2014]/g,'-'),html});}catch{r='no enviado';}
    try{await cliente.close();}catch{}
    return r;
  }catch{return 'no disponible';}
}

// Conversación que ya esperaba a una persona: tras el "¡Hola nuevamente!", el cliente
// toca "Continuar atención" o "Hablar con admin." o escribe su consulta. Antes no
// recibía respuesta y nadie se enteraba. Ahora se le confirma y se avisa al equipo.
// El mensaje lleva reentrada=true para que salga aunque la conversación esté en atención humana.
export async function acusarEspera(db:any,p:{conversacion:any,entradas:any[],contacto:any}){
  const c=p.conversacion;
  const {data:ult,error}=await db.from('whatsapp_messages').select('respuesta,es_bot,estado').eq('conversation_id',c.id).eq('direccion','saliente').neq('estado','cancelado').order('creado_en',{ascending:false}).limit(1);
  if(error)return;
  const a=acuseEspera({estado:c.estado,entradas:p.entradas,ultimaSaliente:ult?.[0]??null} as any);
  if(!a)return;
  const ins=await db.from('whatsapp_messages').insert({conversation_id:c.id,direccion:'saliente',tipo:'texto',contenido:a.text,respuesta:{text:a.text,reentrada:true,acuse:true},estado:'pendiente',es_bot:true});
  if(ins.error){console.error('Acuse WhatsApp: no guardado');return;}
  console.log('Acuse WhatsApp: '+a.tipo);
  const datos={...(c.datos??{})};if(a.detalle)datos.descripcion=a.detalle;
  await avisarDerivacion(db,{nombre:p.contacto?.nombre_whatsapp,telefono:p.contacto?.wa_id,motivo:c.motivo,datos});
}
