/* Las plantillas son texto plano: no ejecutan HTML ni expresiones.
 * Solo se sustituyen datos que realmente existen en la ficha.
 * Datos ausentes o campos libres conservan {{variable}} para revisión. */
const VARIABLES=['saludo','nombre','nombreCompleto','comunidad','correo','remitente',
  'responsable','direccion','comuna','unidades','empresa','fecha','hora',
  'modalidad','jefe_zonal','honorario','fecha_envio','telefono','cargo','servicio'];
export const VARIABLES_CORREO=VARIABLES.map(x=>'{{'+x+'}}');

export function completarCorreo(texto, prospecto={}, responsable='Equipo Coproactiva', contexto={}){
 const nombreCompleto=String(prospecto.nombre_contacto||'').trim();
 const val=v=>v===null||v===undefined||String(v).trim()===''?null:String(v);
 const horaChile=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Santiago',hour:'2-digit',hour12:false}).format(new Date()));
 const saludo=horaChile>=20?'Buenas noches':horaChile>=12?'Buenas tardes':'Buenos días';
 const mapa={
  saludo,
  nombre:val(nombreCompleto.split(/\s+/)[0]),
  nombreCompleto:val(nombreCompleto),
  comunidad:val(prospecto.nombre_condominio),
  correo:val(prospecto.email),
  remitente:val(responsable),
  responsable:val(responsable),
  direccion:val(prospecto.direccion),
  comuna:val(prospecto.comuna),
  unidades:val(prospecto.unidades),
  telefono:val(prospecto.telefono),
  cargo:val(prospecto.cargo_contacto),
  empresa:val(prospecto.empresa),
  servicio:val(({administracion:'Administración',auditoria:'Auditoría',asesoria:'Asesoría',primera_administracion:'Primera administración'})[prospecto.tipo_servicio]),
  fecha_envio:val(contexto.fecha_envio),
  fecha:val(contexto.fecha),hora:val(contexto.hora),modalidad:val(contexto.modalidad),
  jefe_zonal:val(contexto.jefe_zonal),honorario:val(contexto.honorario)
 };
 return String(texto||'').replace(/{{\s*([a-zA-Z_][\w]*)\s*}}/g,(full,key)=>Object.hasOwn(mapa,key)?mapa[key]??full:full);
}

export function pendientesCorreo(asunto='',mensaje=''){
 const texto=String(asunto)+'\n'+String(mensaje);
 const variables=[...new Set([...texto.matchAll(/{{\s*([\w]+)\s*}}/g)].map(m=>m[1]))];
 const instrucciones=[...new Set([...texto.matchAll(/\[([^\]\n]+)\]/g)].map(m=>m[1]))];
 return {variables,instrucciones};
}

/* El archivo usa [corchetes] como instrucciones para el redactor.
 * No se deben transmitir al destinatario ni inventar campos faltantes. */
export function validarBorradorCorreo(asunto='',mensaje=''){
 const {variables,instrucciones}=pendientesCorreo(asunto,mensaje);
 const errores=[];
 if(!String(asunto).trim()||!String(mensaje).trim())
  errores.push('Completa el asunto y el mensaje.');
 if(variables.length)
  errores.push('Faltan datos por completar: '+variables.map(v=>'{{'+v+'}}').join(', ')+'.');
 if(instrucciones.length)
  errores.push('Elimina o reemplaza las instrucciones entre [corchetes] antes del envío.');
 return errores;
}

/** Solo envíos registrados como exitosos, con fecha real y asunto/adjunto de propuesta.
 * No utiliza la fecha de creación del documento, correos recibidos ni seguimientos. */
export function fechaEnvioPropuesta(historial=[]){
 const normalizar=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const fechas=historial.filter(c=>{
   if(c.estado!=='enviado'||!c.enviado_en||!Number.isFinite(Date.parse(c.enviado_en)))return false;
   const asunto=normalizar(c.asunto);
   if(/seguimiento|recordatorio|consulta|aclaracion|^re:/.test(asunto))return false;
   return /^(envio (de )?(la )?)?(propuesta|cotizacion)\b/.test(asunto)||
     (Array.isArray(c.adjuntos)&&c.adjuntos.some(a=>/\b(propuesta|cotizacion)\b/.test(normalizar(a.nombre))));
 }).map(c=>new Date(c.enviado_en)).sort((a,b)=>b-a);
 return fechas.length?new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',day:'numeric',month:'long',year:'numeric'}).format(fechas[0]):'';
}

export function rellenarVariablesCorreo(texto,valores={}){
 return String(texto||'').replace(/{{\s*([\w]+)\s*}}/g,(full,key)=>{
   const valor=Object.hasOwn(valores,key)?String(valores[key]??'').trim():'';
   return valor||full;
 });
}

export const CATEGORIAS_CORREO=['Captación','Reuniones','Propuesta y dudas comerciales','Cierre y puesta en marcha','Gestión y avances','Proveedores','Personal','Personalizadas'];
export const normalizarBusquedaCorreo=valor=>String(valor||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-CL').trim();
export const categoriaCorreo=p=>p.categoria?.trim()||'Personalizadas';
export function esSeguimientoCorreo(p){
 return /seguimiento|recordatorio|sin respuesta/.test(normalizarBusquedaCorreo(p.nombre+' '+(p.asunto||'')));
}
export function categoriasCorreo(plantillas=[]){
 const disponibles=new Set(plantillas.map(categoriaCorreo));
 return [...CATEGORIAS_CORREO.filter(cat=>disponibles.has(cat)),...[...disponibles].filter(cat=>!CATEGORIAS_CORREO.includes(cat)).sort((a,b)=>a.localeCompare(b,'es'))];
}
export function buscarPlantillasCorreo(plantillas=[],consulta='',categoria='Todas'){
 const palabras=normalizarBusquedaCorreo(consulta).split(/\s+/).filter(Boolean);
 const coincidencias=plantillas.filter(p=>{
  if(categoria==='Seguimiento'){if(!esSeguimientoCorreo(p))return false;}
  else if(categoria!=='Todas'&&categoriaCorreo(p)!==categoria)return false;
  const texto=normalizarBusquedaCorreo([p.codigo,p.nombre,p.asunto,p.uso,p.etapa_crm,categoriaCorreo(p),...(Array.isArray(p.variantes)?p.variantes.map(v=>v.nombre):[])].join(' '));
  return palabras.every(palabra=>texto.includes(palabra));
 });
 return coincidencias.sort((a,b)=>{
  if(palabras.length){
   const puntuacion=p=>palabras.reduce((n,palabra)=>n+(normalizarBusquedaCorreo(p.nombre).includes(palabra)?1:0),0);
   if(puntuacion(a)!==puntuacion(b))return puntuacion(b)-puntuacion(a);
  }
  return String(a.nombre||'').localeCompare(String(b.nombre||''),'es');
 });
}

/** Fecha de calendario local: no desplazar el día al convertir a UTC. */
export function fechaCalendarioCorreo(valor){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(valor||''))return '';
 const d=new Date(valor+'T12:00:00Z');
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==valor)return '';
 return new Intl.DateTimeFormat('es-CL',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).format(d);
}
export function valoresCamposCorreo(valores={}){
 return Object.fromEntries(Object.entries(valores).map(([k,v])=>[
  k, /^fecha(?:_|$)/.test(k)&&/^\d{4}-\d{2}-\d{2}$/.test(v)?fechaCalendarioCorreo(v):v
 ]));
}
