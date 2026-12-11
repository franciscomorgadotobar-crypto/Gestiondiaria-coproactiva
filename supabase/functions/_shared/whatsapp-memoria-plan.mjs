// Traduce el resultado de un turno en la actualización de memoria que confirma
// whatsapp_process_commit_lote (misma transacción). Puro y probado sin red.
import { aplicarHechos, hechosCotizacion } from './whatsapp-memoria.mjs';

export function planMemoria(memoriaActual, version, plan, fuente) {
  if (!plan || plan.motive !== 'cotizacion' || !plan.data) return null;
  const corregidos = new Set(Array.isArray(plan.data.campos_corregidos) ? plan.data.campos_corregidos : []);
  const hechos = hechosCotizacion(plan.data).map(h => {
    const campo = h.ambito === 'comunidad' && h.campo === 'nombre' ? 'comunidad' : h.campo;
    return corregidos.has(campo) ? { ...h, correccion: true } : h;
  });
  const { memoria, cambios } = aplicarHechos(memoriaActual, hechos, { ...fuente, fuente: 'whatsapp' });
  if (!cambios.length) return null;
  return { version: Number(version ?? 0), datos: memoria, cambios };
}
