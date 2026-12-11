// Agrupación de mensajes entrantes: varios textos enviados seguidos forman un
// solo turno, para responder una vez y entender el mensaje completo.
// La selección del lote (silencio, espera máxima y orden) ocurre en SQL con la
// hora del servidor; aquí solo se arma el mensaje combinado.
export const MAX_TEXTO_LOTE = 3500;

export function combinarLote(mensajes) {
  const lista = (mensajes ?? []).filter(Boolean);
  if (lista.length <= 1) return lista[0] ?? null;
  // Solo se agrupan textos. Botones y archivos se procesan de a uno.
  if (lista.some(m => m.tipo !== 'texto')) return lista[0];
  const contenido = lista.map(m => String(m.contenido ?? '').trim()).filter(Boolean).join('\n').slice(0, MAX_TEXTO_LOTE);
  return { ...lista[0], contenido, metadatos: { ...(lista[0].metadatos ?? {}), agrupados: lista.map(m => m.id) } };
}

// Espera acotada entre revisiones del lote pendiente (milisegundos).
export function esperaAcotada(esperaMs, restanteMs) {
  const espera = Math.max(250, Math.min(Number(esperaMs) || 0, 15000));
  return espera <= restanteMs - 2000 ? espera : null;
}
