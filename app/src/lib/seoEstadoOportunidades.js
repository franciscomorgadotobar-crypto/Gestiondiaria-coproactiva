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

export function clasificarOportunidadesSEO(lista = [], propuestas = null) {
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
    if (vinculada) coincidencias.push({ oportunidad, propuesta: vinculada });
    else nuevas.push(oportunidad);
  }
  return {disponibles: true, nuevas, enGestion: gestionadas, coincidencias};
}

/** La URL identifica la página, no la mejora. El historial de una búsqueda no
 * puede adjudicarse a otra que posiciona en la misma URL. */
export function decisionesParaDiagnosticoSEO(detalle, decisiones=[]) {
  const consultas=(detalle?.consultas||[]).map(x=>normalizarConsultaSEO(x.consulta)).filter(Boolean);
  const dePagina=detalle?.ruta?decisiones.filter(p=>p.ruta===detalle.ruta):[];
  const coincide=p=>{
    const claves=new Set([p.consulta_principal,...(Array.isArray(p.consultas)?p.consultas:[])].map(normalizarConsultaSEO));
    return consultas.length>0&&consultas.every(q=>claves.has(q));
  };
  const estados=new Set([...ESTADOS_GESTIONADOS,'error_preparacion','descartada','ajustes_solicitados']);
  const ordenadas=dePagina.slice().sort((a,b)=>String(b.creada_en||'').localeCompare(String(a.creada_en||'')));
  const exacta=ordenadas.find(p=>coincide(p)&&estados.has(p.estado))||null;
  const pendienteOtra=ordenadas.find(p=>p.id!==exacta?.id&&['aprobada','preparada','integrada','error_preparacion'].includes(p.estado))||null;
  const historialRelacionado=ordenadas.filter(p=>p.id!==exacta?.id&&p.estado==='publicada');
  return {exacta,pendienteOtra,historialRelacionado};
}
