import { CATEGORIES, validCategory, localCategory, parseIdentity, riskSignal, receptionIntent, websiteIntent, expandirAbreviaciones } from './whatsapp-ai.mjs';
import { preguntaRobot, RESPUESTA_ROBOT } from './whatsapp-comprension.mjs';
import { claveComunidad, comunidadesConocidas, datosComunidad, datosContacto, detectarCorreccion, reclamoRepeticion } from './whatsapp-memoria.mjs';
import { textoTraspaso, textoConsultaEquipo } from './whatsapp-espera.mjs';
// Deterministic, versioned flows. Only text and attachment metadata enter here.
export const FLOW_VERSION = '2.6';
export const FILE_REPLY = 'Por favor, envía los archivos a contacto@coproactiva.cl para que podamos revisarlos.';
export const APPLICANT_REPLY = 'Gracias. Registramos tu postulación. Para completarla, envía tu currículum a contacto@coproactiva.cl.';
export const PROVIDER_REPLY = 'Gracias. Quedaste registrado en nuestra base de proveedores. Para completar tu ficha, envía tu presentación de servicios a contacto@coproactiva.cl.';
export const HANDOFF_REPLY = 'Recibimos tu mensaje. Lo derivaremos a una persona de Coproactiva.';
export const MAX_ATTACH = 3;
// Pasos de una solicitud de residente en los que se aceptan fotos o PDF.
const RES_CASE_STEPS = ['res_menu','res_grupo','res_categoria','res_lugar','res_lugar_texto','res_descripcion','res_desde','res_riesgo','res_confirmar','res_otro','res_libre','res_rapido_confirmar'];
export function phone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length === 9 ? '56' + digits : digits;
}
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const text = body => ({ text: body });
const menu = (body, choices) => ({ text: body, choices: choices.map(([id, title]) => ({ id, title })) });
const INITIAL = menu('Hola 👋 Te damos la bienvenida a Coproactiva.\nSelecciona el motivo de tu contacto:', [['residente','Residente/copropietario'],['cotizacion','Cotizar administración'],['postulacion','Trabajar en Coproactiva'],['proveedor','Proveedor'],['otro','Otro motivo']]);
const WELCOME=text('¡Hola! Te damos la bienvenida a Coproactiva. ¿En qué podemos ayudarte?');
const QUICK_ROOT=menu('¡Hola! 👋 Te damos la bienvenida a Coproactiva. ¿Cómo podemos ayudarte?', [['residente','Soy residente'],['cotizacion','Cotizar admin.'],['mas_consultas','Otras consultas']]);
const QUICK_OTHER=menu('Selecciona una opción:', [['postulacion','Quiero trabajar'],['proveedor','Soy proveedor'],['otro','Hablar con admin.']]);
const TEST_ROOT=menu('MODO PRUEBA · Residente reconocido. Elige una opción o escribe directamente lo que necesitas. No se crearán registros reales.', [['problema','Informar problema'],['gestion','Solicitar gestión'],['prueba_sin_registro','Probar sin registro']]);
const RESIDENT = menu('¿Qué necesitas?', [['problema','Informar un problema'],['gestion','Solicitar una gestión'],['reclamo','Presentar un reclamo'],['humano','Hablar con admin.'],['finalizar','Finalizar']]);
const GROUPS = menu('¿Dónde está el problema?', [['accesos','Accesos y seguridad'],['comunes','Aseo y espacios comunes'],['servicios','Agua y electricidad'],['otro','Otro asunto']]);
const GROUP = {
  accesos: [['acceso_porteria','Portón o acceso'],['seguridad','Seguridad'],['otro','Otro']],
  comunes: [['aseo','Aseo o basura'],['jardines_exterior','Jardines y áreas verdes'],['areas_comunes','Equipamiento común'],['otro','Otro']],
  servicios: [['infraestructura','Fuga o filtración'],['electricidad','Iluminación'],['otro','Otro']]
};
const SERVICES = [['primera_administracion','Primera administración'],['administracion','Cambio de administración'],['auditoria','Auditoría'],['asesoria','Asesoría'],['otro','Otro']];
const SERVICE_PRIMARY=[['administracion','Cambio de admin.'],['primera_administracion','Primera admin.'],['cot_mas','Otros servicios']];
const SERVICE_OTHER=[['auditoria','Auditoría'],['asesoria','Asesoría'],['otro','Otro servicio']];
const serviceIntent=value=>{
 const n=expandirAbreviaciones(norm(value).replace(/[¿?¡!.,;:]+/g,' ').replace(/\s+/g,' '));
 if(/\bno (?:queremos|quiero|vamos a|pensamos|necesitamos)\b/.test(n))return null;
 if(/\b(?:cambi(?:ar|o|amos)|reemplaz(?:ar|o))\s+(?:de\s+|al\s+|a la\s+)?(?:la\s+|el\s+|nuestro\s+|nuestra\s+)?administr(?:ador[a]?|acion)\b/.test(n)||/\b(?:cambiar de admin|cambio de admin)\b/.test(n))return 'administracion';
 if(/\b(?:primera administracion|primer administrador|condominio nuevo|comunidad nueva)\b/.test(n))return 'primera_administracion';
 if(/\bauditoria\b/.test(n))return 'auditoria';
 if(/\basesoria\b/.test(n))return 'asesoria';
 return null;
};
// Solo con las mejoras: quien se presenta como inmobiliaria o constructora busca
// primera administración, aunque no nombre el servicio.
const limpioMejoras=v=>norm(String(v??'')).replace(/[¿?¡!.,;:]+/g,' ').replace(/\s+/g,' ').trim();
const esPerfilPrimeraAdmin=v=>/\b(?:inmobiliaria[s]?|constructora[s]?|desarrollador[a]? inmobiliari[oa]|gestora inmobiliaria|proyecto (?:nuevo|inmobiliario)|edificio nuevo|condominio en construccion|entrega de (?:departamentos|casas|viviendas)|primera entrega)\b/.test(limpioMejoras(v));
// "Tengo una duda" y parecidas, sin decir cuál: se pregunta directo por la duda.
const esDudaSinDetalle=v=>/^(?:(?:hola|buenas|buenos dias|buenas tardes|buenas noches)\s+)?(?:tengo|tenia|quiero hacer|quisiera hacer|necesito hacer|me surgio|una)\s+(?:una\s+)?(?:duda|consulta|pregunta)(?:\s+(?:por favor|porfa))?$/.test(limpioMejoras(v));
// Consultas de gastos comunes, boletas o cobros de un residente: no son reclamos.
// Se piden comunidad y casa o departamento en un mensaje y pasan a una persona.
const esConsultaCobro=v=>{const t=limpioMejoras(v);return /\b(?:gastos? comun(?:es)?|g ?c|boletas?|cobros?|cobraron|cuotas?|deudas?|estado de cuenta|aviso de cobro|pagar (?:el|los|mis|mi) gastos?)\b/.test(t)&&!/\b(?:factura[s]?|soy proveedor|somos proveedores|soy contratista|orden de compra)\b/.test(t);};
// "¿Qué hacen?" y parecidas, sin más contenido: se responde con los servicios.
const esPreguntaServicios=v=>/^(?:hola |buenas |y )?(?:que hacen|que hacen ustedes|a que se dedican|que ofrecen|que servicios (?:tienen|ofrecen|dan|entregan)|quienes son|que es coproactiva|de que se trata|que hace coproactiva|en que me pueden ayudar)$/.test(limpioMejoras(v));
// Extracción local: los datos identificables nunca se envían a Groq.
const RM_COMUNAS='Alhué|Buin|Calera de Tango|Cerrillos|Cerro Navia|Colina|Conchalí|Curacaví|El Bosque|El Monte|Estación Central|Huechuraba|Independencia|Isla de Maipo|La Cisterna|La Florida|La Granja|La Pintana|La Reina|Lampa|Las Condes|Lo Barnechea|Lo Espejo|Lo Prado|Macul|Maipú|María Pinto|Melipilla|Ñuñoa|Padre Hurtado|Paine|Pedro Aguirre Cerda|Peñaflor|Peñalolén|Pirque|Providencia|Pudahuel|Puente Alto|Quilicura|Quinta Normal|Recoleta|Renca|San Bernardo|San Joaquín|San José de Maipo|San Miguel|San Pedro|San Ramón|Santiago|Talagante|Tiltil|Vitacura'.split('|');
export const COMUNAS_RM=Object.freeze([...RM_COMUNAS]);
const COMUNAS_NORM=RM_COMUNAS.map(x=>[x,norm(x)]);
const escapar=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
// Comuna mencionada dentro de una frase ("un cond en san bernardo", "Calle 440 recoleta").
// Solo se acepta si aparece tras "en", "comuna (de)", un número o una coma, y si es única.
export function comunaEnFrase(value){
 const n=norm(value);
 const hits=COMUNAS_NORM.filter(([,c])=>new RegExp('(?:^|\\ben\\b|\\bcomuna(?: de)?\\b|\\d|,)\\s*'+escapar(c)+'(?![a-z])').test(n)).map(([x])=>x);
 return hits.length===1?hits[0]:null;
}
const PARTICULAS=/^(?:de|del|un|una|con|por|para|mas|como|son|unos|unas|y|o|en|que|tiene|tenemos)$/i;
// Dirección dentro de una frase: "edificio Calle Ficticia 440", "ubicado en Los Aromos 245".
export function direccionEnFrase(value){
 const m=String(value??'').match(/\b(?:edificio|condominio|comunidad|calle|avenida|av\.?|pasaje|psje\.?|ubicad[oa] en|direcci[oó]n(?: es)?)\s+([A-Za-zÁÉÍÓÚÑáéíóúñü][A-Za-zÁÉÍÓÚÑáéíóúñü.'\u2019 ]{1,60}?\s+\d{1,5})(?!\d)/i);
 if(!m)return null;
 const cand=m[1].trim();
 if(PARTICULAS.test(cand.split(/\s+/)[0]))return null;
 return addressLike(cand);
}
const ROLES=[['comite','Integrante del comité'],['presidente','Presidente del comité'],['presidenta','Presidenta del comité'],['tesorero','Tesorero del comité'],['tesorera','Tesorera del comité'],['secretario','Secretario del comité'],['secretaria','Secretaria del comité'],['propietario','Propietario'],['propietaria','Propietaria'],['inmobiliaria','Inmobiliaria'],['constructora','Constructora']];
const comunaExact=value=>RM_COMUNAS.find(x=>norm(x)===norm(value).replace(/[.!]$/,'').replace(/^(?:en|comuna de)\s+/,''));
const cleanFact=v=>String(v??'').trim().replace(/^[*]+|[*]+$/g,'').replace(/[.;]+$/,'').trim();
// "Los Aromos 245, Ñuñoa" o "Los Aromos 245 Ñuñoa": la comuna al final no impide
// reconocer la dirección (se guarda completa; la comuna se toma aparte).
const sinComunaFinal=value=>{
 const n=norm(value);
 const c=COMUNAS_NORM.find(([,x])=>new RegExp('(?:,|\\s)\\s*(?:comuna(?: de)?\\s+)?'+escapar(x)+'[.]?$').test(n));
 if(!c)return value;
 const corte=value.length-c[1].length;
 return value.slice(0,Math.max(0,corte)).replace(/(?:,|\s)*(?:comuna(?: de)?)?[\s,]*$/i,'').trim();
};
const addressLike=value=>{
 const s=cleanFact(value);
 if(sinComunaFinal(s)!==s){const base=addressLike(sinComunaFinal(s));return base?s:null;}
 if(s.length<5||s.length>180||/@|https?:|[?!]/i.test(s)||/\b(?:unidades|casas|departamentos|deptos?|torres|pisos|telefono|contacto|rut|correo)\b/i.test(norm(s)))return null;
 if(/^(?:edificio|condominio|comunidad|residencial|torre)\b/i.test(s))return null;
 const m=s.match(/^(?:[a-záéíóúüñ0-9][a-záéíóúüñ0-9 .'\u2019-]*?\s+)(?:(?:n[°ºo.]|#)\s*)?\d{1,6}(?:\s*[-/]\s*\d{1,5}|\s*[a-z])?$/iu);
 if(!m||!/\p{L}/u.test(s)||/^(?:son|tiene|tenemos|somos|aproximadamente|unas?|unos?|hay|cerca de)\b/i.test(s))return null;
 return s;
};
export function direccionValida(value){return addressLike(value);}
const AREAS = ['Administración','Conserjería','Aseo','Mantención','Contabilidad','Operaciones','Otra'].map((v,i)=>['area_'+i,v]);
const areaIntent=value=>{
 const n=norm(value);
 const rules=[['Conserjería',/\b(?:conserje|conserjeria|portero)\b/],['Aseo',/\b(?:aseo|limpieza)\b/],['Mantención',/\b(?:mantencion|mantenimiento)\b/],['Contabilidad',/\b(?:contador|contadora|contabilidad|contable)\b/],['Operaciones',/\boperaciones\b/],['Administración',/\b(?:administracion|administrador|administrativa|administrativo)\b/]];
 const hits=rules.filter(x=>x[1].test(n));return hits.length===1?hits[0][0]:null;
};
const PHOTO_HINT = ' Si quieres, también puedes enviar hasta 3 fotos.';
const choice = (value, choices) => {
  const n = norm(value);
  const hit = choices.find((c,i) => n === norm(c[0]) || n === norm(c[1]) || n === String(i+1));
  return hit?.[0] ?? null;
};
function contextMenu(data) {
  const offset = data.offset ?? 0, contexts = data.contexts ?? [];
  const choices = contexts.slice(offset,offset+8).map((c,i)=>['context_'+(offset+i), ('Casa '+c.numero).slice(0,24)]);
  if (contexts.length > offset+8) choices.push(['mas','Ver más']);
  if (offset > 0) choices.push(['inicio','Primeras opciones']);
  return { text:'Selecciona tu comunidad y casa:', choices:choices.map(([id,title])=>({id,title,description:id.startsWith('context_') ? contexts[Number(id.split('_')[1])].comunidad_nombre.slice(0,72) : ''})) };
}
function summary(d, motive) {
  if (motive === 'cotizacion') return `Revisa tu solicitud comercial:\nComunidad: ${d.comunidad}\nDirección: ${d.direccion || 'Por confirmar'}\nComuna: ${d.comuna}\nContacto: ${d.nombre}\nTeléfono: ${d.telefono || 'Número de este WhatsApp'}\nCorreo: ${d.email || 'Por confirmar'}\nUnidades: ${d.unidades ?? 'Por confirmar'}\nServicio: ${d.servicio_nombre}`;
  const where = d.context ? `${d.context.comunidad_nombre} · Casa ${d.context.numero}` : `${d.comunidad} · Casa ${d.unidad}`;
  const files = Array.isArray(d.adjuntos) && d.adjuntos.length ? `\nArchivos adjuntos: ${d.adjuntos.length}` : '';
  return `Revisa tu solicitud:\n${where}\n${d.categoria_nombre || d.tipo}\nLugar: ${d.lugar}\n${d.descripcion}\nDesde: ${d.desde || 'Por confirmar'}\nRiesgo: ${d.riesgo || 'No indicado'}${files}`;
}
const confirmation = (d,m) => menu(summary(d,m), [['confirmar','Confirmar'],['corregir','Corregir'],['cancelar','Cancelar']]);
export const TEXTO_RESIDENTE_SIN_REGISTRO='Estimado(a), no logramos validar su teléfono para entregarle la información solicitada. Una persona de nuestro equipo se contactará a la brevedad.';

export function flow(conversation, incoming, contexts = [], options = {}) {
  let d = structuredClone(conversation.datos ?? {}), step = conversation.paso_actual ?? 'inicio', motive = conversation.motivo ?? null;
  const result = { step, data:d, motive, state:'esperando_usuario', replies:[], action:null };
  const reply = r => { result.replies.push(r); return result; };
  const go = (next,r) => { result.step=next;d.last_prompt=r; return reply(r); };
  const handoff = () => { result.state='derivada'; result.step='humano'; return reply(text(options.mejoras===true&&options.natural?textoTraspaso(options.ahora??new Date()):HANDOFF_REPLY)); };
  const fast=options.fast===true;
  const natural=fast&&options.natural===true;
  // Mejoras 2.6 (reglas de validación y capa de comprensión): solo para quien las tenga activas.
  const mejoras=natural&&options.mejoras===true;
  // Antes de pasar a una persona se pide una vez un poco de contexto, salvo que ya lo haya dado.
  const pedirContexto=()=>{
    const previo=[d.descripcion,d.recepcion_contexto].filter(Boolean).join('\n').trim();
    if(!d.descripcion&&previo)d.descripcion=previo.slice(0,1500);
    if(d.contexto_pedido||previo.split(/\s+/).filter(Boolean).length>=12)return handoff();
    d.contexto_pedido=true;
    const inmo=d.servicio_info==='primera_administracion'||esPerfilPrimeraAdmin(previo);
    return go('humano_motivo',text(inmo
      ?'Claro, le paso tu consulta a una persona del equipo. Para que te contacte con todo claro, ¿me cuentas tu nombre, el de la inmobiliaria y el proyecto?'
      :'Claro, le paso tu consulta a una persona del equipo. Para que te contacte con todo claro, ¿me cuentas tu nombre y en qué te podemos ayudar?'));
  };
  const primeraAdminNatural=()=>{
    d.servicio_info='primera_administracion';d.aclaraciones=0;result.motive=null;
    return go('info_cotizar',menu('Para inmobiliarias tenemos la primera administración: acompañamos a la comunidad nueva desde su inicio para que parta bien organizada. ¿Quieres que te preparemos una propuesta?',[['info_si','Solicitar propuesta'],['info_volver','Otros servicios'],['humano','Hablar con alguien']]));
  };
  const comp=mejoras&&options.comprension&&typeof options.comprension==='object'?options.comprension:null;
  const test=options.testProfile?.activo===true?options.testProfile:null;
  const profileName=String(options.profileName??'').trim().slice(0,100);
  // Memoria del contacto (solo con memoria_modo='activa'). Sin ella, el motor se comporta como 2.3.
  const memoria=options.memoria&&typeof options.memoria==='object'?options.memoria:null;
  const textosPrevios=Array.isArray(options.textosPrevios)?options.textosPrevios.map(x=>String(x??'')).filter(Boolean).slice(-15):[];
  // Primer contacto de la conversación: solo entonces corresponde saludar.
  const primerContacto=step==='inicio';
  // El nombre de perfil de WhatsApp solo se usa si parece un nombre de pila.
  const nombrePila=(()=>{const w=profileName.split(/\s+/)[0]||'';return /^[A-Za-zÁÉÍÓÚÑáéíóúñü]{2,20}$/.test(w)?w.charAt(0).toUpperCase()+w.slice(1).toLowerCase():'';})();
  const currentRoot=fast?(test?{...QUICK_ROOT,text:'MODO PRUEBA · Sin registro. '+QUICK_ROOT.text}:QUICK_ROOT):INITIAL;
  const freePrompt=natural?text('Cuéntanos qué necesitas. Puedes escribirlo con tus propias palabras o adjuntar fotografías.'):menu('Cuéntanos en un mensaje qué necesitas, dónde ocurre y desde cuándo si lo sabes. Puedes adjuntar hasta 3 fotos o PDF.',[['humano','Hablar con admin.'],['finalizar','Finalizar']]);
  const identityPrompt=text('En un solo mensaje indica tu nombre, comunidad y número de casa o departamento, separados por comas. Ejemplo: Ana Pérez, Los Aromos, casa 405.');
  const fastConfirm=()=>menu((test?'MODO PRUEBA · ':'')+'Revisa tu solicitud:\n'+(d.context?d.context.comunidad_nombre+' · '+d.context.numero:d.comunidad+' · '+d.unidad).slice(0,130)+'\n'+String(d.categoria_nombre||'Solicitud')+'\n'+String(d.descripcion||'').slice(0,620)+(String(d.descripcion||'').length>620?'… (se conservará el texto completo)':'')+(Array.isArray(d.adjuntos)&&d.adjuntos.length?'\nAdjuntos: '+d.adjuntos.length:'')+'\nConfirma solo si NO hay peligro inmediato para personas.',[['confirmar_sin_riesgo','Confirmar sin riesgo'],['hay_riesgo','Hay riesgo / no sé'],['corregir','Corregir']]);
  const unitPrompt=()=>text('¿Cuál es tu casa o departamento? '+(d.nombre?'Escribe solo el número (por ejemplo, 405). Si tu nombre no es '+d.nombre+', escribe nombre y número separados por coma.':'Escribe tu nombre y número separados por coma. Ejemplo: Ana Pérez, 405.'));
  const communityChoices=()=>{
    const names=Array.isArray(d.comunidades_opciones)?d.comunidades_opciones:[];
    const labels=names.map(n=>n.replace(/^Condominio\s+/i,'').replace(/\s*\([^)]*\)\s*$/,'').trim().slice(0,20));
    return [...names.map((n,i)=>['comunidad_'+i,labels[i]||('Comunidad '+(i+1))]),['otra_comunidad','Otra comunidad']];
  };
  const selectCommunity=()=>menu(natural&&d.pendiente_descripcion?'Gracias por avisarnos. ¿En qué comunidad ocurre?':'¿En qué comunidad vives?',communityChoices());
  const roleChoices=[['rel_residente','Residente'],['rel_proveedor','Proveedor'],['rel_visitante','Visitante u otro']];
  const rolePrompt=()=>menu('¿Nos contactas como residente, proveedor o visitante?',roleChoices);
  const providerChoices=[['prov_oferta','Ofrecer servicios'],['prov_aviso','Informar problema'],['prov_consulta','Otra consulta']];
  const providerPrompt=()=>menu('¿Qué necesitas gestionar con nosotros?',providerChoices);
  const startTest=()=>{
    d={modo_prueba:true,prueba_modo:'reconocido',nombre:test.nombre,comunidad:test.comunidad,unidad:test.unidad,validacion:'pendiente'};result.data=d;result.motive='residente';
    return go('prueba_inicio',TEST_ROOT);
  };
  const startRecognized=()=>{
    d={contexts,offset:0};result.data=d;result.motive='residente';
    if(contexts.length>1){if(natural){result.motive=null;return go('motivo',WELCOME);}return go('res_contexto',contextMenu(d));}
    d.context=contexts[0];
    const name=profileName.split(/\s+/)[0].slice(0,40);
    const who=name?', '+name:'';
    const community=String(d.context.comunidad_nombre??'tu comunidad').slice(0,100);
    if(natural)return go('res_libre',WELCOME);
    return go('res_libre',menu('¡Hola'+who+'! 👋 Te reconocimos como residente de '+community+'.\nCuéntanos directamente qué necesitas. Puedes escribir tu solicitud o adjuntar fotos.',[['humano','Hablar con admin.'],['menu_general','Menú general'],['finalizar','Finalizar']]));
  };
  const generalRoot=()=>{d={};result.data=d;result.motive=null;return go('motivo',currentRoot);};
  const resetRoot=()=>{
    if(test)return startTest();
    if(fast&&contexts.length>0)return startRecognized();
    if(natural){d={};result.data=d;result.motive=null;return go('motivo',WELCOME);}
    return generalRoot();
  };
  const fastUrgent=()=>{d.riesgo='duda';d.urgente=true;result.replies.push(text('Si hay peligro inmediato para personas, contacta a los servicios de emergencia. Este WhatsApp no es un canal de emergencias.'));return handoff();};
  const freeDescription=v=>{
    d.descripcion=v;d.tipo=d.tipo||'problema';
    d.categoria=d.tipo==='gestion'?'administracion':validCategory(options.category)?options.category:localCategory(v);
    d.categoria_nombre=CATEGORIES[d.categoria];
    d.lugar=/\b(mi casa|mi departamento|mi depto)\b/i.test(v)?'Mi unidad (ver descripción)':'Por precisar (ver descripción)';
    d.desde='Ver descripción';d.riesgo=null;d.urgente=false;
    if(riskSignal(v))return fastUrgent();
    return go('res_rapido_confirmar',fastConfirm());
  };
  const finish=()=>{result.state='cerrada';return go('fin',text('Gracias por contactar a Coproactiva. Que tengas un buen día.'));};
  // Residente cuyo teléfono no figura en el registro: no se piden más datos, pasa a una persona.
  const residenteSinRegistro=()=>{
    d.relacion='residente';d.validacion='pendiente';
    d.descripcion=d.descripcion||'Se identificó como residente, pero su teléfono no figura en el registro de residentes.';
    result.motive='otro';result.state='derivada';result.step='humano';
    return reply(text(TEXTO_RESIDENTE_SIN_REGISTRO));
  };
  const askIdentity=()=>{
    result.motive='residente';d.validacion='pendiente';d.nombre=profileName||undefined;
    if(natural&&d.pendiente_descripcion&&Array.isArray(options.communities)){
      const n=norm(d.pendiente_descripcion).replace(/[.,;:¿?¡!()]/g,' ').replace(/\s+/g,' ');
      const matches=options.communities.filter(name=>{
        const label=norm(name).replace(/^condominio\s+/,'').replace(/\s*\([^)]*\)\s*$/,'').trim();
        return label.length>=4&&(' '+n+' ').includes(' '+label+' ');
      });
      if(matches.length===1){d.comunidad=String(matches[0]).slice(0,120);return afterCommunity();}
    }
    if(Array.isArray(options.communities)&&options.communities.length>0&&options.communities.length<=9){d.comunidades_opciones=options.communities.map(n=>String(n).slice(0,120));return go('res_comunidad_rapida',selectCommunity());}
    if(natural&&d.pendiente_descripcion)return go('aviso_comunidad_texto',text('¿En qué comunidad ocurre? Escribe su nombre.'));
    return go('res_identificacion',identityPrompt);
  };
  const afterIdentity=()=>{const pending=d.pendiente_descripcion;delete d.pendiente_descripcion;return pending?freeDescription(pending):go('res_libre',freePrompt);};
  const externalReport=()=>{
    const pending=d.pendiente_descripcion;
    delete d.pendiente_descripcion;
    delete d.context;delete d.contexts;delete d.unidad;
    d.validacion='pendiente';d.tipo='problema';
    result.motive='otro';
    if(!pending)return go('aviso_externo_detalle',text('Cuéntanos qué sucede. Puedes adjuntar fotografías.'));
    d.descripcion=pending;d.categoria=localCategory(pending);d.categoria_nombre=CATEGORIES[d.categoria];
    if(riskSignal(pending))return fastUrgent();
    result.state='derivada';result.step='humano';
    return reply(text('Gracias por avisarnos. Enviaremos tu reporte a administración para que lo revise.'));
  };
  const afterCommunity=()=>{
    if(natural&&d.pendiente_descripcion&&d.relacion==='residente'&&d.nombre){
      const unit=d.pendiente_descripcion.match(/\b(?:casa|departamento|depto\.?|unidad)\s*#?\s*(\d+[a-zA-Z0-9-]{0,12})\b/i);
      if(unit){d.unidad=unit[1];return afterIdentity();}
    }
    if(!natural||!d.pendiente_descripcion||d.relacion==='residente')return go('res_unidad_rapida',unitPrompt());
    if(['proveedor','visitante'].includes(d.relacion))return externalReport();
    return go('aviso_relacion',rolePrompt());
  };
  const saludoInicio=()=>{
    // Al retomar no se saluda de nuevo: se continúa lo conversado.
    if(mejoras&&d?.retomado){const sv=d.servicio_nombre&&d.servicio_nombre!=='Otro'?' de '+String(d.servicio_nombre).toLowerCase():'';return 'Perfecto, sigamos con la cotización'+sv+'. ';}
    return primerContacto?(nombrePila?'Hola, '+nombrePila+'. ':'¡Hola! '):'';
  };
  const quoteServicePrompt=()=>menu(saludoInicio()+'Con gusto. ¿Qué servicio necesitas?',SERVICE_PRIMARY);
  const setService=pick=>{d.servicio=pick;d.servicio_nombre=SERVICES.find(x=>x[0]===pick)?.[1]||'Otro';};
  const setQuoteAddress=value=>{d.direccion=cleanFact(value).slice(0,250);d.direccion_preguntada=true;};
  const setQuoteCommunity=value=>{d.comunidad=cleanFact(value).slice(0,160);d.comunidad_confirmada=true;delete d.comunidad_por_confirmar;recordarComunidad(claveComunidad(d.comunidad));};
  // Si la persona nombra una comunidad que ya conocemos, se completan solo los
  // datos vigentes de ESA comunidad; nunca se copian datos de otra.
  const recordarComunidad=clave=>{
    if(!memoria||!clave)return false;
    const c=datosComunidad(memoria,clave);if(!c)return false;
    const usados=[];
    if(!d.direccion&&c.direccion){d.direccion=c.direccion;d.direccion_preguntada=true;usados.push('direccion');}
    if(!d.comuna&&c.comuna){d.comuna=c.comuna;usados.push('comuna');}
    if(!Object.hasOwn(d,'unidades')&&Number.isInteger(c.unidades)){d.unidades=c.unidades;usados.push('unidades');}
    if(usados.length)d.memoria_usada=[...new Set([...(d.memoria_usada||[]),...usados])];
    return true;
  };
  const recoverQuoteAddress=()=>{
    if(d.comunidad&&!d.comunidad_confirmada&&!d.direccion&&addressLike(d.comunidad)){
      setQuoteAddress(d.comunidad);delete d.comunidad;d.comunidad_por_confirmar=true;return true;
    }
    return false;
  };
  const quoteFacts=(value,expected='')=>{
    const s=String(value??'').trim(),parts=s.split(/[,;\n]+/).map(cleanFact).filter(Boolean),remaining=[];
    const sx=expandirAbreviaciones(norm(s));
    // "3 torres de 40 deptos": se infiere el total y queda marcado como aproximado.
    const torres=sx.match(/\b(\d{1,3})\s*torres?\s*de\s*(\d{1,4})\s*(?:unidades|casas|departamentos)\b/);
    const u=torres?null:sx.match(/\b(\d{1,5})\s*(?:unidades|casas|departamentos)\b/);
    const email=s.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
    if(torres&&!Object.hasOwn(d,'unidades')){d.unidades=Number(torres[1])*Number(torres[2]);d.unidades_inferidas=true;}
    if(u&&Number(u[1])>0&&!Object.hasOwn(d,'unidades')){
      d.unidades=Number(u[1]);
      // "como 80", "unos 80", "aprox. 80": se usa, pero queda como dato aproximado.
      if(new RegExp('\\b(?:como|unos|unas|aprox\\w*\\.?|alrededor de|cerca de|mas o menos)\\s+'+u[1]+'\\b').test(sx))d.unidades_aproximadas=true;
    }
    // Datos en frase libre, en cualquier mensaje: se registran sin volver a recitarlos.
    if(!d.comuna){const c=comunaEnFrase(s);if(c)d.comuna=c;}
    if(!expected&&!d.direccion){const dir=direccionEnFrase(s);if(dir)setQuoteAddress(dir);}
    if(!d.rol){const r=ROLES.find(([k])=>new RegExp('\\b'+k+'\\b').test(sx));if(r)d.rol=r[1];}
    if(email&&!d.email){d.email=email[0].slice(0,254);d.email_preguntado=true;}
    for(const part of parts){
      const label=part.match(/^(?:el\s+)?(comunidad|condominio|edificio|comuna|direcci[oó]n|nombre|contacto|correo|email|unidades)\s*[:=]\s*(.+)$/i);
      if(label){
        const k=norm(label[1]),val=cleanFact(label[2]);
        if(['comunidad','condominio','edificio'].includes(k)&&!d.comunidad)setQuoteCommunity(val);
        else if(k==='comuna'&&!d.comuna)d.comuna=comunaExact(val)||val.slice(0,100);
        else if(k==='direccion'&&!d.direccion&&val.length>=4)setQuoteAddress(val);
        else if(['nombre','contacto'].includes(k)&&val.length>=2&&!/\d|@/.test(val)&&!d.nombre_confirmado){d.nombre=val.slice(0,160);d.nombre_confirmado=true;}
        else if(k==='unidades'&&!Object.hasOwn(d,'unidades')&&/^\d{1,5}$/.test(val)&&Number(val)>0)d.unidades=Number(val);
        continue;
      }
      const addr=addressLike(part);
      if(addr&&(!d.direccion||norm(d.direccion)===norm(addr))){if(!d.direccion)setQuoteAddress(addr);continue;}
      const comuna=comunaExact(part);
      if(comuna&&(!d.comuna||norm(d.comuna)===norm(comuna))&&(expected!=='cot_comunidad'||d.direccion||parts.length>1)){
        if(!d.comuna)d.comuna=comuna;continue;
      }
      if(/^(?:el\s+)?(?:edificio|condominio|comunidad)\s+[\p{L}\p{N}]/iu.test(part)&&!d.comunidad&&!serviceIntent(part)){
        setQuoteCommunity(part);continue;
      }
      if((u&&expandirAbreviaciones(norm(part)).includes(u[0]))||(torres&&expandirAbreviaciones(norm(part)).includes(torres[0]))||(email&&part.includes(email[0])))continue;
      remaining.push(part);
    }
    return remaining;
  };
  const quoteNext=()=>{
    d.telefono=options.contactPhone?'+'+phone(options.contactPhone):d.telefono;
    if(!d.servicio)return go('cot_servicio',quoteServicePrompt());
    recoverQuoteAddress();
    if(memoria&&!d.comunidad&&!d.direccion&&!d.memoria_comunidad_preguntada){
      const conocidas=comunidadesConocidas(memoria);
      if(conocidas.length===1){d.memoria_comunidad_preguntada=true;d.memoria_comunidad=conocidas[0].clave;return go('cot_comunidad_memoria',menu(saludoInicio()+'¿La cotización es para '+conocidas[0].nombre.slice(0,80)+'?',[['mem_si','Sí, esa misma'],['mem_otra','Otra comunidad']]));}
    }
    if(!d.comunidad&&d.direccion)return go('cot_comunidad',menu('Ya tengo la dirección: '+d.direccion+(d.comuna?', '+d.comuna:'')+'. ¿Cómo se llama el edificio o lo identificamos por su dirección?',[['usar_direccion','Usar dirección']]));
    if(!d.comunidad){
      // Nombre y dirección se piden juntos: son datos relacionados y de baja fricción.
      const pregunta=d.direccion_preguntada?'¿Cómo se llama tu comunidad o condominio?':'¿Cuál es el nombre y la dirección de la comunidad?';
      return go('cot_comunidad',text(saludoInicio()+(d.servicio==='administracion'?'Claro. ':'')+pregunta));
    }
    // La comuna va dentro de la dirección: se pide una sola vez y solo se
    // pregunta aparte si la dirección no la trae.
    if(!d.direccion_preguntada&&!d.direccion)return go('cot_direccion',menu('¿Cuál es la dirección de la comunidad? Indica calle, número y comuna.',[['direccion_no_se','No la sé']]));
    if(!d.comuna)return go('cot_comuna',text(d.direccion?'¿En qué comuna está '+String(d.direccion).slice(0,120)+'?':'¿En qué comuna está la comunidad?'));
    if(!Object.hasOwn(d,'unidades'))return go('cot_unidades',menu('¿Cuántas casas o departamentos tiene aproximadamente? Puedes escribir la cantidad.',[['no_se','No sé']]));
    if(!d.nombre_confirmado){
      if(d.nombre)return go('cot_nombre_confirmar',menu('¿La solicitud quedará a nombre de '+String(d.nombre).slice(0,100)+'?',[['nombre_si','Sí, es mi nombre'],['nombre_otro','Otro nombre']]));
      return go('cot_nombre',text('¿Cuál es tu nombre y apellido?'));
    }
    if(!d.email_preguntado)return go('cot_email',menu('¿A qué correo podemos enviarte la información y la propuesta?',[['email_no_tengo','No tengo correo']]));
    return go('cot_confirmar',confirmation(d,'cotizacion'));
  };
  // Mejoras 2.6 en la cotización: no guardar frases o preguntas como datos, responder
  // preguntas antes de seguir y no repetir la misma pregunta sin explicar qué falta.
  const CAMPO_PASO={cot_comunidad:'comunidad',cot_comuna:'comuna',cot_direccion:'direccion',cot_unidades:'unidades',cot_nombre:'nombre'};
  const PISTA_PASO={
    cot_comunidad:'No alcancé a entender el nombre de la comunidad. Escríbelo tal como la conocen, por ejemplo: Condominio Los Aromos.',
    cot_comuna:'Escribe solo la comuna, por ejemplo: Ñuñoa.',
    cot_direccion:'Necesito calle, número y comuna, por ejemplo: Los Aromos 245, Ñuñoa. Si no la tienes, escribe “No la sé”.',
    cot_unidades:'Escribe solo el número aproximado, por ejemplo: 40. Si no lo sabes, escribe “No sé”.',
    cot_nombre:'Escribe tu nombre y apellido, por ejemplo: Ana Pérez.'
  };
  const pareceFrase=val=>{
    const n=norm(val).replace(/[¡!.,;:]+/g,' ').replace(/\s+/g,' ').trim();
    return /[?¿]/.test(val)||n.split(' ').length>8||/^(?:somos|soy|dije|te dije|ya te|ya les|eres|tu eres|usted es|es que|no|si|ok|tengo|tenemos|quiero|queremos|necesito|necesitamos|cotizar|como|que|cual|por que|para que|gracias|hola)\b/.test(n);
  };
  const preguntaDe=v=>/[?¿]/.test(v)||/^(?:como|cual|cuales|cuanto|cuanta|cuantos|cuando|donde|quien|quienes|que|por que|eres|tienen|hacen|pueden|puedo|podrian|me pueden|se puede)\b/.test(norm(v));
  const conPrefijo=(prefijo,r)=>{
    const i=r.replies.length-1;
    if(prefijo&&i>=0)r.replies[i]={...r.replies[i],text:prefijo+'\n\n'+r.replies[i].text};
    return r;
  };
  const datoValido=(campo,val)=>{
    const s=cleanFact(val);
    if(!s||pareceFrase(s))return false;
    if(campo==='comuna')return Boolean(comunaExact(s))||(/^[\p{L} .'-]{3,40}$/u.test(s)&&s.split(/\s+/).length<=4);
    if(campo==='direccion')return Boolean(addressLike(s));
    if(campo==='comunidad')return s.length>=2&&s.length<=160&&!addressLike(s)&&!/@|\b\d{5,}\b/.test(s);
    if(campo==='nombre')return /^[\p{L}][\p{L}' .-]{1,159}$/u.test(s)&&s.split(/\s+/).length<=6;
    return true;
  };
  const reintento=(prefijo)=>{
    const r=d.reintentos&&typeof d.reintentos==='object'?d.reintentos:{};
    const n=Number(r[step]||0)+1;d.reintentos={...r,[step]:n};
    if(n>=3){
      d.descripcion=[d.descripcion,'Cotización detenida en el paso '+step+'. Último mensaje: '+v].filter(Boolean).join('\n').slice(0,1500);
      result.state='derivada';result.step='humano';
      return reply(text('No logré tomar ese dato y no quiero hacerte repetirlo. Le paso tu cotización a una persona de Coproactiva para que siga contigo por aquí.'));
    }
    if(n===2)return conPrefijo((prefijo?prefijo+' ':'')+(PISTA_PASO[step]||'')+' Si prefieres, escribe “hablar con una persona”.',quoteNext());
    return conPrefijo(prefijo||'Perdona, no logré tomar ese dato.',quoteNext());
  };
  const aplicarComprension=()=>{
    const antes=JSON.stringify([d.servicio,d.comunidad,d.comuna,d.direccion,d.unidades,d.nombre_confirmado&&d.nombre]);
    const x=comp?.datos||{},campoPaso=CAMPO_PASO[step];
    const puede=c=>c===campoPaso||(c==='unidades'?!Object.hasOwn(d,'unidades'):!d[c]);
    if(x.servicio&&!d.servicio)setService(x.servicio);
    if(x.comunidad&&puede('comunidad')&&datoValido('comunidad',x.comunidad))setQuoteCommunity(x.comunidad);
    if(x.direccion&&puede('direccion')&&datoValido('direccion',x.direccion))setQuoteAddress(x.direccion);
    if(x.comuna&&puede('comuna')&&datoValido('comuna',x.comuna))d.comuna=x.comuna;
    if(Number.isInteger(x.unidades)&&puede('unidades'))d.unidades=x.unidades;
    if(x.nombre&&(campoPaso==='nombre'||!d.nombre_confirmado)&&datoValido('nombre',x.nombre)&&(step==='cot_nombre'||step==='cot_nombre_confirmar'||!d.nombre)){d.nombre=x.nombre.slice(0,160);d.nombre_confirmado=true;}
    if(x.rol&&!d.rol)d.rol=x.rol.slice(0,60);
    return antes!==JSON.stringify([d.servicio,d.comunidad,d.comuna,d.direccion,d.unidades,d.nombre_confirmado&&d.nombre]);
  };
  const mejorarCotizacion=v=>{
    // Botones y respuestas directas siguen por el camino de siempre.
    const botones=(d.last_prompt?.choices||[]).map(c=>[c.id,c.title]);
    if(botones.length&&choice(v,botones))return null;
    if(['no se','no la se','omitir','no tengo correo'].includes(norm(v)))return null;
    if(step==='cot_unidades'&&/^\d{1,6}$/.test(v.trim()))return null;
    if(step==='cot_email'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()))return null;
    if(receptionIntent(v)==='saludo'||comp?.tipo==='saludo')return null;
    if(comp?.tipo==='humano'){d.descripcion=[d.descripcion,v].filter(Boolean).join('\n').slice(0,1500);return handoff();}
    const rolAntes=d.rol;
    quoteFacts(v,step);
    const avanzo=comp?aplicarComprension():false;
    if(comp?.respuesta)return conPrefijo(comp.respuesta,quoteNext());
    if(avanzo)return quoteNext();
    if(preguntaRobot(v))return conPrefijo(RESPUESTA_ROBOT,quoteNext());
    if(preguntaDe(v))return conPrefijo('Una persona del equipo te responderá eso al revisar tu solicitud. Mientras, sigo con unos datos.',quoteNext());
    const campo=CAMPO_PASO[step];
    if(!campo)return null;
    if(campo==='unidades'){
      const u=expandirAbreviaciones(norm(v)).match(/\b(\d{1,5})\b/);
      if(u&&Number(u[1])>0&&!pareceFrase(v.replace(/\d+/g,'').trim()||'x')){d.unidades=Number(u[1]);return quoteNext();}
      if(Object.hasOwn(d,'unidades'))return quoteNext();
      return reintento(d.rol!==rolAntes?'Gracias por contarnos.':'');
    }
    if((campo==='comunidad'&&d.comunidad)||(campo==='comuna'&&d.comuna)||(campo==='direccion'&&d.direccion)||(campo==='nombre'&&d.nombre_confirmado))return quoteNext();
    if(datoValido(campo,v))return null;
    return reintento(d.rol!==rolAntes?'Gracias por contarnos.':'');
  };
  // Nombre y correo ya confirmados por este número no se vuelven a pedir; quedan
  // visibles en el resumen final, donde la persona puede corregirlos.
  const usarDatosContacto=()=>{
    if(!memoria)return;
    const p=datosContacto(memoria),usados=[];
    if(p.nombre){d.nombre=p.nombre;d.nombre_confirmado=true;usados.push('nombre');}
    if(p.email){d.email=p.email;d.email_preguntado=true;usados.push('email');}
    if(p.rol&&!d.rol)d.rol=p.rol;
    if(usados.length)d.memoria_usada=usados;
  };
  const startQuote=v=>{
    const previo=d||{};
    d={nombre:profileName||undefined,comentario:String(v??'').slice(0,1500)};result.data=d;result.motive='cotizacion';
    // Bot encendido de nuevo: se conserva lo que ya se sabía y se lee lo que el cliente dijo antes.
    if(mejoras&&previo.retomado){d.retomado=true;for(const k of ['servicio','servicio_nombre','comunidad','comuna','direccion','unidades','email'])if(previo[k]!==undefined&&previo[k]!==null&&previo[k]!=='')d[k]=previo[k];}
    usarDatosContacto();
    let pick=serviceIntent(v);
    if(!pick&&!d.servicio&&mejoras&&previo.retomado)for(const t of [...textosPrevios].reverse()){pick=serviceIntent(t);if(pick)break;}
    if(pick)setService(pick);
    if(mejoras&&previo.retomado)for(const t of textosPrevios)quoteFacts(t);
    quoteFacts(v);return quoteNext();
  };
  const postAreaPrompt=()=>text('¿En qué área te gustaría trabajar? Por ejemplo, conserjería, aseo, mantención o administración.');
  const finishPost=()=>{result.state='cerrada';result.action='postulante';return go('fin',text(APPLICANT_REPLY));};
  const supplierFacts=(value)=>{
    const raw=String(value??'').trim().slice(0,3500);
    const explicit=raw.match(/(?:^|[,;\n])\s*(?:empresa|raz[oó]n social)\s*:\s*([^,;\n]+)/i);
    const intro=raw.match(/\b(?:mi nombre es|soy|me llamo)\s+[\p{L}.' -]{2,70}?,?\s+de\s+([^,.;(!\n]{2,100})(?=[,.;(!\n]|$)/iu);
    const company=(explicit?.[1]||intro?.[1]||'').trim();
    if(!d.empresa&&company&&!/\b(?:la comunidad|el condominio|la empresa|una empresa|mi empresa|mi casa|mi departamento)\b/i.test(company))d.empresa=company.slice(0,200);
    const industry=raw.match(/\bempresa\s+(?:dedicada\s+a|de)\s+([^.!?\n]{4,250})/i);
    const offered=raw.match(/\b(?:ofrezco|ofrecemos|ofertamos|brindamos|prestamos|realizamos|ejecutamos|nos dedicamos a)\s+(?:mis |nuestros |los )?(?:servicios de\s+|servicios\s+|servicio de\s+)?([^.!?\n]{4,250})/i);
    const trades=raw.match(/\b(?:pintura|reparaci[oó]n(?:es)?|mantenimiento|mantenci[oó]n|obras? civiles?|infraestructura|construcci[oó]n|remodelaci[oó]n(?:es)?|electricidad|gasfiter[ií]a|climatizaci[oó]n|jardiner[ií]a|limpieza|aseo|ascensores|seguridad)\b/giu);
    const service=(industry?.[1]||offered?.[1]||[...new Set(trades||[])].join(', ')).trim();
    if(!d.servicio&&service&&!/^(?:servicios|servicio|mis servicios|nuestros servicios|a ustedes|para ustedes|para coproactiva)$/i.test(service))d.servicio=service.slice(0,1000);
  };
  const supplierEmail='Gracias por contactarnos. Para incorporar tu empresa a nuestro registro de proveedores, envía tu presentación de servicios a contacto@coproactiva.cl.';
  const supplierNext=()=>{
    result.motive='proveedor';d.relacion='proveedor';
    if(d.empresa&&d.servicio){result.state='cerrada';result.action='proveedor';return go('fin',text(PROVIDER_REPLY));}
    if(!d.empresa)return go('prov_empresa',text(supplierEmail+'\n\n¿Cómo se llama tu empresa?'));
    return go('prov_servicio',text(supplierEmail+'\n\n¿Qué servicios ofrecen?'));
  };
  const publicIntent=(intent,v)=>{
    result.motive=intent;
    if(intent==='cotizacion'){if(natural)return startQuote(v);d.comentario=v;return go('cot_servicio',menu('Con gusto te ayudamos a cotizar. ¿Qué servicio necesitas?',SERVICES));}
    if(intent==='postulacion'){if(natural){d={nombre:profileName||undefined,area:areaIntent(v)||undefined};result.data=d;}if(profileName){d.nombre=profileName;return go('post_comuna',text('Gracias por tu interés en trabajar con nosotros. ¿En qué comuna vives?'));}return go('post_nombre',text('Gracias por tu interés. ¿Cuál es tu nombre?'));}
    if(intent==='proveedor'){
      if(natural){supplierFacts(d.recepcion_contexto);supplierFacts(v);return supplierNext();}
      const raw=String(v??'').trim();
      const offered=norm(raw).match(/\b(?:ofrezco|ofrecemos|ofertamos|presentar nuestros servicios de|presentar mis servicios de)\s+(?:mis |nuestros |los )?(?:servicios de\s+|servicios\s+|servicio de\s+)?(.+)/);
      if(offered&&offered[1].replace(/[.!?,;:]/g,'').trim().length>=4&&!/^(?:servicios|servicio|mis servicios|nuestros servicios|a ustedes|para ustedes|para coproactiva)$/.test(offered[1].replace(/[.!?,;:]/g,'').trim()))d.servicio=raw.slice(0,1000);
      if(natural&&d.servicio){
        const company=raw.match(/(?:^|[,;\n])\s*(?:empresa|raz[oó]n social)\s*:\s*([^,;\n]+)/i);
        if(company){d.empresa=company[1].trim().slice(0,200);result.state='cerrada';result.action='proveedor';return go('fin',text(PROVIDER_REPLY));}
      }
      return go('prov_empresa',text('Gracias por contactarnos. ¿Cómo se llama tu empresa?'));
    }
    return handoff();
  };
  const serviceInfo=()=>menu('En Coproactiva administramos edificios y condominios. Ofrecemos administración de comunidades, primera administración para proyectos nuevos y auditoría y asesoría. ¿Qué servicio te interesa?',[['administracion','Administración'],['primera_administracion','Primera admin.'],['info_auditoria','Auditoría y asesoría']]);
  const clarify=()=>{
    const n=Number(d.aclaraciones||0)+1;d.aclaraciones=n;
    if(mejoras&&n>=2){result.motive='otro';return pedirContexto();}
    if(n>=3){d.descripcion=d.recepcion_contexto||'';result.motive='otro';return handoff();}
    if(mejoras&&n===1){
      const base='¿Buscas información sobre nuestros servicios, necesitas reportar algo en una comunidad o prefieres hablar con una persona?';
      return go('motivo',menu(comp?.respuesta?comp.respuesta+'\n\n'+base:'Claro, te ayudo. '+base,[['info_servicios','Nuestros servicios'],['residente','Consulta comunidad'],['humano','Hablar con alguien']]));
    }
    if(n===2)return go('motivo',menu('Para orientarte mejor, ¿buscas información sobre nuestros servicios, necesitas reportar algo en una comunidad o prefieres hablar con una persona?',[['info_servicios','Nuestros servicios'],['residente','Consulta comunidad'],['humano','Hablar con alguien']]));
    return go('motivo',text('Claro, ¿en qué podemos ayudarte? Cuéntanos un poco más.'));
  };
  // Varios mensajes agrupados llegan separados por saltos de línea. Las líneas
  // que solo saludan (o el texto precargado de la web) no definen la intención.
  const sustantivo=v=>{
    const lineas=String(v??'').split(/\n+/).map(s=>s.trim()).filter(Boolean);
    if(lineas.length<2)return String(v??'');
    const resto=lineas.filter(l=>(websiteIntent(l)||receptionIntent(l))!=='saludo');
    return resto.length?resto.join('\n'):String(v??'');
  };
  const interpretedIntent=v=>{
    const s=sustantivo(v),local=receptionIntent(s);
    if(local==='adm_ambigua')return local;
    const ia=s!==String(v??'')&&options.intent==='saludo'?null:options.intent;
    return websiteIntent(s)||ia||local;
  };
  const ADM_OPCIONES=[['cotizacion','Cotizar admin.'],['adm_actual','Mi admin. actual']];
  const admPregunta=()=>{
    const saludo=primerContacto?(nombrePila?'Hola, '+nombrePila+'. ':'Hola. '):'';
    result.motive=null;
    return go('adm_aclarar',menu(saludo+'¿Buscas cotizar administración o necesitas ayuda con tu administración actual?',ADM_OPCIONES));
  };
const BOTONES_PERSONA=['consulta_humano','humano','wa_hablar_admin','hablar_admin','administracion'];
  const esIdBoton=(v)=>incoming.tipo==='interaccion'?/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(String(v||'').trim()):/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(String(v||'').trim());
  const naturalReception=(v,known=false)=>{
    const intent=interpretedIntent(v);
    if(riskSignal(v)){d.descripcion=v;return fastUrgent();}
    // Botón de un menú anterior que llega fuera de su paso (por ejemplo, al encender el bot):
    // se responde por lo que significa el botón y nunca se trata como un aviso.
    if(mejoras&&esIdBoton(v)){
      const id=norm(v);
      if(BOTONES_PERSONA.includes(id)){d.descripcion=d.descripcion||'Pidió hablar con una persona desde el menú del chat.';result.motive=result.motive||'otro';return handoff();}
      if(id==='finalizar')return finish();
      if(['residente','rel_residente'].includes(id)&&!contexts.length)return residenteSinRegistro();
    }
    // Un correo suelto (por ejemplo, el que dejó tras pasar a una persona) se anota y no
    // reinicia la conversación. Si ya había un tema pendiente, sigue en manos del equipo.
    if(mejoras&&!d.servicio&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v||'').trim())){
      d.email=String(v).trim().slice(0,254);d.email_preguntado=true;
      if(d.descripcion||d.tema){result.motive=result.motive||'otro';result.state='derivada';result.step='humano';return reply(text('Gracias, anotamos tu correo. Un miembro de nuestro equipo te responderá por este mismo chat.'));}
      result.motive=null;return go('motivo',text('Gracias, anotamos tu correo. ¿En qué te podemos ayudar?'));
    }
    if(mejoras&&esPerfilPrimeraAdmin(v)){d.recepcion_contexto=[d.recepcion_contexto,v].filter(Boolean).join('\n').slice(-1500);return primeraAdminNatural();}
    if(mejoras&&esPreguntaServicios(v)){d.aclaraciones=0;result.motive=null;return go('info_servicios',serviceInfo());}
    if(mejoras&&esConsultaCobro(v)){
      d.descripcion=v;d.tema='gastos_comunes';result.motive='otro';
      if(d.comunidad&&d.unidad)return handoff();
      return go('cobro_datos',text('Con gusto lo revisamos. ¿De qué comunidad eres y cuál es tu número de casa o departamento?'));
    }
    // Bot encendido de nuevo en una conversación comercial: se sigue con la cotización ya conversada.
    if(mejoras&&d.retomado&&!['humano','finalizar','cortesia','saludo','proveedor','proveedor_consulta','postulacion'].includes(intent)&&(d.servicio||textosPrevios.some(t=>serviceIntent(t))))return startQuote(v);
    if(mejoras&&esDudaSinDetalle(v)&&!d.duda_pedida){d.duda_pedida=true;result.motive=null;return go('motivo',text('Claro, cuéntame cuál es tu duda y te ayudo.'));}
    if(intent==='adm_ambigua')return admPregunta();
    // Un segundo saludo no repite la bienvenida: orienta con ejemplos concretos.
    if(intent==='saludo')return reply(step==='motivo'&&!primerContacto?text('Cuéntanos en qué te podemos ayudar. Por ejemplo: cotizar administración, reportar algo en tu comunidad o hablar con una persona.'):WELCOME);
    if(intent==='cortesia')return reply(text('¡De nada! Si necesitas algo más, estamos para ayudarte.'));
    if(intent==='finalizar')return finish();
    if(intent==='humano'){
      d.descripcion=v;
      // Pedido sin contexto: una sola pregunta para que la persona que atienda llegue informada.
      const resto=norm(sustantivo(v)).replace(/[¿?¡!.,;:]+/g,' ').replace(/\b(?:hola+|buenas|buenos|buen|dias|dia|tardes|noches|necesito|quiero|quisiera|prefiero|puedo|podria|me|puede[n]?|por favor|hablar|conversar|comunicarme|contactarme|atender|atiendame|atenderme|con|un|una|el|la|alguien|persona|humano|real|ejecutiv[oa]|encargad[oa]|administrador[a]?|administracion|admin)\b/g,' ').trim();
      if(resto.split(/\s+/).filter(Boolean).length<3)return go('humano_motivo',text('Claro, te comunicaremos con una persona de Coproactiva. Para que te atienda con contexto, cuéntanos brevemente el motivo.'));
      return handoff();
    }
    if(intent==='propiedades'){d={nombre:profileName||undefined,descripcion:v,tema:'propiedades'};result.data=d;result.motive='otro';result.state='derivada';return go('humano',text('Gracias por tu interés en nuestras propiedades. Una persona de Coproactiva revisará tu consulta y te contactará para orientarte.'));}
    if(intent==='proveedor_aclarar'){
      d.relacion='proveedor';result.motive='proveedor';return go('prov_motivo',providerPrompt());
    }
    if(intent==='proveedor_consulta'){
      d.descripcion=v;d.relacion='proveedor';result.motive='otro';return handoff();
    }
    if(['cotizacion','postulacion','proveedor'].includes(intent))return publicIntent(intent,v);
    if(intent==='estado'||intent==='consulta'){
      d.descripcion=v;
      if(mejoras){result.motive='otro';result.state='derivada';result.step='humano';return reply(text(textoConsultaEquipo(options.ahora??new Date())));}
      return go('res_consulta_humana',menu(intent==='estado'?'Con gusto lo revisamos. ¿Quieres que alguien de administración vea cómo va tu solicitud?':'Esa consulta la responde mejor alguien de nuestro equipo. ¿Quieres que te contacte una persona de administración?',[['consulta_humano','Sí, por favor'],['consulta_volver','Otra consulta'],['finalizar','Finalizar']]));
    }
    if(mejoras&&intent==='residente'&&!contexts.length&&!d.pendiente_descripcion)return residenteSinRegistro();
    if(intent==='residente'&&!known){d.relacion='residente';return askIdentity();}
    if(intent==='servicios'){d.aclaraciones=0;result.motive=null;return go('info_servicios',serviceInfo());}
    if(intent==='detalle'||intent==='residente'){d.recepcion_contexto=[d.recepcion_contexto,v].filter(Boolean).join('\n').slice(-1500);return clarify();}
    if(/\b(?:soy proveedor|somos proveedores|soy contratista|somos contratistas|soy tecnico)\b/.test(norm(v)))d.relacion='proveedor';
    else if(/\b(?:soy visitante|estoy de visita|soy repartidor)\b/.test(norm(v)))d.relacion='visitante';
    else if(/\b(?:soy residente|soy copropietario|vivo en|resido en)\b/.test(norm(v)))d.relacion='residente';
    if(!['proveedor','visitante'].includes(d.relacion)&&(known||d.context||(d.comunidad&&d.unidad)))return freeDescription(v);
    if(['proveedor','visitante'].includes(d.relacion)){delete d.context;delete d.contexts;delete d.unidad;delete d.comunidad;}
    // Avisos de problemas: sin residentes cargados no se valida quién escribe; se piden
    // comunidad y casa o depto en una sola pregunta y pasa a una persona.
    if(mejoras&&esIdBoton(v)){result.motive=null;return reply(text('Cuéntanos en qué te podemos ayudar. Por ejemplo: cotizar administración, reportar algo en tu comunidad o hablar con una persona.'));}
    if(mejoras){d.descripcion=v;d.tema='aviso';d.categoria=localCategory(v);d.categoria_nombre=CATEGORIES[d.categoria];result.motive='otro';
      if(d.comunidad&&d.unidad)return handoff();
      return go('aviso_datos',text('Gracias por avisarnos. ¿En qué comunidad ocurre y cuál es tu número de casa o departamento?'));}
    d.pendiente_descripcion=v;return askIdentity();
  };
  if (['derivada','atencion_humana','cerrada'].includes(conversation.estado)) return {...result,state:conversation.estado};
  // Automatización comercial iniciada desde la bandeja: se aprovecha lo que el cliente ya escribió antes.
  if(mejoras&&d.automatizacion_manual&&d.retomado&&!d.previos_leidos&&/^cot_/.test(step)){d.previos_leidos=true;for(const t of textosPrevios)quoteFacts(t);}
  const mediaRecuperable = ['imagen','documento','audio','video','sticker'].includes(incoming.tipo)&&/^\d{5,30}$/.test(String(incoming.metadatos?.media_id||''));
  if (incoming.tipo !== 'texto' && incoming.tipo !== 'interaccion') {
    // Residentes: se aceptan hasta 3 fotos o PDF por solicitud; se adjuntan al registro de bitácora.
    if (motive === 'residente' && RES_CASE_STEPS.includes(step)) {
      const mime = String(incoming.metadatos?.mime_type ?? '');
      const ok = incoming.tipo === 'imagen' || (incoming.tipo === 'documento' && mime.startsWith('application/pdf'));
      if (!ok) return reply(text(mediaRecuperable?'Recibimos tu archivo para revisión en el chat. Para Bitácora se admiten fotos y PDF. Continúa con la pregunta anterior.':'Por ahora solo podemos recibir fotos o archivos PDF. Escribe tu respuesta para continuar.'));
      if (!incoming.metadatos?.media_id) return reply(text('No pudimos recibir el archivo. Intenta enviarlo nuevamente.'));
      const list = Array.isArray(d.adjuntos) ? d.adjuntos : [];
      if (list.includes(incoming.id)) return result;
      if (list.length >= MAX_ATTACH) return reply(text(`Ya recibimos ${MAX_ATTACH} archivos, que es el máximo por solicitud.`));
      d.adjuntos = [...list, incoming.id];
      return reply(text(`Archivo recibido (${d.adjuntos.length} de ${MAX_ATTACH}). Continúa respondiendo la pregunta anterior.`));
    }
    return reply(text(mediaRecuperable?'Recibimos tu archivo para revisión. Continúa con la pregunta anterior.':FILE_REPLY));
  }
  const v = String(incoming.contenido ?? '').trim().slice(0,3500);
  if (!v) return reply(text('Escribe tu respuesta o selecciona una opción.'));
  if (['menu_general','menu general'].includes(norm(v)))return generalRoot();
  if (norm(v)==='menu'||(test&&norm(v)==='prueba residente')) return resetRoot();
  if(natural&&!test&&step==='inicio'){
    const intent=interpretedIntent(v);
    if(intent==='saludo')return resetRoot();
    if(contexts.length===1){d={...d,contexts,context:contexts[0],offset:0};result.data=d;result.motive='residente';result.step='res_libre';return naturalReception(v,true);}
    if(contexts.length>1&&['solicitud','residente'].includes(intent)&&!riskSignal(v)){d={contexts,offset:0};if(intent==='solicitud')d.pendiente_descripcion=v;result.data=d;result.motive='residente';return go('res_contexto',contextMenu(d));}
    result.step='motivo';return naturalReception(v,false);
  }
  if(natural&&!test&&step==='adm_aclarar'&&incoming.tipo!=='audio'){
    const p=choice(v,ADM_OPCIONES)||(/^(?:cotizar|cotizacion|cotizar administracion|la primera|primera)$/.test(norm(v))?'cotizacion':/^(?:mi administracion actual|administracion actual|la segunda|segunda|soy residente|soy cliente)$/.test(norm(v))?'adm_actual':null);
    if(p==='cotizacion')return startQuote('');
    if(p==='adm_actual'){
      if(contexts.length===1){d={contexts,context:contexts[0],offset:0};result.data=d;result.motive='residente';return go('res_libre',freePrompt);}
      if(contexts.length>1){d={contexts,offset:0};result.data=d;result.motive='residente';return go('res_contexto',contextMenu(d));}
      d.relacion='residente';return askIdentity();
    }
    result.step='motivo';return naturalReception(v,false);
  }
  // Comunidad y casa o departamento de una consulta de cobro: se guardan y pasa a una persona.
  if(step==='cobro_datos'){
    const datos=incoming.tipo==='texto'?cleanFact(v).slice(0,200):'';
    if(datos){d.comunidad=d.comunidad||datos;d.ubicacion_declarada=datos;d.descripcion=[d.descripcion,'Comunidad y unidad: '+datos].filter(Boolean).join('\n').slice(0,1500);}
    return handoff();
  }
  // Respuesta al motivo antes de derivar: cualquier respuesta se adjunta y pasa a una persona.
  if(step==='humano_motivo'){
    const extra=incoming.tipo==='texto'?String(v??'').trim():'[Archivo adjunto]';
    d.descripcion=[d.descripcion,extra].filter(Boolean).join('\n').slice(0,1500);
    if(incoming.tipo==='texto'&&riskSignal(v))return fastUrgent();
    return handoff();
  }
  if(natural&&!test&&step==='motivo'&&['info_servicios','humano'].includes(norm(v))){if(norm(v)==='humano')return mejoras?pedirContexto():handoff();d.aclaraciones=0;return go('info_servicios',serviceInfo());}
  if(natural&&!test&&step==='info_servicios'){
    const p=choice(v,[['administracion','Administración'],['primera_administracion','Primera admin.'],['info_auditoria','Auditoría y asesoría']]);
    if(p==='info_auditoria')return go('info_auditoria',menu('Realizamos auditorías y asesorías para comunidades. ¿Quieres conocer alguno de estos servicios en particular?',[['auditoria','Auditoría'],['asesoria','Asesoría'],['humano','Hablar con alguien']]));
    if(!p&&mejoras&&esPerfilPrimeraAdmin(v)){d.recepcion_contexto=[d.recepcion_contexto,v].filter(Boolean).join('\n').slice(-1500);return primeraAdminNatural();}
    if(p==='administracion'||p==='primera_administracion'){d.servicio_info=p;return go('info_cotizar',menu(p==='administracion'?'Administramos comunidades, incluyendo su gestión operativa y administrativa. ¿Quieres solicitar una propuesta?':'Apoyamos a las comunidades nuevas en su primera administración. ¿Quieres solicitar una propuesta?',[['info_si','Solicitar propuesta'],['info_volver','Otros servicios'],['humano','Hablar con alguien']]));}
    result.step='motivo';return naturalReception(v,Boolean(d.context||d.unidad));
  }
  if(natural&&!test&&step==='info_auditoria'){
    const p=choice(v,[['auditoria','Auditoría'],['asesoria','Asesoría'],['humano','Hablar con alguien']]);if(p==='humano')return mejoras?pedirContexto():handoff();if(p){d.servicio_info=p;return go('info_cotizar',menu('Podemos ayudarte con ese servicio. ¿Quieres solicitar una propuesta?',[['info_si','Solicitar propuesta'],['info_volver','Otros servicios'],['humano','Hablar con alguien']]));}result.step='motivo';return naturalReception(v,Boolean(d.context||d.unidad));
  }
  if(natural&&!test&&step==='info_cotizar'){
    const p=choice(v,[['info_si','Solicitar propuesta'],['info_volver','Otros servicios'],['humano','Hablar con alguien']]);if(p==='humano')return mejoras?pedirContexto():handoff();if(p==='info_volver')return go('info_servicios',serviceInfo());if(p==='info_si'||['si','si por favor'].includes(norm(v))){const svc=d.servicio_info;d={nombre:profileName||undefined,comentario:'Solicitud de información comercial.'};result.data=d;result.motive='cotizacion';usarDatosContacto();setService(svc);return quoteNext();}result.step='motivo';return naturalReception(v,Boolean(d.context||d.unidad));
  }
  if(natural&&!test&&step==='motivo'&&incoming.tipo==='texto'&&!choice(v,QUICK_ROOT.choices.map(x=>[x.id,x.title]))&&!choice(v,INITIAL.choices.map(x=>[x.id,x.title]))){
    if(contexts.length===1){d={...d,contexts,context:contexts[0],offset:0};result.data=d;result.motive='residente';result.step='res_libre';return naturalReception(v,true);}
    if(contexts.length>1&&['solicitud','residente'].includes(interpretedIntent(v))&&!riskSignal(v)){d={contexts,offset:0};if(interpretedIntent(v)==='solicitud')d.pendiente_descripcion=v;result.data=d;result.motive='residente';return go('res_contexto',contextMenu(d));}
    return naturalReception(v,false);
  }
  if(natural&&incoming.tipo==='texto'){
    const command=receptionIntent(v);
    if(command==='humano'){if(!d.descripcion)d.descripcion=v;return handoff();}
    if(command==='finalizar'&&/^(?:cancelar|finalizar|terminar|hasta luego|eso es todo)[.!]?$/.test(norm(v)))return finish();
  }
  if(mejoras&&incoming.tipo==='texto'&&String(step).startsWith('cot_')&&!['cot_confirmar','cot_corregir','cot_servicio','cot_servicio_otro','cot_comunidad_memoria'].includes(step)){
    const r=mejorarCotizacion(v);if(r)return r;
  }
  if(mejoras&&incoming.tipo==='texto'&&['cot_servicio','cot_servicio_otro'].includes(step)&&comp?.respuesta&&!comp?.datos?.servicio)return conPrefijo(comp.respuesta,quoteNext());
  if(natural&&step==='res_libre'&&receptionIntent(v)==='saludo')return reply(WELCOME);
  if(fast&&!test&&step==='motivo'&&contexts.length>0&&['hola','buenas','buenos dias','buenas tardes','buenas noches'].includes(norm(v)))return startRecognized();
  if (step !== 'inicio' && step !== 'retomar' && ['hola','buenos dias','buenas tardes','buenas noches'].includes(norm(v))) {
    d.resume_step=step;d.resume_prompt=d.last_prompt;
    const enCurso=!mejoras?'Tienes una atención en curso.':motive==='cotizacion'?'Hola de nuevo. Estábamos armando tu cotización. ¿Seguimos donde quedamos?':motive==='residente'?'Hola de nuevo. Estábamos registrando tu solicitud. ¿Seguimos donde quedamos?':'Hola de nuevo. Tenemos una conversación en curso. ¿Seguimos donde quedamos?';
    return go('retomar',menu(enCurso,[['continuar','Continuar'],['menu','Menú inicial']]));
  }
  if(step==='retomar') {
    if(['continuar','1'].includes(norm(v))) {result.step=d.resume_step;return reply(d.resume_prompt||text('Continúa contándonos qué necesitas.'));}
    return resetRoot();
  }
  if (step === 'inicio') return resetRoot();
  if(test&&step==='prueba_inicio'){
    if(norm(v)==='prueba_sin_registro'||norm(v)==='probar sin registro'||norm(v)==='3'){
      d={modo_prueba:true,prueba_modo:'sin_registro'};result.data=d;result.motive=null;return go('motivo',currentRoot);
    }
    if(['problema','informar problema','1','gestion','solicitar gestion','2'].includes(norm(v))){d.tipo=['gestion','solicitar gestion','2'].includes(norm(v))?'gestion':'problema';return go('res_libre',freePrompt);}
    if(['administracion','humano','hablar con admin.'].includes(norm(v)))return handoff();
    if(v.length>=5)return freeDescription(v);
    return reply(TEST_ROOT);
  }
  if(step==='otras_consultas'){
    const p=choice(v,QUICK_OTHER.choices.map(x=>[x.id,x.title]));if(!p)return reply(QUICK_OTHER);
    result.motive=p;
    if(p==='proveedor'){if(natural){d.relacion='proveedor';return go('prov_motivo',providerPrompt());}return go('prov_empresa',text('¿Cuál es el nombre de tu empresa?'));}
    if(p==='postulacion')return go('post_nombre',text('¿Cuál es tu nombre?'));
    if(profileName){d.nombre=profileName;return go('otro_descripcion',text('Cuéntanos brevemente el motivo de tu contacto.'));}
    return go('otro_nombre',text('¿Cuál es tu nombre?'));
  }
  if (step === 'motivo') {
    motive = choice(v,currentRoot.choices.map(x=>[x.id,x.title]))||choice(v,INITIAL.choices.map(x=>[x.id,x.title])); result.motive=motive;
    if (!motive) return reply(currentRoot);
    if(motive==='mas_consultas'){result.motive=null;return go('otras_consultas',QUICK_OTHER);}
    if (motive === 'proveedor') {if(natural){d.relacion='proveedor';return go('prov_motivo',providerPrompt());}return go('prov_empresa',text('¿Cuál es el nombre de tu empresa?'));}
    if (motive === 'cotizacion') return natural?startQuote(''):go('cot_servicio',menu('¿Qué servicio necesitas?',SERVICES));
    if (motive === 'postulacion') return go('post_nombre',text('¿Cuál es tu nombre?'));
    if (motive === 'otro') return go('otro_nombre',text('¿Cuál es tu nombre?'));
    // En flujo rápido se reconoce al iniciar; se conserva esta ruta para el menú general.
    if(test&&d.prueba_modo==='sin_registro')contexts=[];
    d.contexts=contexts; d.offset=0;
    if (contexts.length === 1) { d.context=contexts[0]; return fast?go('res_libre',freePrompt):go('res_menu',RESIDENT); }
    if (contexts.length > 1) return go('res_contexto',contextMenu(d));
    if(mejoras&&!test&&!contexts.length)return residenteSinRegistro();
    d.validacion='pendiente';
    if(fast&&Array.isArray(options.communities)&&options.communities.length>0&&options.communities.length<=9){d.comunidades_opciones=options.communities.map(n=>String(n).slice(0,120));d.nombre=profileName||undefined;return go('res_comunidad_rapida',selectCommunity());}
    return fast?go('res_identificacion',identityPrompt):go('res_nombre',text('¿Cuál es tu nombre?'));
  }
  if (step === 'res_contexto') {
    const options=contextMenu(d).choices.map(x=>[x.id,x.title]); const pick=choice(v,options);
    if (pick==='mas') {d.offset+=8; return reply(contextMenu(d));}
    if (pick==='inicio') {d.offset=0; return reply(contextMenu(d));}
    if (!pick) return reply(contextMenu(d));
    d.context=d.contexts[Number(pick.split('_')[1])]; if(natural)return afterIdentity(); return fast?go('res_libre',freePrompt):go('res_menu',RESIDENT);
  }
  if(step==='prov_motivo'){
    const p=choice(v,providerChoices);
    if(p==='prov_oferta')return publicIntent('proveedor',v);
    if(p==='prov_aviso'){d.relacion='proveedor';return go('aviso_externo_detalle',text('Cuéntanos qué problema necesitas informar.'));}
    if(p==='prov_consulta'){result.motive='otro';return go('otro_descripcion',text('Cuéntanos qué necesitas gestionar.'));}
    if(receptionIntent(v)==='proveedor_consulta'||/\b(?:factura|facturas|pago|pagos|orden de compra|ordenes de compra|coordinar|coordinacion|horario|visita tecnica)\b/.test(norm(v))){d.descripcion=v;result.motive='otro';return handoff();}
    if(receptionIntent(v)==='solicitud'){d.relacion='proveedor';d.pendiente_descripcion=v;return askIdentity();}
    if(receptionIntent(v)==='proveedor')return publicIntent('proveedor',v);
    return reply(providerPrompt());
  }
  if(step==='aviso_datos'){
    if(riskSignal(v)){d.descripcion=[d.descripcion,v].filter(Boolean).join('\n').slice(0,1500);return fastUrgent();}
    const datos=incoming.tipo==='texto'?cleanFact(v).slice(0,200):'';
    if(datos){d.comunidad=d.comunidad||datos;d.ubicacion_declarada=datos;d.descripcion=[d.descripcion,'Comunidad y unidad: '+datos].filter(Boolean).join('\n').slice(0,1500);}
    return handoff();
  }
  if(step==='aviso_externo_detalle'){
    if(riskSignal(v)){d.descripcion=v;return fastUrgent();}
    if(v.length<4)return reply(text('Cuéntanos un poco más sobre lo ocurrido.'));
    d.pendiente_descripcion=v;
    if(d.comunidad)return externalReport();
    return askIdentity();
  }
  if(step==='aviso_comunidad_texto'){
    if(v.length<2||v.length>120)return reply(text('Indícanos el nombre de la comunidad.'));
    d.comunidad=v;return afterCommunity();
  }
  if(step==='aviso_relacion'){
    const p=choice(v,roleChoices);
    const n=norm(v);
    if(p==='rel_residente'||/^(?:soy )?(?:residente|copropietario|arrendatario)$/.test(n)){d.relacion='residente';return go('res_unidad_rapida',unitPrompt());}
    if(p==='rel_proveedor'||/^(?:soy )?(?:proveedor|contratista|tecnico)$/.test(n)){d.relacion='proveedor';return externalReport();}
    if(p==='rel_visitante'||/^(?:soy )?(?:visitante|repartidor|otro|externo)$/.test(n)){d.relacion='visitante';return externalReport();}
    return reply(rolePrompt());
  }
  if(step==='res_comunidad_rapida'){
    const p=choice(v,communityChoices());
    if(p==='otra_comunidad')return natural&&d.pendiente_descripcion?go('aviso_comunidad_texto',text('¿En qué comunidad ocurre? Escribe su nombre.')):go('res_identificacion',identityPrompt);
    if(!p)return reply(selectCommunity());
    const n=Number(p.split('_')[1]);if(!Number.isInteger(n)||!d.comunidades_opciones?.[n])return reply(selectCommunity());
    d.comunidad=d.comunidades_opciones[n];delete d.comunidades_opciones;return afterCommunity();
  }
  if(step==='res_unidad_rapida'){
    const parts=v.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean);
    let name=parts.length===2?parts[0]:d.nombre, unit=parts.length===2?parts[1]:parts.length===1?parts[0]:'';
    unit=String(unit??'').replace(/^(?:(?:unidad|casa|departamento|depto\.?|dpto\.?)\s*[:#-]?\s*)/i,'').trim();
    if(!name||name.length>100||!/^\p{L}.*$/u.test(name)||unit.length>30||!(/\d/.test(unit))||!/^[\p{L}\p{N}\s./-]+$/u.test(unit))return reply(unitPrompt());
    d.nombre=name;d.unidad=unit;d.validacion='pendiente';return natural?afterIdentity():go('res_libre',freePrompt);
  }
  if(step==='res_identificacion'){
    const parsed=parseIdentity(v);
    if(parsed){Object.assign(d,parsed);return natural?afterIdentity():go('res_libre',freePrompt);}
    d.intentos_identificacion=(d.intentos_identificacion||0)+1;
    if(d.intentos_identificacion>=2)return go('res_nombre',text('Vamos por partes. ¿Cuál es tu nombre?'));
    return reply(identityPrompt);
  }
  if(step==='res_consulta_humana'){
    const p=choice(v,[['consulta_humano','Sí, por favor'],['consulta_volver','Otra consulta'],['finalizar','Finalizar']]);
    if(p==='consulta_humano'||['si','si por favor'].includes(norm(v)))return handoff();
    if(p==='finalizar')return finish();
    if(p==='consulta_volver'||norm(v)==='no'){delete d.descripcion;return go(d.context||d.unidad?'res_libre':'motivo',WELCOME);}
    return reply(d.last_prompt||WELCOME);
  }
  if(step==='res_libre'){
    if(natural&&incoming.tipo==='texto')return naturalReception(v,Boolean(d.context||d.unidad));
    if(['humano','hablar con admin.','hablar con administracion','hablar con administrador','atencion humana'].includes(norm(v)))return handoff();
    if(['finalizar','cancelar'].includes(norm(v))){result.state='cerrada';return go('fin',text('Gracias por contactar a Coproactiva.'));}
    if(['problema','gestion','reclamo','informar un problema','solicitar una gestion','presentar un reclamo'].includes(norm(v)))return reply(freePrompt);
    if(v.length<5)return reply(freePrompt);
    return freeDescription(v);
  }
  if(step==='res_rapido_confirmar'){
    const p=choice(v,[['confirmar_sin_riesgo','Confirmar sin riesgo'],['hay_riesgo','Hay riesgo / no sé'],['corregir','Corregir']]);
    if(norm(v)==='cancelar'){result.state='cerrada';return go('fin',text('Cancelado. Puedes escribirnos cuando lo necesites.'));}
    if(p==='hay_riesgo')return fastUrgent();
    if(p==='corregir'){delete d.descripcion;delete d.categoria;delete d.categoria_nombre;return go('res_libre',freePrompt);}
    if(p!=='confirmar_sin_riesgo'){
      if(natural&&incoming.tipo==='texto'){
        if(riskSignal(v)){d.descripcion=[d.descripcion,v].filter(Boolean).join('\n').slice(0,3500);return fastUrgent();}
        if(receptionIntent(v)==='humano')return handoff();
        if(/^(?:no hay riesgo|no existe riesgo|confirmo sin riesgo|confirmar sin riesgo|si confirmo sin riesgo)[.!]?$/i.test(norm(v))){/* confirmación explícita sin riesgo */}
        else if(/^(?:corrige|corregir|me equivoque|no es correcto|no esta bien|quiero corregir)[.!]?$/.test(norm(v))){return go('res_libre',text('Claro, escribe la descripción corregida y la revisamos.'));}
        else if(/^(?:si|confirmo|confirmar|ok|esta bien|correcto|de acuerdo|gracias|muchas gracias)[.!]?$/.test(norm(v)))return reply(menu('Para registrar la solicitud, necesito confirmar que no hay peligro inmediato para personas.',[['confirmar_sin_riesgo','Confirmar sin riesgo'],['hay_riesgo','Hay riesgo / no sé'],['corregir','Corregir']]));
        else if(v.length>=5){d.descripcion=[d.descripcion,v].filter(Boolean).join('\n').slice(0,3500);return go('res_rapido_confirmar',fastConfirm());}
        else return reply(fastConfirm());
      }else return reply(fastConfirm());
    }
    d.riesgo='no';d.urgente=false;d.confirmado=true;result.state='derivada';result.step='registrada';result.action=d.context?'bitacora':'revision';return result;
  }
  const residentIdentity = {res_nombre:['nombre','res_comunidad','¿En qué comunidad vives?'],res_comunidad:['comunidad','res_unidad','¿Cuál es el número de tu casa?'],res_unidad:['unidad','res_relacion','¿Eres residente o copropietario?']};
  if (residentIdentity[step]) {const [field,next,prompt]=residentIdentity[step]; d[field]=v; return go(next,text(prompt));}
  if (step==='res_relacion') {d.relacion=v; result.replies.push(text(`Gracias${d.nombre ? ', '+String(d.nombre).slice(0,40) : ''}.`)); return fast?(natural?afterIdentity():go('res_libre',freePrompt)):go('res_menu',RESIDENT);}
  if (step==='res_menu') {
    const pick=choice(v,RESIDENT.choices.map(x=>[x.id,x.title]));
    if (!pick) return fast&&incoming.tipo==='texto'&&v.length>=5?freeDescription(v):reply(RESIDENT);
    if (pick==='finalizar') {result.state='cerrada';return go('fin',text('Gracias por contactar a Coproactiva.'));}
    if (pick==='humano') return handoff();
    d.tipo=pick;
    if(fast)return go('res_libre',freePrompt);
    if (pick==='problema') return go('res_grupo',GROUPS);
    d.categoria='administracion';d.categoria_nombre=pick==='reclamo'?'Reclamo':'Solicitud de gestión';
    return go('res_descripcion',text((pick==='reclamo'?'Describe brevemente tu reclamo.':'Describe brevemente qué necesitas gestionar.')+PHOTO_HINT));
  }
  if(step==='res_grupo') {
    const pick=choice(v,GROUPS.choices.map(x=>[x.id,x.title]));if(!pick)return reply(GROUPS);
    d.grupo=pick;
    if(pick==='otro'){d.categoria='otro';d.categoria_nombre='Otro asunto';return go('res_otro',text('Cuéntanos brevemente qué sucede.'+PHOTO_HINT));}
    return go('res_categoria',menu('Selecciona una opción:',GROUP[pick]));
  }
  if(step==='res_categoria') {
    const pick=choice(v,GROUP[d.grupo]);if(!pick)return reply(menu('Selecciona una opción:',GROUP[d.grupo]));
    d.categoria=pick;d.categoria_nombre=GROUP[d.grupo].find(x=>x[0]===pick)[1];
    return go('res_lugar',menu('¿Dónde sucede?', [['casa','Mi casa'],['comun','Espacio común']]));
  }
  if(step==='res_lugar') {
    const pick=choice(v,[['casa','Mi casa'],['comun','Espacio común']]);
    if(!pick)return reply(menu('¿Dónde sucede?', [['casa','Mi casa'],['comun','Espacio común']]));
    if(pick==='comun')return go('res_lugar_texto',text('Indica el lugar dentro de la comunidad.'));
    d.lugar='Casa '+(d.context?.numero??d.unidad);return go('res_descripcion',text('Describe brevemente qué sucede.'+PHOTO_HINT));
  }
  if(step==='res_lugar_texto'){d.lugar=v;return go('res_descripcion',text('Describe brevemente qué sucede.'+PHOTO_HINT));}
  if(step==='res_otro'){d.descripcion=v;d.lugar='Por precisar';return handoff();}
  if(step==='res_descripcion') {
    d.descripcion=v;d.lugar ||= 'Por precisar';
    if(d.tipo!=='problema')return go('res_confirmar',confirmation(d,motive));
    return go('res_desde',text('¿Desde cuándo ocurre?'));
  }
  if(step==='res_desde'){d.desde=v;return go('res_riesgo',menu('¿Hay peligro inmediato para personas?', [['si','Sí'],['no','No'],['duda','No estoy seguro']]));}
  if(step==='res_riesgo') {
    const pick=choice(v,[['si','Sí'],['no','No'],['duda','No estoy seguro']]);
    if(!pick)return reply(menu('¿Hay peligro inmediato para personas?', [['si','Sí'],['no','No'],['duda','No estoy seguro']]));
    d.riesgo=pick;d.urgente=pick!=='no';
    if(d.urgente){result.replies.push(text('Si hay peligro inmediato, contacta a los servicios de emergencia. Este WhatsApp no es un canal de emergencias.'));return handoff();}
    return go('res_confirmar',confirmation(d,motive));
  }
  if(step==='res_confirmar'||step==='cot_confirmar') {
    const pick=choice(v,[['confirmar','Confirmar'],['corregir','Corregir'],['cancelar','Cancelar']]);
    if(!pick)return reply(confirmation(d,motive));
    if(natural&&motive==='cotizacion'&&pick==='confirmar'&&(recoverQuoteAddress()||!d.comunidad||!d.comuna||!d.direccion_preguntada||!Object.hasOwn(d,'unidades')||!d.nombre_confirmado||!d.email_preguntado))return quoteNext();
    if(pick==='cancelar'){result.state='cerrada';return go('fin',text('Cancelado. Puedes escribirnos cuando lo necesites.'));}
    if(pick==='corregir') {
      if(motive==='cotizacion') { if(natural)return go('cot_corregir',text('¿Qué dato quieres corregir? Escribe el dato y su nuevo valor, por ejemplo: comuna: San Bernardo. Puedes corregir comunidad, dirección, comuna, unidades, nombre, correo o servicio.'));result.data={}; return go('cot_servicio',menu('¿Qué servicio necesitas?',SERVICES)); }
      const keep={context:d.context,contexts:d.contexts,nombre:d.nombre,comunidad:d.comunidad,unidad:d.unidad,relacion:d.relacion,validacion:d.validacion,adjuntos:d.adjuntos};result.data=keep;d=keep;return go('res_menu',RESIDENT);
    }
    d.confirmado=true;result.state='derivada';result.step='registrada';
    result.action=motive==='cotizacion'?'prospecto':d.context?'bitacora':'revision';
    return result; // A success response is produced only by the committed DB operation.
  }
  if(natural&&motive==='cotizacion'&&incoming.tipo==='texto'&&/^cot_/.test(step)&&step!=='cot_corregir'){
    // Corrección explícita en cualquier paso: reemplaza el dato vigente y queda auditada.
    const cor=detectarCorreccion(v);
    if(cor){
      const anterior=cor.campo==='comunidad'?d.comunidad:d[cor.campo];
      if(cor.campo==='unidades'){if(cor.valor<1||cor.valor>100000)return reply(text('Indica una cantidad válida de casas o departamentos.'));d.unidades=cor.valor;delete d.unidades_inferidas;delete d.unidades_aproximadas;}
      else if(cor.campo==='email'){d.email=cor.valor.slice(0,254);d.email_preguntado=true;}
      else if(cor.campo==='direccion')setQuoteAddress(cor.valor);
      else if(cor.campo==='comuna')d.comuna=comunaExact(cor.valor)||cor.valor.slice(0,100);
      else if(cor.campo==='nombre'){d.nombre=cor.valor.slice(0,160);d.nombre_confirmado=true;}
      else if(cor.campo==='comunidad')setQuoteCommunity(cor.valor);
      d.campos_corregidos=[...new Set([...(d.campos_corregidos||[]),cor.campo])];
      d.correcciones=[...(d.correcciones||[]),{campo:cor.campo,anterior:anterior??null,nuevo:cor.valor}].slice(-10);
      return quoteNext();
    }
    // "Pero si ya te mandé eso": se revisan los mensajes anteriores antes de volver a preguntar.
    if(reclamoRepeticion(v)){
      const antes=JSON.stringify(d);
      for(const t of [d.comentario,...textosPrevios])if(t)quoteFacts(t);
      recoverQuoteAddress();
      if(JSON.stringify(d)!==antes)return quoteNext();
      const prev=d.last_prompt||text('¿Me lo puedes indicar nuevamente?');
      return reply({...prev,text:'Disculpa, no lo encuentro en tus mensajes. '+String(prev.text||'').replace(/^(?:¡Hola!|Hola(?:, [^.]+)?\.)\s*/,'')});
    }
  }
  if(natural&&step==='cot_comunidad_memoria'){
    const p=choice(v,[['mem_si','Sí, esa misma'],['mem_otra','Otra comunidad']])||(/^(?:si|sí|si esa|esa misma|la misma|correcto|si es esa)[.!]?$/.test(norm(v))?'mem_si':/^(?:no|otra|otra comunidad|es otra)[.!]?$/.test(norm(v))?'mem_otra':null);
    const clave=d.memoria_comunidad;delete d.memoria_comunidad;
    if(p==='mem_si'){const c=datosComunidad(memoria,clave);if(c){setQuoteCommunity(c.comunidad);d.memoria_usada=[...new Set([...(d.memoria_usada||[]),'comunidad'])];}return quoteNext();}
    if(p==='mem_otra')return quoteNext();
    // Respuesta libre (por ejemplo, el nombre de otra comunidad): se interpreta como respuesta a la comunidad.
    step='cot_comunidad';
  }
  if(natural&&step==='cot_corregir'){
    const m=v.match(/^(comunidad|condominio|direcci[oó]n|comuna|unidades|nombre|correo|email|servicio)\s*[:=]\s*(.+)$/i);
    if(!m)return reply(text('Escribe el dato y su nuevo valor. Ejemplo: comunidad: Los Almendros.'));
    const k=norm(m[1]),val=m[2].trim();
    if(k==='servicio'){const p=serviceIntent(val)||choice(val,SERVICES);if(!p)return reply(text('Indica el servicio correcto: cambio de administración, primera administración, auditoría, asesoría u otro.'));setService(p);}
    else if(k==='unidades'){const n=Number(val);if(!Number.isInteger(n)||n<1||n>100000){if(['no se','omitir'].includes(norm(val)))d.unidades=null;else return reply(text('Indica una cantidad válida o escribe “no sé”.'));}else d.unidades=n;}
    else if(k==='correo'||k==='email'){if(['no','omitir'].includes(norm(val)))d.email=null;else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val))return reply(text('Indica un correo válido.'));else d.email=val;}
    else if(k==='condominio'||k==='comunidad')setQuoteCommunity(val);
    else d[k]=val.slice(0,250);
    if(k==='nombre')d.nombre_confirmado=true;
    if(k==='direccion')d.direccion_preguntada=true;
    if(k==='correo'||k==='email')d.email_preguntado=true;
    return quoteNext();
  }
  if(natural&&['cot_servicio','cot_servicio_otro'].includes(step)){
    const choices=step==='cot_servicio_otro'?SERVICE_OTHER:SERVICE_PRIMARY;
    const explicit=choices.find(x=>norm(x[0])===norm(v)||norm(x[1])===norm(v))?.[0];
    if(explicit==='cot_mas')return go('cot_servicio_otro',menu('¿Cuál de estos servicios necesitas?',SERVICE_OTHER));
    const pick=explicit||serviceIntent(v)||choice(v,SERVICES);
    if(!pick){
      const previous=step==='cot_servicio'?serviceIntent(d.comentario):null;
      if(previous){setService(previous);d.nombre||=profileName||undefined;return quoteNext();}
      if(step==='cot_servicio')quoteFacts(v);
      // No repetir la misma pregunta: se explica qué falta, con los mismos botones.
      return reply(step==='cot_servicio_otro'?menu('Cuéntanos qué servicio necesitas.',SERVICE_OTHER):menu('Para seguir, elige el tipo de servicio: cambio de administración, primera administración u otros servicios.',SERVICE_PRIMARY));
    }
    setService(pick);d.nombre||=profileName||undefined;quoteFacts(v);return quoteNext();
  }
  if(natural&&step==='cot_nombre_confirmar'){
    const pending=quoteFacts(v,step);
    if(d.nombre_confirmado)return quoteNext();
    const answer=pending.join(', ');
    if(['nombre_si','si','si es mi nombre','correcto'].includes(norm(answer)))d.nombre_confirmado=true;
    else if(['nombre_otro','otro nombre','no'].includes(norm(v))){delete d.nombre;return go('cot_nombre',text('¿Cuál es el nombre y apellido del contacto?'));}
    else if(answer.length>=2&&answer.length<=160&&!/\d|@/.test(answer)){d.nombre=answer;d.nombre_confirmado=true;}
    else return reply(d.last_prompt);
    return quoteNext();
  }
  if(natural&&step==='cot_direccion'){
    const recovered=recoverQuoteAddress();
    const pending=quoteFacts(v,step);
    if(['direccion_no_se','no la se','no se','omitir'].includes(norm(v))){if(!d.direccion)d.direccion=null;d.direccion_preguntada=true;return quoteNext();}
    if(d.direccion&&(!pending.length||recovered||/^(?:ya (?:te |les )?la di|ya (?:te |les )?la dije|es la misma|la anterior|esa misma|la misma direccion)[.!]?$/i.test(norm(v))))return quoteNext();
    if(pending.length===1&&pending[0].length>=4&&pending[0].length<=250&&!/^(?:si|no|correcto|ok|gracias)$/i.test(norm(pending[0]))){setQuoteAddress(pending[0]);return quoteNext();}
    if(d.direccion)return quoteNext();
    return reply(text('Indica calle, número y comuna, o escribe “No la sé”.'));
  }
  if(natural&&['cot_nombre','cot_comunidad','cot_comuna','cot_unidades','cot_email','cot_comentario'].includes(step)){
    recoverQuoteAddress();
    const pending=quoteFacts(v,step);
    if(step==='cot_unidades'){
      const n=Number(v);
      if(['no se','no_se','omitir'].includes(norm(v)))d.unidades=null;
      else if(Number.isInteger(n)&&n>0&&n<=100000)d.unidades=n;
      else if(!Object.hasOwn(d,'unidades'))return quoteNext();
    }else if(step==='cot_email'){
      if(['no','omitir','email_no_tengo','no tengo correo'].includes(norm(v)))d.email=null;
      else if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))d.email=v;
      else if(!d.email_preguntado)return quoteNext();
      d.email_preguntado=true;
    }else if(step==='cot_comentario'){
      if(norm(v)!=='no')d.comentario=[d.comentario,v].filter(Boolean).join('\n').slice(0,1500);
    }else{
      const k={cot_nombre:'nombre',cot_comunidad:'comunidad',cot_comuna:'comuna'}[step];
      if(k==='comunidad'&&d.direccion&&['usar_direccion','usar direccion','no tiene nombre','sin nombre','no se','no tiene','es la direccion'].includes(norm(v))){
        setQuoteCommunity(d.direccion);d.comunidad_identificada_por_direccion=true;
      }else if(pending.length===1&&pending[0].length>=2&&!/^(?:si|no|ok|gracias|correcto|ya te lo dije|ya te la di)$/i.test(norm(pending[0]))){
        const val=pending[0];
        if(k==='comunidad'&&!d.comunidad&&!addressLike(val)&&!/@|\b\d{5,}\b/.test(val))setQuoteCommunity(val);
        if(k==='comuna'&&!d.comuna&&!/\d|@/.test(val))d.comuna=comunaExact(val)||val.slice(0,100);
        if(k==='nombre'&&!d.nombre_confirmado&&!/\d|@/.test(val)){d.nombre=val.slice(0,160);d.nombre_confirmado=true;}
      }
    }
    return quoteNext();
  }
  if(step==='cot_servicio') {
    const pick=choice(v,SERVICES);if(!pick)return reply(menu('¿Qué servicio necesitas?',SERVICES));
    d.servicio=pick;d.servicio_nombre=SERVICES.find(x=>x[0]===pick)[1];return go('cot_nombre',text('¿Cuál es tu nombre?'));
  }
  const quoteFields={cot_nombre:['nombre','cot_comunidad','¿Cómo se llama la comunidad o condominio?'],cot_comunidad:['comunidad','cot_comuna','¿En qué comuna está?'],cot_comuna:['comuna','cot_unidades','¿Cuántas unidades tiene aproximadamente? Puedes responder “No sé”.'],cot_email:['email','cot_comentario','¿Quieres agregar algún comentario? Puedes responder “No”.']};
  if(quoteFields[step]) {
    const [field,next,prompt]=quoteFields[step];
    if(field==='email'&&!['no','omitir'].includes(norm(v))&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))return reply(text('Indica un correo válido o responde “No”.'));
    d[field]=field==='email'&&['no','omitir'].includes(norm(v))?null:v;return go(next,text(prompt));
  }
  if(step==='cot_unidades') {
    const n=Number(v);if(!['no se','no sé','omitir'].includes(norm(v))&&(!Number.isInteger(n)||n<1||n>100000))return reply(text('Indica la cantidad aproximada o responde “No sé”.'));
    d.unidades=Number.isInteger(n)&&n>0?n:null;return go('cot_email',text('¿Quieres dejar un correo de contacto? Puedes responder “No”.'));
  }
  if(step==='cot_comentario'){d.comentario=norm(v)==='no'?'':v;return go('cot_confirmar',confirmation(d,motive));}
  if(step==='post_nombre'){d.nombre=v;return go('post_comuna',text('¿En qué comuna vives?'));}
  if(step==='post_comuna'){d.comuna=v.slice(0,120);if(natural&&d.area)return finishPost();return go('post_area',natural?postAreaPrompt():menu('¿En qué área te interesa trabajar?',AREAS));}
  if(step==='post_area') {
    if(natural){const pick=choice(v,AREAS);const area=pick?AREAS.find(x=>x[0]===pick)[1]:areaIntent(v)||v;if(v.length<2||v.length>120)return reply(postAreaPrompt());d.area=area.slice(0,120);return finishPost();}
    const pick=choice(v,AREAS);if(!pick)return reply(menu('¿En qué área te interesa trabajar?',AREAS));
    d.area=AREAS.find(x=>x[0]===pick)[1];result.state='cerrada';result.action='postulante';return go('fin',text(APPLICANT_REPLY));
  }
  if(step==='prov_empresa'){
    if(natural){
      supplierFacts(v);
      if(!d.empresa&&v.length>=2&&v.length<=200&&!/@|\b(?:gracias|correo|enviar|envi[oó]|perfecto|de acuerdo|ok|si|no)\b/i.test(v))d.empresa=v;
      if(!d.empresa&&/\b(?:gracias|enviar|envio|enviar[eé]|perfecto|de acuerdo|ok)\b/i.test(v)){d.descripcion=v;return handoff();}
      return supplierNext();
    }
    d.empresa=v.slice(0,200);if(d.servicio){result.state='cerrada';result.action='proveedor';return go('fin',text(PROVIDER_REPLY));}return go('prov_servicio',text('¿Qué servicio ofreces? Cuéntanos brevemente.'));
  }
  if(step==='prov_servicio'){
    if(natural){supplierFacts(v);if(!d.servicio&&v.length>=3&&!/^(?:ok|si|no|gracias|perfecto|de acuerdo)$/i.test(norm(v)))d.servicio=v.slice(0,1000);if(!d.servicio){d.descripcion=v;return handoff();}return supplierNext();}
    d.servicio=v.slice(0,1000);result.state='cerrada';result.action='proveedor';return go('fin',text(PROVIDER_REPLY));
  }
  if(step==='otro_nombre'){d.nombre=v;return go('otro_descripcion',text('Cuéntanos brevemente el motivo de tu contacto.'));}
  if(step==='otro_descripcion'){d.descripcion=v;return handoff();}
  return handoff();
}
export function withinWindow(lastIncoming, now = Date.now()) {
  const time=new Date(lastIncoming).getTime();return Number.isFinite(time)&&now>=time&&now-time<24*60*60*1000;
}
export function metaPayload(to, reply) {
  const choices=reply.choices||[];
  if(choices.length) {
    // Direct buttons when valid. Otherwise ordinary text preserves all choices and descriptions.
    // Never generate an interactive list, including for older queued replies.
    const titles=choices.map(x=>x.title.trim());
    const direct=choices.length<=3 && reply.text.length<=1024 &&
      choices.every(x=>!x.description&&x.title.trim().length>0&&x.title.length<=20) &&
      new Set(titles).size===titles.length;
    if(direct) return {messaging_product:'whatsapp',to,type:'interactive',interactive:{
      type:'button',body:{text:reply.text},action:{buttons:choices.map(x=>({type:'reply',reply:{id:x.id,title:x.title}}))}
    }};
    const lines=choices.map((x,i)=>String(i+1)+'. '+String(x.title).trim()+(x.description?' · '+x.description:''));
    const suffix='\n\n'+lines.join('\n')+'\n\nEscribe el número o el nombre de la opción.';
    return {messaging_product:'whatsapp',to,type:'text',text:{body:String(reply.text).slice(0,Math.max(0,4096-suffix.length))+suffix}};
  }
  return {messaging_product:'whatsapp',to,type:'text',text:{body:reply.text}};
}
