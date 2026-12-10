import { createClient } from 'npm:@supabase/supabase-js@2';
import { ImapFlow } from 'npm:imapflow@2.0.6';
import PostalMime from 'npm:postal-mime@3.0.0';

const URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const USUARIO = Deno.env.get('SMTP_USUARIO') ?? 'contacto@coproactiva.cl';
const CLAVE = (Deno.env.get('SMTP_CLAVE') ?? '').replace(/\s+/g, '');

const ESPECIALIDADES: Array<[string, RegExp]> = [
  ['Ascensores', /\bascensor(?:es)?\b|\belevador(?:es)?\b/i],
  ['Gasfitería', /gasfiter|gasfiter[ií]a|cañer[ií]a|fuga(?:s)? de agua|sanitario/i],
  ['Electricidad', /electricidad|el[eé]ctric[oa]|luminaria|tablero el[eé]ctrico/i],
  ['Climatización', /climatizaci[oó]n|aire acondicionado|hvac|ventilaci[oó]n/i],
  ['Aseo y limpieza', /\baseo\b|limpieza|sanitizaci[oó]n|higienizaci[oó]n/i],
  ['Seguridad', /cctv|c[aá]mara(?:s)?|control de acceso|seguridad|port[oó]n|citofon/i],
  ['Protección contra incendios', /extintor|red h[uú]meda|incendio|detecci[oó]n de humo/i],
  ['Jardinería', /jardiner[ií]a|paisajismo|[aá]reas verdes|poda/i],
  ['Pintura', /\bpintura\b|pintado|revestimiento/i],
  ['Obras civiles', /obra(?:s)? civil|construcci[oó]n|remodelaci[oó]n|reparaci[oó]n estructural/i],
  ['Impermeabilización', /impermeabili|filtraci[oó]n|humedad/i],
  ['Techumbre', /techumbre|cubierta|techo/i],
  ['Control de plagas', /plaga(?:s)?|fumigaci[oó]n|desratizaci[oó]n|desinsectaci[oó]n/i],
  ['Piscinas', /piscina|tratamiento de agua/i],
  ['Bombas', /bomba(?:s)? de agua|sala de bombas|presurizaci[oó]n/i],
  ['Grupos electrógenos', /grupo(?:s)? electr[oó]geno|generador(?:es)?/i],
  ['Cerrajería', /cerrajer[ií]a|cerradura(?:s)?/i],
  ['Mallas de seguridad', /malla(?:s)? de seguridad|malla(?:s)? de protecci[oó]n/i],
  ['Asesoría legal', /abogad|asesor[ií]a legal|cobranza judicial/i],
  ['Auditoría y contabilidad', /auditor[ií]a|contabilidad|contador/i],
  ['Software', /software|plataforma|sistema de gesti[oó]n|saas/i],
  ['Aromatización', /aromatizaci[oó]n|desodorizaci[oó]n/i],
  ['Mantención general', /mantenci[oó]n general|multiservicio|mantenimiento de edificio/i]
];

const REGIONES = [
  'Arica y Parinacota','Tarapacá','Antofagasta','Atacama','Coquimbo','Valparaíso',
  'Metropolitana','O’Higgins',"O'Higgins",'Maule','Ñuble','Biobío','La Araucanía',
  'Los Ríos','Los Lagos','Aysén','Magallanes'
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-coproactiva-sync',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function responder(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json'
    }
  });
}

// Normalize JSON strings without damaging valid supplementary characters.
function textoSeguro(valor: string): string {
  return Array.from(valor.replace(/\u0000/g, '\uFFFD'), ch =>
    ch.length === 1 && /[\uD800-\uDFFF]/.test(ch) ? '\uFFFD' : ch
  ).join('');
}
function jsonSeguro<T>(valor: T): T {
  return JSON.parse(JSON.stringify(valor, (_k, v) =>
    typeof v === 'string' ? textoSeguro(v) : v
  ));
}
function detalleError(e: any): string {
  return textoSeguro(String(e?.message || e || 'Error desconocido')).slice(0, 300);
}
function unico<T>(valores: T[]) {
  return [...new Set(valores.filter(Boolean))];
}

function textoPlano(html = '') {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+\n/g, '\n')
    .replace(/\n\s+/g, '\n')
    .trim();
}

function segmento(s: string) {
  return String(s || 'sin-id')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120) || 'archivo';
}

function correoDe(direccion: any): { nombre: string | null; email: string | null } {
  if (!direccion) return { nombre: null, email: null };
  if (Array.isArray(direccion)) {
    const x = direccion.find((a: any) => a?.address) ?? direccion[0];
    return { nombre: x?.name || null, email: x?.address?.toLowerCase?.() || null };
  }
  if (direccion.address) return {
    nombre: direccion.name || null,
    email: direccion.address.toLowerCase?.() || null
  };
  return { nombre: null, email: null };
}

function emailsDe(lista: any) {
  if (!Array.isArray(lista)) return [];
  return unico(lista.flatMap((a: any) => {
    if (a?.address) return [String(a.address).toLowerCase()];
    if (Array.isArray(a?.group)) return a.group.map((g: any) => String(g.address || '').toLowerCase());
    return [];
  }).filter(Boolean));
}

function normalizarTelefono(v: string) {
  let n = v.replace(/[^\d+]/g, '');
  if (n.startsWith('0056')) n = '+' + n.slice(2);
  if (/^9\d{8}$/.test(n)) n = '+56' + n;
  if (/^56\d{9}$/.test(n)) n = '+' + n;
  return n;
}

function sitioDesdeRemitente(email: string | null, urls: string[]) {
  const bloqueados = /google\\.com|googleusercontent|facebook\\.com|instagram\\.com|linkedin\\.com|unsubscribe|wa\\.me|sendibm|hubspot|hs-sales-engage|mailchimp|mailchi|tinyurl|bit\\.ly/i;
  const limpios = urls.filter(x => !bloqueados.test(x));

  const dominio = email?.split('@')[1]?.toLowerCase() || '';
  const gratuito = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me)\\./i.test(dominio);
  if (dominio && !gratuito) {
    const delDominio = limpios.find(x => {
      try {
        const u = new URL(/^https?:/i.test(x) ? x : 'https://' + x);
        const h = u.hostname.replace(/^www\\./i, '').toLowerCase();
        return h === dominio || h.endsWith('.' + dominio) || dominio.endsWith('.' + h);
      } catch { return false; }
    });
    if (delDominio) return delDominio;
    return 'https://' + dominio;
  }
  return limpios[0] ?? null;
}

function extraer(texto: string, remitente: { nombre: string | null; email: string | null }) {
  const limpio = texto.replace(/\r/g, '');
  const lineas = limpio.split('\n').map(x => x.trim()).filter(Boolean);
  const emails = unico((limpio.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [])
    .map(x => x.toLowerCase())
    .filter(x => !x.endsWith('@coproactiva.cl')));

  const telefonos = unico((limpio.match(/(?:\+?56[\s().-]*)?(?:9[\s().-]*\d{4}[\s().-]*\d{4}|2[\s().-]*\d{4}[\s().-]*\d{4})/g) ?? [])
    .map(normalizarTelefono)
    .filter(x => x.length >= 9));

  const rut = limpio.match(/\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/)?.[0] ?? null;

  const urls = unico((limpio.match(/https?:\/\/[^\s<>()\]]+|www\.[^\s<>()\]]+/gi) ?? [])
    .map(x => x.replace(/[),.;]+$/g, ''))
    .filter(x => !/google\.com|googleusercontent|facebook\.com|instagram\.com|linkedin\.com|unsubscribe|wa\.me/i.test(x)));
  const sitio_web = urls[0] ?? null;

  const especialidades = ESPECIALIDADES.filter(([, re]) => re.test(limpio)).map(([n]) => n);

  const regiones = unico(REGIONES.filter(r => {
    const re = new RegExp(r.replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'i');
    return re.test(limpio);
  }).map(r => r === "O'Higgins" ? 'O’Higgins' : r));

  const direccion = lineas.find(l =>
    /\b(av(?:enida)?\.?|calle|camino|pasaje|ruta|oficina|local)\b/i.test(l)
    && /\d/.test(l)
    && l.length <= 180
  ) ?? null;

  const certificaciones = unico(lineas.filter(l =>
    /certificad|\biso\s*\d|registro\s+(?:sec|minvu|seremi)|acreditad/i.test(l)
    && l.length <= 200
  )).slice(0, 8);

  const condiciones = unico(lineas.filter(l =>
    /descuento|garant[ií]a|sin costo|visita t[eé]cnica|forma de pago|facilidades de pago|precio|cotizaci[oó]n|presupuesto/i.test(l)
    && l.length <= 220
  )).slice(0, 8);

  const palabras = unico([
    ...especialidades,
    ...(['condominio','edificio','comunidad','emergencia','preventiva','correctiva']
      .filter(k => limpio.toLowerCase().includes(k)))
  ]);

  const contactos: any[] = [];
  if (remitente.email) contactos.push({
    nombre: remitente.nombre,
    cargo: null,
    email: remitente.email,
    telefono: telefonos[0] ?? null,
    origen: 'correo'
  });
  for (const email of emails.slice(0, 8)) {
    if (email === remitente.email) continue;
    contactos.push({ nombre: null, cargo: null, email, telefono: null, origen: 'correo' });
  }

  return {
    rut,
    telefonos,
    emails,
    sitio_web,
    direccion,
    regiones,
    especialidades,
    palabras_clave: palabras,
    certificaciones,
    marcas: [],
    condiciones_comerciales: condiciones.join('\n') || null,
    contactos
  };
}

function unirContactos(actuales: any[], nuevos: any[]) {
  const mapa = new Map<string, any>();
  for (const c of [...(actuales ?? []), ...(nuevos ?? [])]) {
    if (!c) continue;
    const clave = String(c.email || c.telefono || c.nombre || '').toLowerCase().trim();
    if (!clave) continue;
    mapa.set(clave, { ...(mapa.get(clave) ?? {}), ...c });
  }
  return [...mapa.values()].slice(0, 30);
}

function fechaMasNueva(a: string | null, b: string | null) {
  if (!a) return b;
  if (!b) return a;
  return new Date(a) >= new Date(b) ? a : b;
}

function dominioCorporativo(email: string | null) {
  const e = String(email || '').trim().toLowerCase();
  const [local, dominio] = e.split('@');
  if (!local || !dominio) return null;
  if (/^(?:no-?reply|notifications?|mailer-daemon|postmaster|dmarc|support)$/i.test(local)) return null;
  if (/^(?:gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me)\./i.test(dominio)) return null;
  return dominio;
}

function empresaDesdeCorreo(asunto: string | null, email: string | null) {
  const a = String(asunto || '').trim();
  const m = a.match(/(?:presentaci[oó]n|propuesta|servicios|cotizaci[oó]n|presupuesto|oferta)\s+(?:de\s+)?([^|\u2013\u2014-]{2,55})/i);
  if (m?.[1]) {
    const candidata = m[1].trim().replace(/\s{2,}/g, ' ');
    if (candidata.length >= 2 && candidata.length <= 55) return candidata;
  }
  const dominio = dominioCorporativo(email);
  if (!dominio) return null;
  const base = dominio.replace(/^www\./,'').split('.')[0] || dominio;
  return base
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, s => s.toUpperCase())
    .trim();
}

function candidatoProveedorClaro(correo: any) {
  const datos = correo?.datos_extraidos || {};
  const especialidades = Array.isArray(datos.especialidades) ? datos.especialidades : [];
  const asunto = String(correo?.asunto || '');
  const email = String(correo?.remitente_email || '').toLowerCase();
  if (!dominioCorporativo(email)) return false;
  if (!especialidades.length) return false;
  // Las respuestas de clientes/prospectos pueden contener palabras como
  // "cotización" o rubros dentro del hilo; nunca las promovemos solas.
  if (/^\s*(?:re|fw|fwd)\s*:/i.test(asunto)) return false;
  if (!/(?:presentaci[oó]n|propuesta|servicios|cotizaci[oó]n|presupuesto|oferta comercial)/i.test(asunto)) return false;
  if (/(?:google|facebook|buffer|semrush|read ai|mail delivery|dmarc)/i.test(asunto + ' ' + email)) return false;
  return true;
}

async function promoverPendientes(admin: any) {
  const desde = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const [{ data: pendientes, error: ePendientes }, { data: proveedores, error: eProveedores }] = await Promise.all([
    admin.from('proveedor_correos')
      .select('id,gmail_message_id,gmail_thread_id,remitente_nombre,remitente_email,asunto,fecha_correo,datos_extraidos')
      .is('clasificacion', null)
      .gte('fecha_correo', desde)
      .order('fecha_correo', { ascending: false })
      .limit(80),
    admin.from('proveedores').select('*')
  ]);
  if (ePendientes) throw ePendientes;
  if (eProveedores) throw eProveedores;

  const lista = proveedores ?? [];
  let nuevos = 0;
  let vinculados = 0;

  for (const correo of pendientes ?? []) {
    const email = String(correo.remitente_email || '').trim().toLowerCase();
    if (!email) continue;

    let proveedor = lista.find((p: any) => {
      if (String(p.email || '').trim().toLowerCase() === email) return true;
      return (Array.isArray(p.contactos) ? p.contactos : [])
        .some((x: any) => String(x?.email || '').trim().toLowerCase() === email);
    });

    if (!proveedor && candidatoProveedorClaro(correo)) {
      const datos = correo.datos_extraidos || {};
      const empresa = empresaDesdeCorreo(correo.asunto, email);
      if (empresa) {
        const payload: any = {
          empresa,
          contacto_nombre: correo.remitente_nombre || null,
          email,
          telefono: Array.isArray(datos.telefonos) ? (datos.telefonos[0] || null) : null,
          sitio_web: datos.sitio_web || null,
          direccion: datos.direccion || null,
          rubro: Array.isArray(datos.especialidades) ? (datos.especialidades[0] || null) : null,
          servicios: Array.isArray(datos.especialidades) && datos.especialidades.length
            ? datos.especialidades.join(', ') : null,
          regiones: Array.isArray(datos.regiones) ? datos.regiones : [],
          especialidades: Array.isArray(datos.especialidades) ? datos.especialidades : [],
          palabras_clave: Array.isArray(datos.palabras_clave) ? datos.palabras_clave : [],
          contactos: Array.isArray(datos.contactos) ? datos.contactos : [],
          certificaciones: Array.isArray(datos.certificaciones) ? datos.certificaciones : [],
          marcas: Array.isArray(datos.marcas) ? datos.marcas : [],
          condiciones_comerciales: datos.condiciones_comerciales || null,
          estado: 'nuevo',
          origen: 'correo',
          gmail_thread_id: correo.gmail_thread_id || null,
          gmail_ultimo_mensaje_id: correo.gmail_message_id || null,
          gmail_asunto_ultimo: correo.asunto || null,
          gmail_ultima_sincronizacion: new Date().toISOString(),
          fecha_contacto: correo.fecha_correo || new Date().toISOString()
        };
        const creado = await admin.from('proveedores').insert(jsonSeguro(payload)).select('*').single();
        if (!creado.error && creado.data) {
          proveedor = creado.data;
          lista.push(proveedor);
          nuevos++;
        }
      }
    }

    if (!proveedor) continue;

    const datos = correo.datos_extraidos || {};
    const cambios: any = {
      fecha_contacto: fechaMasNueva(proveedor.fecha_contacto, correo.fecha_correo),
      gmail_ultimo_mensaje_id: correo.gmail_message_id || proveedor.gmail_ultimo_mensaje_id,
      gmail_asunto_ultimo: correo.asunto || proveedor.gmail_asunto_ultimo,
      gmail_ultima_sincronizacion: new Date().toISOString(),
      gmail_thread_id: proveedor.gmail_thread_id || correo.gmail_thread_id || null,
      contacto_nombre: proveedor.contacto_nombre || correo.remitente_nombre || null,
      telefono: proveedor.telefono || (Array.isArray(datos.telefonos) ? datos.telefonos[0] : null) || null,
      sitio_web: proveedor.sitio_web || datos.sitio_web || null,
      direccion: proveedor.direccion || datos.direccion || null,
      especialidades: unico([...(proveedor.especialidades ?? []), ...(datos.especialidades ?? [])]),
      palabras_clave: unico([...(proveedor.palabras_clave ?? []), ...(datos.palabras_clave ?? [])]),
      regiones: unico([...(proveedor.regiones ?? []), ...(datos.regiones ?? [])]),
      contactos: unirContactos(proveedor.contactos ?? [], datos.contactos ?? []),
      certificaciones: unico([...(proveedor.certificaciones ?? []), ...(datos.certificaciones ?? [])]),
      origen: 'correo'
    };
    if (!proveedor.rubro && datos.especialidades?.[0]) cambios.rubro = datos.especialidades[0];
    if (!proveedor.servicios && datos.especialidades?.length) cambios.servicios = datos.especialidades.join(', ');

    await admin.from('proveedores').update(jsonSeguro(cambios)).eq('id', proveedor.id);
    Object.assign(proveedor, cambios);

    const clasificado = await admin.from('proveedor_correos').update({
      clasificacion: 'proveedor',
      proveedor_id: proveedor.id,
      clasificado_en: new Date().toISOString()
    }).eq('id', correo.id);
    if (!clasificado.error) vinculados++;
  }

  const { count: porClasificar } = await admin.from('proveedor_correos')
    .select('id', { count: 'exact', head: true })
    .is('clasificacion', null)
    .gte('fecha_correo', desde);

  return { nuevos, vinculados, porClasificar: porClasificar ?? 0 };
}

function threadDecimal(threadHex: string) {
  const limpio = threadHex.trim().replace(/^0x/i, '');
  return BigInt('0x' + limpio).toString(10);
}

async function autorizadoManual(req: Request, admin: any) {
  const auth = req.headers.get('Authorization');
  if (!auth) return false;
  const usuario = createClient(URL, ANON, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await usuario.auth.getUser();
  if (!user) return false;
  const { data: perfil } = await admin.from('perfiles').select('rol,activo').eq('id', user.id).maybeSingle();
  return Boolean(perfil?.activo && ['superadmin','admin'].includes(perfil.rol));
}

async function abrirImap() {
  if (!CLAVE) throw new Error('SMTP_CLAVE no configurada');
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: USUARIO, pass: CLAVE },
    logger: false
  });
  await client.connect();
  const buzones = await client.list();
  const allMail = buzones.find((m: any) =>
    m.specialUse === '\\All' || m.specialUse?.has?.('\\All')
  ) ?? buzones.find((m: any) => /\[Gmail\]\/(All Mail|Todos|Todos los mensajes)/i.test(m.path));
  if (!allMail?.path) throw new Error('No se encontró la carpeta Todos de Gmail');
  const lock = await client.getMailboxLock(allMail.path);
  return { client, lock, mailbox: allMail.path };
}

async function procesarMensaje(admin: any, proveedor: any, msg: any, uidValidity: string) {
  if (!msg?.source) throw new Error('No se recibió el contenido del correo');

  const raw = msg.source instanceof Uint8Array ? msg.source : new Uint8Array(msg.source);
  const parsed: any = await PostalMime.parse(raw, {
    attachmentEncoding: 'arraybuffer',
    maxNestingDepth: 80,
    maxHeadersSize: 1048576
  });

  const remitente = correoDe(parsed.from);
  const texto = (parsed.text || textoPlano(parsed.html || '') || '').trim();
  const datos = extraer(texto, remitente);
  const rfcId = parsed.messageId ? textoSeguro(String(parsed.messageId)) : null;
  const gmailId = String(msg.emailId || rfcId || ('imap:' + uidValidity + ':' + msg.uid));

  let { data: ya, error: lookupError } = await admin.from('proveedor_correos')
    .select('id').eq('gmail_message_id', gmailId).maybeSingle();
  if (lookupError) throw lookupError;
  if (!ya && rfcId) {
    const previous = await admin.from('proveedor_correos').select('id').eq('rfc_message_id',rfcId).limit(1).maybeSingle();
    if (previous.error) throw previous.error;
    ya = previous.data;
  }

  // Metadata only: never upload MIME source or attachments to Supabase.
  const guardados = (parsed.attachments ?? []).filter((a: any) => !a.related && a.disposition !== 'inline')
    .map((a: any) => ({ filename: a.filename || 'adjunto', mime_type: a.mimeType || 'application/octet-stream', disponible_en: 'gmail' }));
  const storagePathEml = null;
  const adjuntosGuardados = 0;

  const fechaCorreo = parsed.date
    ? new Date(parsed.date).toISOString()
    : msg.internalDate
      ? new Date(msg.internalDate).toISOString()
      : new Date().toISOString();

  const cuerpo = texto.slice(0, 200000);
  const html = null; // Avoid persisting embedded inline attachments.
  const snippet = cuerpo.replace(/\s+/g, ' ').slice(0, 300);

  if (!ya) {
    const fila = {
      proveedor_id: proveedor?.id ?? null,
      clasificacion: proveedor?.id ? 'proveedor' : null,
      gmail_message_id: gmailId,
      gmail_thread_id: proveedor?.gmail_thread_id || (msg.threadId ? String(msg.threadId) : null),
      remitente_nombre: remitente.nombre,
      remitente_email: remitente.email,
      asunto: parsed.subject || msg.envelope?.subject || null,
      fecha_correo: fechaCorreo,
      snippet,
      cuerpo_texto: cuerpo || null,
      cuerpo_html: html,
      destinatarios: emailsDe(parsed.to),
      cc: emailsDe(parsed.cc),
      rfc_message_id: rfcId,
      storage_path_eml: storagePathEml,
      adjuntos: guardados,
      datos_extraidos: datos,
      procesado_en: new Date().toISOString()
    };
    const { error } = await admin.from('proveedor_correos').insert(jsonSeguro(fila));
    if (error) throw error;
  }

  if (!proveedor) return { nuevo: ya ? 0 : 1, actualizado: 0, adjuntos: 0 };

  const especialidades = unico([...(proveedor.especialidades ?? []), ...datos.especialidades]);
  const palabras = unico([...(proveedor.palabras_clave ?? []), ...datos.palabras_clave]);
  const regiones = unico([...(proveedor.regiones ?? []), ...datos.regiones]);
  const certificaciones = unico([...(proveedor.certificaciones ?? []), ...datos.certificaciones]);
  const marcas = unico([...(proveedor.marcas ?? []), ...datos.marcas]);
  const contactos = unirContactos(proveedor.contactos ?? [], datos.contactos);

  let condiciones = proveedor.condiciones_comerciales || '';
  if (datos.condiciones_comerciales && !condiciones.includes(datos.condiciones_comerciales)) {
    condiciones = [condiciones, datos.condiciones_comerciales].filter(Boolean).join('\n').slice(0, 5000);
  }

  const cambios: any = {
    rut: proveedor.rut || datos.rut,
    telefono: proveedor.telefono || datos.telefonos[0] || null,
    sitio_web: proveedor.sitio_web || datos.sitio_web,
    direccion: proveedor.direccion || datos.direccion,
    contacto_nombre: proveedor.contacto_nombre || remitente.nombre,
    contacto_cargo: proveedor.contacto_cargo || null,
    especialidades,
    palabras_clave: palabras,
    regiones,
    contactos,
    certificaciones,
    marcas,
    condiciones_comerciales: condiciones || null,
    gmail_ultimo_mensaje_id: gmailId,
    gmail_asunto_ultimo: parsed.subject || msg.envelope?.subject || null,
    gmail_ultima_sincronizacion: new Date().toISOString(),
    gmail_sync_error: null,
    fecha_contacto: fechaMasNueva(proveedor.fecha_contacto, fechaCorreo),
    origen: 'correo'
  };
  if (!proveedor.servicios && especialidades.length) cambios.servicios = especialidades.join(', ');

  const { error: errorProveedor } = await admin.from('proveedores').update(jsonSeguro(cambios)).eq('id', proveedor.id);
  if (errorProveedor) throw errorProveedor;
  Object.assign(proveedor, cambios);

  return { nuevo: ya ? 0 : 1, actualizado: 1, adjuntos: adjuntosGuardados };
}

async function sincronizarProveedor(admin: any, client: any, proveedor: any, uidValidity: string) {
  let uids: any = [];
  try {
    const decimal = threadDecimal(proveedor.gmail_thread_id);
    uids = await client.search({ threadId: decimal }, { uid: true }) || [];
  } catch (e) {
    const error = detalleError(e);
    await admin.from('proveedores').update({
      gmail_ultima_sincronizacion: new Date().toISOString(),
      gmail_sync_error: error
    }).eq('id', proveedor.id);
    return { correos: 0, adjuntos: 0, error };
  }

  if (!Array.isArray(uids) || !uids.length) {
    await admin.from('proveedores').update({
      gmail_ultima_sincronizacion: new Date().toISOString(),
      gmail_sync_error: 'No se encontró el hilo en Gmail'
    }).eq('id', proveedor.id);
    return { correos: 0, adjuntos: 0, error: 'No se encontró el hilo en Gmail' };
  }

  const mensajes = await client.fetchAll(uids, {
    source: true,
    envelope: true,
    internalDate: true,
    emailId: true,
    threadId: true
  }, { uid: true });

  let correos = 0;
  let adjuntos = 0;
  for (const msg of mensajes) {
    const r = await procesarMensaje(admin, proveedor, msg, uidValidity);
    correos += r.nuevo;
    adjuntos += r.adjuntos;
  }

  await admin.from('proveedores').update({
    gmail_ultima_sincronizacion: new Date().toISOString(),
    gmail_sync_error: null
  }).eq('id', proveedor.id);

  return { correos, adjuntos, error: null };
}

async function sincronizarRecientes(admin: any, client: any, _proveedores: any[], uidValidity: string) {
  // Every new inbound email is staged for manual classification, not guessed.
  const { data: cursor, error: cursorError } = await admin.from('proveedor_sync_estado').select('correo_cursor_uid,correo_uid_validity').eq('clave','gmail_proveedores').single();
  if (cursorError) throw cursorError;
  const last = cursor?.correo_uid_validity === uidValidity ? Number(cursor.correo_cursor_uid || 0) : 0;
  const search = last ? { uid: String(last+1)+':*', not: { from: USUARIO } } : { gmraw: 'newer_than:7d -from:' + USUARIO };
  const found: any = await client.search(search,{uid:true}) || [];
  const uids = (Array.isArray(found) ? found : []).filter((uid:number)=>uid>last).sort((a:number,b:number)=>a-b).slice(0,100);
  if (!uids.length) return { correos: 0, adjuntos: 0, proveedores: 0, errores: [], pendientes: false };
  const metas = await client.fetchAll(uids, { envelope: true, emailId: true }, { uid: true });
  const ids = metas.map((m: any) => String(m.emailId || '')).filter(Boolean);
  const known = new Set();
  for (let i=0; i<ids.length; i+=100) {
    const { data, error } = await admin.from('proveedor_correos').select('gmail_message_id').in('gmail_message_id',ids.slice(i,i+100));
    if (error) throw error;
    for (const row of data ?? []) known.add(row.gmail_message_id);
  }
  const pending=metas.filter((m: any)=>!m.emailId || !known.has(String(m.emailId))).map((m:any)=>m.uid).slice(0,40);
  if (!pending.length) {
    const fetched = new Set(metas.map((m:any)=>m.uid));
    let advanced=last;
    for (const uid of uids) { if (!fetched.has(uid)) break; advanced=uid; }
    const {error}=await admin.from('proveedor_sync_estado').update({correo_cursor_uid:advanced,correo_uid_validity:uidValidity}).eq('clave','gmail_proveedores');
    if(error) throw error;
    return { correos: 0, adjuntos: 0, proveedores: 0, errores: [], pendientes: advanced < uids.at(-1)! || found.length > uids.length };
  }
  const messages=await client.fetchAll(pending,{source:true,envelope:true,internalDate:true,threadId:true,emailId:true},{uid:true});
  let correos=0;
  const processed = new Set<number>(metas.filter((m:any)=>m.emailId&&known.has(String(m.emailId))).map((m:any)=>m.uid));
  const errores: {uid:number,error:string}[] = [];
  for (const msg of messages) {
    try {
      correos += (await procesarMensaje(admin,null,msg,uidValidity)).nuevo;
      processed.add(msg.uid);
    } catch(e) {
      errores.push({uid:msg.uid,error:detalleError(e)});
      console.error('Correo pendiente de reintento', msg.uid, (e as any)?.code || 'ERROR');
    }
  }
  let advanced=last;
  for (const uid of uids) {if (!processed.has(uid))break;advanced=uid;}
  const {error:advanceError}=await admin.from('proveedor_sync_estado').update({correo_cursor_uid:advanced,correo_uid_validity:uidValidity}).eq('clave','gmail_proveedores');
  if(advanceError)throw advanceError;
  return { correos, adjuntos: 0, proveedores: 0, errores, pendientes: advanced < uids.at(-1)! || found.length > uids.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') return responder({ error: 'Método no permitido' }, 405);

  const admin = createClient(URL, SERVICE, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  let cuerpo: any = {};
  try { cuerpo = await req.json(); } catch {}

  const origen = String(cuerpo.origen || 'manual');
  const manual = await autorizadoManual(req, admin);

  const { data: estado } = await admin.from('proveedor_sync_estado')
    .select('*').eq('clave', 'gmail_proveedores').maybeSingle();

  let cronAutorizado = false;
  if (origen === 'cron') {
    const token = req.headers.get('X-Coproactiva-Sync') || '';
    if (token && estado?.token_hash) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
      const hash = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, '0')).join('');
      cronAutorizado = hash === estado.token_hash;
    }
  }
  if (!manual && !cronAutorizado) return responder({ error: 'Sin permiso' }, 403);

  const ahora = Date.now();
  if (estado?.en_ejecucion_desde && ahora - new Date(estado.en_ejecucion_desde).getTime() < 3 * 60 * 1000) {
    return responder({ ok: true, omitida: true, motivo: 'Ya hay una sincronización en curso' }, 202);
  }

  const { count: pendientesGlobal } = await admin.from('proveedores')
    .select('id', { count: 'exact', head: true })
    .not('gmail_thread_id', 'is', null)
    .is('gmail_ultima_sincronizacion', null);

  if (!manual && (pendientesGlobal ?? 0) === 0
      && estado?.ultimo_exito && !estado?.ultimo_error
      && ahora - new Date(estado.ultimo_exito).getTime() < 20 * 60 * 60 * 1000) {
    return responder({ ok: true, omitida: true, motivo: 'La sincronización diaria ya se ejecutó' });
  }

  const inicio = new Date().toISOString();
  const {data:claimed,error:claimError}=await admin.rpc('proveedor_correo_sync_claim');
  if(claimError)return responder({error:'No se pudo reservar la sincronización'},500);
  if(!claimed)return responder({ok:true,omitida:true,motivo:'Ya hay una sincronización en curso'},202);

  let imap: any = null;
  try {
    imap = await abrirImap();
    const uidValidity = String((imap.client.mailbox as any)?.uidValidity ?? '0');

    const limite = Math.max(1, Math.min(6, Number(cuerpo.limite_backfill ?? 6)));
    const { data: pendientes, error: ePendientes } = await admin.from('proveedores')
      .select('*')
      .not('gmail_thread_id', 'is', null)
      .is('gmail_ultima_sincronizacion', null)
      .order('fecha_contacto', { ascending: false, nullsFirst: false })
      .limit(limite);
    if (ePendientes) throw ePendientes;

    let correos = 0;
    let adjuntos = 0;
    let actualizados = 0;
    const errores: any[] = [];

    for (const p of pendientes ?? []) {
      const r = await sincronizarProveedor(admin, imap.client, p, uidValidity);
      correos += r.correos;
      adjuntos += r.adjuntos;
      if (!r.error) actualizados++;
      else errores.push({ proveedor: p.empresa, error: r.error });
    }

    const recientes = cuerpo.solo_backfill
      ? { correos: 0, adjuntos: 0, proveedores: 0, errores: [], pendientes: false }
      : await (async () => {
          const { data: todos } = await admin.from('proveedores').select('*').eq('origen', 'correo');
          return sincronizarRecientes(admin, imap.client, todos ?? [], uidValidity);
        })();
    correos += recientes.correos;
    adjuntos += recientes.adjuntos;
    actualizados += recientes.proveedores;
    errores.push(...recientes.errores);

    imap.lock.release();
    await imap.client.logout();
    imap = null;

    // Vincula automáticamente remitentes ya conocidos y crea solo candidatos
    // de proveedor con señal fuerte (correo corporativo + asunto comercial +
    // especialidad reconocible). El resto permanece visible en "Correos".
    const promocion = cuerpo.solo_backfill
      ? { nuevos: 0, vinculados: 0, porClasificar: 0 }
      : await promoverPendientes(admin);

    const { count: faltan } = await admin.from('proveedores')
      .select('id', { count: 'exact', head: true })
      .not('gmail_thread_id', 'is', null)
      .is('gmail_ultima_sincronizacion', null);

    if ((faltan ?? 0) === 0 && !recientes.pendientes && !errores.length) {
      await admin.rpc('programar_sync_proveedores_gmail', { p_modo: 'diario' });
    }

    const fin = new Date().toISOString();
    const {error: estadoError} = await admin.from('proveedor_sync_estado').update({
      ...(errores.length || recientes.pendientes ? {} : { ultimo_exito: fin }),
      ultimo_error: errores.length ? 'Hay correos pendientes de reintento (' + errores.length + ').' : recientes.pendientes ? 'Quedan correos por sincronizar.' : null,
      en_ejecucion_desde: null,
      correos_procesados: (estado?.correos_procesados ?? 0) + correos,
      proveedores_actualizados: (estado?.proveedores_actualizados ?? 0) + actualizados,
      editado_en: fin
    }).eq('clave', 'gmail_proveedores');

    if (estadoError) throw estadoError;
    return responder({
      ok: true,
      pendientes: recientes.pendientes || errores.length > 0,
      buzon: USUARIO,
      backfill_revisados: (pendientes ?? []).length,
      faltan_backfill: faltan ?? 0,
      correos_nuevos: correos,
      adjuntos_guardados: adjuntos,
      proveedores_actualizados: actualizados,
      proveedores_nuevos_automaticos: promocion.nuevos,
      correos_vinculados_automaticos: promocion.vinculados,
      correos_por_clasificar: promocion.porClasificar,
      errores
    });
  } catch (e) {
    try {
      imap?.lock?.release?.();
      await imap?.client?.logout?.();
    } catch {}
    const error = detalleError(e);
    await admin.from('proveedor_sync_estado').update({
      ultimo_error: error,
      en_ejecucion_desde: null,
      editado_en: new Date().toISOString()
    }).eq('clave', 'gmail_proveedores');
    console.error('Sincronización Gmail proveedores', e);
    return responder({ ok: false, error }, 500);
  }
});

