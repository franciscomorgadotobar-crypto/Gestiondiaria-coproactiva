// Orden y reintentos de los pasos del flujo de cotización (puro, probado sin red).
// Orden: propuesta → seguimiento → carpeta → borrador. Si Drive falla, el borrador
// no se prepara (nunca un correo con un adjunto inexistente).
export const PASOS_COTIZACION = ['propuesta', 'seguimiento', 'carpeta', 'borrador'];
export const MAX_INTENTOS = 6;

// Próximo paso a ejecutar. El borrador se reevalúa siempre (puede cambiar el PDF
// o la propuesta) mientras la ejecución no esté completada.
export function siguientePaso(pasos = {}, estado = 'listo') {
  for (const p of PASOS_COTIZACION) {
    if (p === 'borrador') return estado === 'completado' || estado === 'cancelado' ? '' : 'borrador';
    if (pasos?.[p]?.estado !== 'ok') return p;
  }
  return '';
}

// Espera antes del reintento: 2, 4, 8, 16, 32 minutos (máximo 1 hora).
export function esperaReintento(intentos) {
  const n = Math.max(1, Number(intentos) || 1);
  return Math.min(60, 2 ** n) + ' minutes';
}
