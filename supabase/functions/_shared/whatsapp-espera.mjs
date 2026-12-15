// Tiempo de respuesta al pasar a una persona. El horario es interno: al cliente no se
// le dicen las horas, solo si le responderán hoy o el próximo día hábil.
// Se puede ajustar con globalThis.WHATSAPP_HORARIO en la entrada publicada.
const HORARIO = { dias: [1, 2, 3, 4, 5], inicio: '08:30', fin: '18:00', zona: 'America/Santiago' };
const DIAS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const minutos = v => { const [h, m] = String(v).split(':').map(Number); return h * 60 + (m || 0); };

export function dentroDeHorario(fecha = new Date(), cfg = globalThis.WHATSAPP_HORARIO) {
  const h = { ...HORARIO, ...(cfg ?? {}) };
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: h.zona, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(fecha).map(x => [x.type, x.value]));
    const ahora = Number(p.hour) * 60 + Number(p.minute);
    return h.dias.includes(DIAS[p.weekday]) && ahora >= minutos(h.inicio) && ahora < minutos(h.fin);
  } catch { return true; }
}

const RESPONDE_HOY = 'una persona te responderá por este mismo chat en las próximas horas.';
const FUERA = 'Ahora estamos fuera de horario, así que te responderemos el próximo día hábil por este mismo chat.';

// Texto de traspaso a una persona (bot que deriva), con el tiempo estimado.
export function textoTraspaso(fecha = new Date()) {
  return dentroDeHorario(fecha)
    ? 'Gracias. Ya dejé tu mensaje al equipo de Coproactiva y ' + RESPONDE_HOY
    : 'Gracias. Ya dejé tu mensaje al equipo de Coproactiva. ' + FUERA + ' Si quieres, déjanos también tu correo.';
}

// Consulta que el bot no puede responder con información verificada: se deriva sin preguntar.
export function textoConsultaEquipo(fecha = new Date()) {
  return dentroDeHorario(fecha)
    ? 'Gracias por tu consulta. Un miembro de nuestro equipo se comunicará contigo por este mismo chat en las próximas horas.'
    : 'Gracias por tu consulta. Un miembro de nuestro equipo se comunicará contigo el próximo día hábil por este mismo chat. Si quieres, déjanos también tu correo.';
}

export const BOTONES_ESPERA = ['wa_continuar_atencion', 'wa_hablar_admin'];
const SALUDO = /^(?:hola|holi|buenas|buenos dias|buenas tardes|buenas noches|ok|oka|okay|ya|vale|gracias|muchas gracias|si|no|menu)[\s!.¡?¿]*$/;
const limpio = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

// Acuse para una conversación que ya espera a una persona y acaba de recibir el
// mensaje de "¡Hola nuevamente!". Devuelve null si no corresponde responder.
export function acuseEspera({ estado, entradas = [], ultimaSaliente = null, fecha = new Date() }) {
  if (!['derivada', 'atencion_humana'].includes(estado)) return null;
  const u = ultimaSaliente;
  if (!u || !u.es_bot || String(u.respuesta?.reentrada) !== 'true' || u.respuesta?.acuse) return null;
  const boton = entradas.some(x => BOTONES_ESPERA.includes(limpio(x?.contenido)));
  const textos = entradas.filter(x => x?.tipo === 'texto').map(x => String(x.contenido ?? '').trim())
    .filter(v => v && !BOTONES_ESPERA.includes(limpio(v)) && !SALUDO.test(limpio(v)));
  const hoy = dentroDeHorario(fecha);
  if (boton) return {
    tipo: 'boton', detalle: textos.join('\n') || null,
    text: 'Listo, ya avisé al equipo de Coproactiva. ' + (hoy
      ? 'Una persona te responderá por este mismo chat en las próximas horas. Si quieres, escribe aquí tu consulta para que quede anotada.'
      : FUERA + ' Si quieres, escribe aquí tu consulta y tu correo para que queden anotados.'),
  };
  const archivos = entradas.filter(x => ['documento', 'imagen', 'audio', 'video'].includes(x?.tipo));
  if (archivos.length) return {
    tipo: 'archivo', detalle: [...textos, ...archivos.map(x => '[Envió un archivo' + (x?.metadatos?.filename ? ': ' + String(x.metadatos.filename).slice(0, 80) : '') + ']')].join('\n'),
    text: (archivos.length > 1 ? 'Recibimos tus archivos, gracias. Los revisamos y te respondemos. ' : 'Recibimos tu archivo, gracias. Lo revisamos y te respondemos. ') + (hoy
      ? 'Una persona del equipo te responderá por este mismo chat en las próximas horas.'
      : FUERA),
  };
  if (textos.length) return {
    tipo: 'texto', detalle: textos.join('\n'),
    text: 'Gracias, ya dejé tu mensaje al equipo de Coproactiva. ' + (hoy
      ? 'Una persona te responderá por este mismo chat en las próximas horas.'
      : FUERA + ' Si quieres, déjanos también tu correo.'),
  };
  return null;
}
