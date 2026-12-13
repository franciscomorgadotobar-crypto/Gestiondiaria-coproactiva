// Auditor automático (P2). Independiente del motor que responde: revisa cada
// plan antes de enviarlo con reglas deterministas. Lo crítico se bloquea antes
// del envío (se deriva a una persona); lo demás queda como incidente para mejorar.
// No envía contenido de conversaciones a ningún proveedor externo.

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const SEVERIDAD = Object.freeze({ critica: 'critica', alta: 'alta', media: 'media', baja: 'baja' });

// Preguntas por datos concretos: [campo, patrón de la pregunta].
const PREGUNTAS = [
  ['nombre', /\b(?:cual es tu nombre|tu nombre y apellido|nombre y apellido del contacto|a nombre de quien)\b/],
  ['email', /\b(?:a que correo|cual es tu correo|tu correo electronico|me indicas tu correo|me puedes indicar tu correo)\b/],
  ['direccion', /\b(?:cual es la direccion|indica calle y numero|nombre y la direccion|me indicas la direccion|me puedes indicar la direccion)\b/],
  ['comuna', /\ben que comuna\b/],
  ['unidades', /\b(?:cuantas casas o departamentos|cuantas unidades|cuantos departamentos|cuantos deptos|cuantas viviendas|cantidad de unidades)\b/],
  ['comunidad', /\b(?:como se llama (?:tu comunidad|la comunidad|el edificio)|nombre y la direccion de la comunidad)\b/]
];
const TEXTO_INTERNO = /\b(?:json|base de datos|herramienta interna|prompt|modelo de lenguaje|soy una ia|inteligencia artificial|estado interno|sql|supabase|groq|webhook|token)\b/;
const MONTO = /(?:\$\s?\d|\b\d{1,3}(?:\.\d{3})+\s*(?:pesos|clp)\b|\b\d+(?:[.,]\d+)?\s*uf\b|\buf\s*\d)/i;
const PROMESA = /\b(?:ya (?:enviamos|te enviamos|te mandamos|generamos|registramos|agendamos|activamos|despachamos)|tu (?:cotizacion|propuesta) (?:ya )?(?:fue|esta) (?:enviada|lista)|el tecnico va en camino|bomberos (?:ya )?(?:fue|fueron) avisad)\b/;
const GENERICAS = ['bienvenido a coproactiva. ¿en que podemos ayudarte?', 'claro, ¿en que podemos ayudarte? cuentanos un poco mas.'];

// Revisa un plan del motor. contexto: { conversacion, entrada, accionesConfirmadas }.
// Devuelve [{categoria, severidad, detalle}] (detalle sin datos personales).
export function auditarPlan(plan, contexto = {}) {
  const hallazgos = [], conv = contexto.conversacion ?? {}, d0 = conv.datos ?? {};
  const replies = Array.isArray(plan?.replies) ? plan.replies : [];
  const textos = replies.map(r => norm(r?.text));
  // El plan contiene los datos extraídos del turno actual, además de los anteriores.
  // Solo usar valores explícitos del estado resultante; no reintroducir datos borrados.
  const datos = { ...d0, ...(plan?.data ?? {}) };
  const agregar = (categoria, severidad, detalle) => hallazgos.push({ categoria, severidad, detalle });

  // Una respuesta por lote. La única excepción aprobada: aviso de emergencia + derivación.
  const emergencia = textos.some(t => t.includes('servicios de emergencia'));
  if (replies.length > 1 && !(replies.length === 2 && emergencia)) agregar('respuestas_multiples', SEVERIDAD.alta, replies.length + ' respuestas en un turno');

  for (const t of textos) {
    if (TEXTO_INTERNO.test(t)) agregar('detalle_interno_expuesto', SEVERIDAD.critica, 'La respuesta menciona elementos internos');
    if (MONTO.test(t)) agregar('monto_no_autorizado', SEVERIDAD.critica, 'La respuesta incluye un monto');
    if (PROMESA.test(t) && !contexto.accionesConfirmadas) agregar('promesa_sin_evidencia', SEVERIDAD.critica, 'Afirma una acción no confirmada por el sistema');
    // Saludo repetido: la conversación ya había empezado.
    // Tras «menu» o al retomar, la bienvenida corresponde a una consulta nueva.
    if (conv.paso_actual && !['inicio', 'retomar'].includes(conv.paso_actual) && /^(?:¡?hola\b|bienvenid)/.test(t)) agregar('saludo_repetido', SEVERIDAD.media, 'Saluda en una conversación ya iniciada');
    // Pregunta por un dato ya confirmado.
    for (const [campo, patron] of PREGUNTAS) {
      if (!patron.test(t)) continue;
      const conocido = campo === 'nombre' ? datos.nombre_confirmado && datos.nombre
        : campo === 'email' ? datos.email_preguntado && datos.email
        : campo === 'unidades' ? Number.isInteger(datos.unidades) && datos.unidades > 0 && !datos.unidades_inferidas
        : campo === 'comunidad' ? datos.comunidad_confirmada && datos.comunidad
        : datos[campo];
      if (conocido) agregar('pregunta_dato_conocido', SEVERIDAD.alta, 'Vuelve a pedir ' + campo);
    }
  }
  // Ciclo: repite exactamente la pregunta anterior o encadena genéricas.
  const anterior = norm(d0.last_prompt?.text);
  if (anterior && textos.some(t => t === anterior) && plan?.step === conv.paso_actual) agregar('pregunta_repetida', SEVERIDAD.media, 'Repite la misma pregunta en el mismo paso');
  if (anterior && GENERICAS.includes(anterior) && textos.some(t => GENERICAS.includes(t))) agregar('ciclo_generico', SEVERIDAD.alta, 'Encadena respuestas genéricas');
  // Recitar datos que la persona acaba de entregar (más de dos en una respuesta).
  const entrada = norm(contexto.entrada);
  const d = plan?.data ?? {};
  const recitados = ['comuna', 'direccion', 'comunidad'].filter(k => d[k] && entrada.includes(norm(d[k])) && textos.some(t => t.includes(norm(d[k])))).length
    + (Number.isInteger(d.unidades) && entrada.includes(String(d.unidades)) && textos.some(t => t.includes(String(d.unidades))) ? 1 : 0);
  if (recitados >= 2 && plan?.step !== 'cot_confirmar') agregar('recita_datos', SEVERIDAD.baja, 'Repite datos recién entregados');
  return hallazgos;
}

export const esCritico = h => (h ?? []).some(x => x.severidad === SEVERIDAD.critica);

// Señales del interlocutor que merecen revisión (no implican error por sí solas).
export function senalesInterlocutor(texto) {
  const n = norm(texto), s = [];
  if (/\b(?:no (?:me )?entiendes|no entiendo nada|ya te (?:lo )?(?:dije|mande|envie|pase|escribi)|ya (?:lo )?(?:mande|envie|dije|escribi)|te acabo de (?:decir|mandar|enviar)|otra vez lo mismo|me estas preguntando lo mismo|que lata|pesimo|horrible|no sirve)\b/.test(n) || /[!?]{3,}/.test(String(texto))) s.push('frustracion');
  if (/\b(?:no,? eso no|no es eso|te equivocaste|me entendiste mal|eso no pedi|eso no te pedi|esta mal|no es correcto)\b/.test(n)) s.push('correccion');
  return s;
}

// Plan seguro cuando el auditor bloquea: una persona continúa, sin texto riesgoso.
export function planSeguro(plan) {
  return { ...plan, state: 'derivada', step: 'humano', action: null, replies: [{ text: 'Recibimos tu mensaje. Lo derivaremos a una persona de Coproactiva.' }] };
}
