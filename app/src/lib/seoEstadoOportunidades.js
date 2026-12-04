/**
 * Un cambio SEO aprobado no debe presentarse otra vez como recomendación nueva.
 * Las búsquedas siguen visibles en los informes de Search Console (datos históricos).
 * La regla NO usa parecido semántico indiscriminado: usa las consultas exactas
 * incluidas en la propuesta aprobada para no ocultar oportunidades diferentes.
 */
export const normalizarConsultaSEO = valor => String(valor ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .trim().replace(/\s+/g, ' ');

const ESTADOS_GESTIONADOS = new Set(['aprobada', 'preparada', 'integrada', 'publicada']);

export function clasificarOportunidadesSEO(lista = [], propuestas = null, {resolverPorAccion=false} = {}) {
  // Sin historial comprobado NO afirmar que las recomendaciones son nuevas.
  if (!Array.isArray(propuestas)) return {
    disponibles: false, nuevas: [], enGestion: [], coincidencias: []
  };
  const gestionadas = propuestas.filter(p => ESTADOS_GESTIONADOS.has(p.estado));
  const porConsulta = new Map();
  for (const p of gestionadas) {
    const consultas = Array.isArray(p.consultas) && p.consultas.length
      ? p.consultas : [p.consulta_principal];
    for (const consulta of consultas) {
      const key = normalizarConsultaSEO(consulta);
      if (key && !porConsulta.has(key)) porConsulta.set(key, p);
    }
  }
  const nuevas = [], coincidencias = [];
  for (const oportunidad of lista) {
    if (oportunidad.clase !== 'consulta') {
      nuevas.push(oportunidad);
      continue;
    }
    const vinculada = porConsulta.get(normalizarConsultaSEO(oportunidad.consulta));
    if (vinculada) {
      coincidencias.push({ oportunidad, propuesta: vinculada });
      // La consulta es solo una señal. La acción exacta se determina con URL y HTML actualizado.
      if (resolverPorAccion) nuevas.push({...oportunidad, revisionHistorica:true});
    } else nuevas.push(oportunidad);
  }
  return {disponibles: true, nuevas, enGestion: gestionadas, coincidencias};
}

/** Vincula la decisión con la acción concreta, no con la página por sí sola.
 * Una publicación anterior solo coincide si el HTML actual conserva su resultado,
 * la consulta está vinculada y el diagnóstico no propone otro cambio.
 * Una propuesta no publicada exige el mismo antes y después de ambos campos.
 */
export function buscarDecisionSEO(item, propuestas = []) {
  const p = item?.propuesta;
  if (!item?.ruta || !p?.titulo || !p?.description || p.error || !Array.isArray(propuestas)) return null;
  const consultas = new Set((item.consultas || []).map(q => normalizarConsultaSEO(q.consulta)));
  const mismo = (a,b) => typeof a === 'string' && typeof b === 'string' && a.trim() === b.trim();
  const cambio = !mismo(p.titulo.actual,p.titulo.propuesto) || !mismo(p.description.actual,p.description.propuesto);
  const estados = new Set(['aprobada','preparada','integrada','publicada','error_preparacion','descartada','ajustes_solicitados']);
  return propuestas.find(h => {
    if (h.ruta !== item.ruta || !estados.has(h.estado)) return false;
    const vinculadas = Array.isArray(h.consultas) && h.consultas.length ? h.consultas : [h.consulta_principal];
    if (!vinculadas.some(q => consultas.has(normalizarConsultaSEO(q)))) return false;
    if (!mismo(h.titulo_propuesto,p.titulo.propuesto) || !mismo(h.descripcion_propuesta,p.description.propuesto)) return false;
    if (h.estado === 'publicada') return !cambio && Boolean(h.verificada_en) &&
      mismo(h.titulo_propuesto,p.titulo.actual) && mismo(h.descripcion_propuesta,p.description.actual);
    return mismo(h.titulo_actual,p.titulo.actual) && mismo(h.descripcion_actual,p.description.actual);
  }) || null;
}
