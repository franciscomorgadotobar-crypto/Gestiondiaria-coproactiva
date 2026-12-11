// Memoria estructurada por contacto (P0 del agente de WhatsApp).
//
// La identidad es el número (whatsapp_contacts, unificado en #178); el nombre es
// un atributo. Cada dato guarda valor, estado, fuente, mensaje, fecha y versión.
//   ámbito "contacto":   nombre, correo y rol de la persona.
//   ámbito "comunidad":  nombre, dirección, comuna y unidades, por comunidad.
// Nunca se mezclan comunidades: los datos de una comunidad solo se reutilizan
// cuando la persona confirma que habla de esa misma comunidad.
//
// Estados: confirmado (lo dijo o confirmó la persona), inferido (deducido, por
// ejemplo "3 torres de 40" o el nombre del perfil), corregido (reemplazado por
// una corrección explícita). Un dato inferido no habilita acciones
// irreversibles. Este módulo es puro: no accede a la base de datos.

export const MEMORIA_VERSION = 1;
const MAX_HISTORIAL = 40;
const MAX_COMUNIDADES = 10;
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function claveComunidad(nombre) {
  return norm(nombre).replace(/^(?:el |la )?(?:edificio|condominio|comunidad|residencial)\s+/, '').replace(/[^a-z0-9 ]/g, '').trim().slice(0, 80);
}

export function memoriaVacia() {
  return { version: MEMORIA_VERSION, contacto: {}, comunidades: {}, historial: [] };
}

export function memoriaValida(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return memoriaVacia();
  return {
    version: MEMORIA_VERSION,
    contacto: m.contacto && typeof m.contacto === 'object' ? { ...m.contacto } : {},
    comunidades: m.comunidades && typeof m.comunidades === 'object' ? structuredClone(m.comunidades) : {},
    historial: Array.isArray(m.historial) ? m.historial.slice(-MAX_HISTORIAL) : []
  };
}

// Datos de una cotización en curso (conversation.datos) convertidos en hechos.
export function hechosCotizacion(d) {
  const h = [];
  if (!d || typeof d !== 'object') return h;
  if (d.nombre && d.nombre_confirmado) h.push({ ambito: 'contacto', campo: 'nombre', valor: String(d.nombre), estado: 'confirmado' });
  if (d.email) h.push({ ambito: 'contacto', campo: 'email', valor: String(d.email), estado: 'confirmado' });
  if (d.rol) h.push({ ambito: 'contacto', campo: 'rol', valor: String(d.rol), estado: 'inferido' });
  const clave = d.comunidad ? claveComunidad(d.comunidad) : '';
  if (clave) {
    const c = campo => ({ ambito: 'comunidad', comunidad: clave, campo });
    h.push({ ...c('nombre'), valor: String(d.comunidad), estado: d.comunidad_confirmada ? 'confirmado' : 'inferido' });
    if (d.direccion) h.push({ ...c('direccion'), valor: String(d.direccion), estado: 'confirmado' });
    if (d.comuna) h.push({ ...c('comuna'), valor: String(d.comuna), estado: 'confirmado' });
    if (Number.isInteger(d.unidades) && d.unidades > 0) h.push({ ...c('unidades'), valor: d.unidades, estado: d.unidades_inferidas || d.unidades_aproximadas ? 'inferido' : 'confirmado' });
  }
  return h;
}

// Aplica hechos a la memoria. Devuelve { memoria, cambios } sin mutar la entrada.
// Un dato confirmado no se degrada a inferido. Un valor distinto reemplaza al
// anterior y queda auditado en el historial (y en cambios, para la tabla).
export function aplicarHechos(memoria, hechos, fuente = {}) {
  const m = memoriaValida(memoria), cambios = [];
  const fecha = fuente.fecha || new Date().toISOString();
  for (const h of hechos ?? []) {
    if (!h || !h.campo || h.valor === undefined || h.valor === null || h.valor === '') continue;
    let destino;
    if (h.ambito === 'comunidad') {
      if (!h.comunidad) continue;
      if (!m.comunidades[h.comunidad]) {
        if (Object.keys(m.comunidades).length >= MAX_COMUNIDADES) continue;
        m.comunidades[h.comunidad] = {};
      }
      destino = m.comunidades[h.comunidad];
    } else destino = m.contacto;
    const previo = destino[h.campo];
    const igual = previo && norm(previo.valor) === norm(h.valor);
    if (igual && (previo.estado === 'confirmado' || previo.estado === 'corregido' || h.estado === 'inferido')) continue;
    const estado = !previo || igual ? h.estado : (h.correccion ? 'corregido' : h.estado);
    destino[h.campo] = { valor: h.valor, estado, fuente: fuente.fuente || 'whatsapp', mensaje_id: fuente.mensaje_id || null, conversacion_id: fuente.conversacion_id || null, fecha, version: (previo?.version || 0) + 1 };
    const cambio = { ambito: h.ambito === 'comunidad' ? 'comunidad' : 'contacto', comunidad: h.comunidad || null, campo: h.campo, anterior: previo?.valor ?? null, nuevo: h.valor, estado, mensaje_id: fuente.mensaje_id || null, fecha };
    cambios.push(cambio);
    if (previo && !igual) m.historial.push(cambio);
  }
  m.historial = m.historial.slice(-MAX_HISTORIAL);
  return { memoria: m, cambios };
}

const vigente = x => x && (x.estado === 'confirmado' || x.estado === 'corregido');

// Datos de la persona que pueden reutilizarse en una nueva cotización.
export function datosContacto(memoria) {
  const m = memoriaValida(memoria), out = {};
  if (vigente(m.contacto.nombre)) out.nombre = String(m.contacto.nombre.valor);
  if (vigente(m.contacto.email)) out.email = String(m.contacto.email.valor);
  if (m.contacto.rol) out.rol = String(m.contacto.rol.valor);
  return out;
}

export function comunidadesConocidas(memoria) {
  const m = memoriaValida(memoria);
  return Object.entries(m.comunidades).filter(([, c]) => c.nombre?.valor).map(([clave, c]) => ({ clave, nombre: String(c.nombre.valor) }));
}

// Datos de UNA comunidad, solo los vigentes (los inferidos se vuelven a validar).
export function datosComunidad(memoria, clave) {
  const c = memoriaValida(memoria).comunidades[clave];
  if (!c) return null;
  const out = { comunidad: String(c.nombre?.valor ?? '') };
  if (vigente(c.direccion)) out.direccion = String(c.direccion.valor);
  if (vigente(c.comuna)) out.comuna = String(c.comuna.valor);
  if (vigente(c.unidades) && Number.isInteger(Number(c.unidades.valor))) out.unidades = Number(c.unidades.valor);
  return out.comunidad ? out : null;
}

// ---------------------------------------------------------------------------
// Correcciones explícitas dentro de la conversación.
// "Son 84, no 80" · "no son 80, son 84" · "me equivoqué, son 84 deptos"
// "corrijo: la dirección es Los Aromos 245" · "el correo correcto es x@y.cl"
// Devuelve { campo, valor } o null. No interpreta negaciones de intención.
const NUM_UNIDADES = '(\\d{1,5})(?:\\s*(?:unidades|casas|departamentos|deptos?|dptos?|depas?))?';
export function detectarCorreccion(texto) {
  const raw = String(texto ?? '').trim();
  const n = norm(raw).replace(/[¿?¡!]+/g, '');
  if (!n || n.length > 300) return null;
  let m = n.match(new RegExp('^(?:no,?\\s+)?(?:son|eran|tiene|tenemos|somos)\\s+' + NUM_UNIDADES + ',?\\s+no\\s+(\\d{1,5})\\b'));
  if (m && m[1] !== m[2]) return { campo: 'unidades', valor: Number(m[1]) };
  m = n.match(new RegExp('^no\\s+(?:son|eran|tiene)\\s+(\\d{1,5})(?:\\s*\\w+)?,?\\s+(?:son|sino|tiene)\\s+' + NUM_UNIDADES + '\\b'));
  if (m && m[1] !== m[2]) return { campo: 'unidades', valor: Number(m[2]) };
  const correctivo = /^(?:perdon|perdona|disculpa|ups|me equivoque|error|corrijo|correccion|en realidad|mejor dicho|no,)\b[,:]?\s*/;
  // También cuenta una afirmación directa del dato: "la comuna es Buin", "mi correo es ...".
  const directo = /^(?:la |el |mi )?(?:comuna|direccion|correo|mail|email|nombre)(?:\s+correct[oa])?\s+es\b/.test(n);
  if (!correctivo.test(n) && !directo && !/\b(?:correcto|correcta|bien escrito)\s+es\b/.test(n)) return null;
  const resto = n.replace(correctivo, '');
  m = resto.match(new RegExp('^(?:son|eran|tiene|tenemos|somos)\\s+' + NUM_UNIDADES + '\\s*$'));
  if (m) return { campo: 'unidades', valor: Number(m[1]) };
  const email = raw.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  if (email && /\b(?:correo|mail|email|e-mail)\b/.test(n)) return { campo: 'email', valor: email[0] };
  const dir = raw.match(/\bdirecci[oó]n(?:\s+correcta)?\s+es\s+(.{4,180})$/i);
  if (dir) return { campo: 'direccion', valor: dir[1].trim().replace(/[.;]+$/, '') };
  const comuna = raw.match(/\bcomuna(?:\s+correcta)?\s+es\s+([\p{L} ]{3,60})$/iu);
  if (comuna) return { campo: 'comuna', valor: comuna[1].trim() };
  const nombre = raw.match(/\b(?:mi nombre|el nombre)(?:\s+correcto)?\s+es\s+([\p{L}' -]{2,100})$/iu);
  if (nombre) return { campo: 'nombre', valor: nombre[1].trim() };
  const com = raw.match(/\b(?:el edificio|el condominio|la comunidad)(?:\s+se llama|\s+es)\s+(.{2,120})$/i);
  if (com) return { campo: 'comunidad', valor: com[1].trim().replace(/[.;]+$/, '') };
  return null;
}

// "Pero si ya te mandé eso", "ya te lo dije", "ya les di la dirección".
export function reclamoRepeticion(texto) {
  const n = norm(texto).replace(/[¿?¡!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (n.length > 160) return false;
  return /\b(?:ya|antes)\s+(?:te|les|se los?|se las?|lo|la|los|las)?\s*(?:lo |la |los |las )?(?:dije|di|mande|envie|escribi|conte|indique|pase|entregue|respondi)\b/.test(n)
    || /\b(?:te|les) (?:lo |la )?acabo de (?:decir|dar|mandar|enviar|escribir)\b/.test(n)
    || /\b(?:lo|la|eso) (?:dije|puse|escribi|mande) (?:antes|arriba)\b/.test(n);
}
