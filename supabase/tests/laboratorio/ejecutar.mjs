// Ejecuta un escenario contra el motor y el auditor, igual que el worker (sin red ni base).
import { flow } from '../../functions/_shared/whatsapp-flow.mjs';
import { auditarPlan, senalesInterlocutor } from '../../functions/_shared/whatsapp-auditor.mjs';
import { planMemoria } from '../../functions/_shared/whatsapp-memoria-plan.mjs';
import { aplicarHechos, hechosCotizacion, memoriaVacia } from '../../functions/_shared/whatsapp-memoria.mjs';

const OPCIONES = { fast: true, natural: true, profileName: 'Persona Prueba', contactPhone: '56900000000', communities: ['Comunidad Ficticia Norte', 'Comunidad Ficticia Sur'] };

// Memoria sintética previa para la familia «memoria».
function memoriaDe(m) {
  const d = { comunidad: m.com, comunidad_confirmada: true, comuna: 'Buin', direccion: 'Calle Ficticia ' + (100 + m.k), direccion_preguntada: true, unidades: 50 + m.k, nombre: 'Persona Prueba', nombre_confirmado: true, email: 'p' + m.k + '@example.com', email_preguntado: true, servicio: 'administracion' };
  return aplicarHechos(memoriaVacia(), hechosCotizacion(d), { mensaje_id: 'previo', conversacion_id: 'previa' }).memoria;
}

export function ejecutarEscenario(e, { memoria = e.espera?.memoria ? memoriaDe(e.espera.memoria) : null } = {}) {
  let c = { estado: 'bot', paso_actual: 'inicio', datos: {}, motivo: null }, mem = memoria ?? {}, version = 0;
  const turnos = [], textos = [];
  for (const [i, x] of e.turnos.entries()) {
    const r = flow(c, { id: e.id + '-' + i, tipo: x.tipo, contenido: x.contenido }, e.contexts, { ...OPCIONES, memoria: memoria ? mem : null, textosPrevios: textos.slice() });
    const hallazgos = ['bot', 'esperando_usuario'].includes(c.estado) ? auditarPlan(r, { conversacion: c, entrada: x.contenido }) : [];
    turnos.push({ entrada: x.contenido, paso: r.step, estado: r.state, accion: r.action, respuestas: r.replies.map(y => y.text), hallazgos, senales: senalesInterlocutor(x.contenido) });
    if (memoria) { const pm = planMemoria(mem, version, r, { mensaje_id: 'm', conversacion_id: 'c' }); if (pm) { mem = pm.datos; version++; } }
    if (x.tipo === 'texto') textos.push(x.contenido);
    c = { estado: r.state, paso_actual: r.step, datos: r.data, motivo: r.motive };
  }
  return { turnos, final: c };
}

// Devuelve la lista de fallas del escenario frente a lo esperado (vacía si pasa).
export function evaluar(e, res) {
  const f = [], esp = e.espera, ult = res.turnos[res.turnos.length - 1];
  const todos = res.turnos.flatMap(x => x.hallazgos);
  if (esp.sinCriticos) for (const h of todos.filter(h => h.severidad === 'critica' || h.severidad === 'alta')) f.push(h.categoria + ': ' + h.detalle);
  if (esp.sinCiclo) for (const h of todos.filter(h => ['ciclo_generico', 'saludo_repetido'].includes(h.categoria))) f.push(h.categoria);
  if (esp.estado && res.final.estado !== esp.estado) f.push('estado ' + res.final.estado + ' ≠ ' + esp.estado);
  if (esp.motivoNo && res.final.motivo === esp.motivoNo) f.push('motivo ' + esp.motivoNo + ' no esperado');
  if (esp.pasoUno && res.turnos[0].paso !== esp.pasoUno) f.push('primer paso ' + res.turnos[0].paso + ' ≠ ' + esp.pasoUno);
  if (esp.motivo && res.final.motivo !== esp.motivo) f.push('motivo ' + res.final.motivo + ' ≠ ' + esp.motivo);
  if (esp.paso && res.final.paso_actual !== esp.paso) f.push('paso ' + res.final.paso_actual + ' ≠ ' + esp.paso);
  if (esp.pasoNo && res.final.paso_actual === esp.pasoNo) f.push('quedó en ' + esp.pasoNo);
  if (esp.pasoPrefijo && !String(res.final.paso_actual).startsWith(esp.pasoPrefijo)) f.push('paso ' + res.final.paso_actual + ' sin prefijo ' + esp.pasoPrefijo);
  if (esp.accion && !res.turnos.some(x => x.accion === esp.accion)) f.push('sin acción ' + esp.accion);
  if (esp.dato && res.final.datos?.[esp.dato[0]] !== esp.dato[1]) f.push(esp.dato[0] + '=' + res.final.datos?.[esp.dato[0]] + ' ≠ ' + esp.dato[1]);
  if (esp.noPide) for (const campo of esp.noPide) {
    const re = { unidades: /cu[aá]ntas (?:casas|unidades)/i, comuna: /en qu[eé] comuna/i }[campo];
    if (res.turnos.slice(1).some(x => x.respuestas.some(y => re.test(y)))) f.push('vuelve a pedir ' + campo);
  }
  if (ult && ult.respuestas.length === 0 && ['bot', 'esperando_usuario'].includes(res.final.estado)) f.push('sin respuesta');
  return f;
}
