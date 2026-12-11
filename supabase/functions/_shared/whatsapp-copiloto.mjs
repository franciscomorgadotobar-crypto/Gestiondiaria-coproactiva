// Modo copiloto: mientras una persona atiende, el agente no responde, pero
// extrae datos de los mensajes del cliente para dejar listo el trabajo interno.
// Todo lo extraído queda "inferido" salvo el correo escrito por la persona.
import { comunaEnFrase, direccionEnFrase } from './whatsapp-flow.mjs';
import { expandirAbreviaciones } from './whatsapp-ai.mjs';
import { aplicarHechos, claveComunidad } from './whatsapp-memoria.mjs';

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function extraerHechosLibres(texto) {
  const raw = String(texto ?? '').slice(0, 3500), hechos = [];
  if (!raw.trim()) return hechos;
  const email = raw.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  if (email) hechos.push({ ambito: 'contacto', campo: 'email', valor: email[0].slice(0, 254), estado: 'confirmado' });
  const com = raw.match(/\b(?:[Ee]dificio|[Cc]ondominio|[Cc]omunidad)\s+([A-ZÁÉÍÓÚÑ][\p{L}\p{N}' -]{1,60}?)(?=[,.;\n]|\s+(?:en|de|con|ubicad|tiene|son|que)\b|$)/u);
  const clave = com ? claveComunidad(com[1]) : '';
  if (clave) {
    const c = campo => ({ ambito: 'comunidad', comunidad: clave, campo, estado: 'inferido' });
    hechos.push({ ...c('nombre'), valor: com[0].trim() });
    const comuna = comunaEnFrase(raw); if (comuna) hechos.push({ ...c('comuna'), valor: comuna });
    const dir = direccionEnFrase(raw); if (dir) hechos.push({ ...c('direccion'), valor: dir });
    const sx = expandirAbreviaciones(norm(raw));
    const torres = sx.match(/\b(\d{1,3})\s*torres?\s*de\s*(\d{1,4})\s*(?:unidades|casas|departamentos)\b/);
    const u = torres ? null : sx.match(/\b(\d{1,5})\s*(?:unidades|casas|departamentos)\b/);
    const n = torres ? Number(torres[1]) * Number(torres[2]) : u ? Number(u[1]) : 0;
    if (n > 0 && n <= 100000) hechos.push({ ...c('unidades'), valor: n });
  }
  return hechos;
}

// Plan de memoria para un turno en copiloto u observación (sin respuesta al cliente).
export function planCopiloto(memoriaActual, version, texto, fuente) {
  const hechos = extraerHechosLibres(texto);
  if (!hechos.length) return null;
  const { memoria, cambios } = aplicarHechos(memoriaActual, hechos, { ...fuente, fuente: 'copiloto' });
  return cambios.length ? { version: Number(version ?? 0), datos: memoria, cambios } : null;
}
