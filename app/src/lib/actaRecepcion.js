/* Acta de recepción del condominio (Ley N.º 21.442 · DS N.º 7 MINVU).
 *
 * El acta se llena en terreno, dentro de un levantamiento con la plantilla
 * "Acta de recepción": cada punto lleva en config.clave un nombre estable que
 * esta librería usa para armar el documento. Así el texto visible del punto se
 * puede corregir en la plantilla sin romper el acta.
 *
 * Todo lo de aquí es puro (sin red ni base de datos) para poder probarlo. */

export const CODIGO_PLANTILLA_ACTA = 'acta_recepcion';

export const ESTADOS_INSTALACION = [['B', 'Bueno'], ['R', 'Regular'], ['M', 'Malo']];
export const FUNCIONAMIENTO = [['OP', 'Operativo'], ['CF', 'Con falla'], ['FS', 'Fuera de servicio'], ['NV', 'No verificado']];
export const GARANTIA = [['V', 'Vigente'], ['NV', 'No vigente'], ['SI', 'Sin información']];
export const SOPORTES = [['D', 'Digital'], ['M', 'Material']];
export const ESTADOS_DOCUMENTO_ACTA = [['R', 'Recibido'], ['P', 'Pendiente'], ['NA', 'No aplica']];
export const CALIDADES = ['Entrega', 'Recibe', 'Asiste'];
export const MODALIDADES = { inicial: 'Recepción inicial', cambio: 'Cambio de administración' };

const etiqueta = (lista, valor) => lista.find(([v]) => v === valor)?.[1] ?? '';
const texto = v => String(v ?? '').trim();

/** Instalación con deterioro o mala operación: pasa a observaciones (sección 06). */
export function instalacionObservada(r) {
  if (!r || r.no_existe) return false;
  return r.estado === 'M' || r.func === 'CF' || r.func === 'FS';
}

/** Si un punto de los tipos del acta quedó respondido. null: no es de estos tipos. */
export function respondidoActa(item) {
  const r = item?.respuesta;
  switch (item?.tipo_ingreso) {
    case 'fecha': return Boolean(r?.fecha);
    case 'instalacion': return Boolean(r?.no_existe || (r?.estado && r?.func));
    case 'personas': return (r?.personas ?? []).filter(p => texto(p?.nombre)).length >= Number(item.config?.minimo ?? 1);
    case 'documento': return Boolean(r?.estado);
    default: return null;
  }
}

/** Resumen legible de una respuesta de los tipos del acta (informe y vista previa). */
export function textoRespuestaActa(item) {
  const r = item?.respuesta;
  switch (item?.tipo_ingreso) {
    case 'fecha': return r?.fecha ? fechaLarga(r.fecha) : '';
    case 'instalacion': {
      if (!r) return '';
      if (r.no_existe) return 'No existe en el condominio';
      return [
        r.cantidad != null && r.cantidad !== '' ? 'Cantidad: ' + r.cantidad : '',
        texto(r.ubicacion) ? 'Ubicación: ' + texto(r.ubicacion) : '',
        r.estado ? 'Estado: ' + etiqueta(ESTADOS_INSTALACION, r.estado) : '',
        r.func ? 'Funcionamiento: ' + etiqueta(FUNCIONAMIENTO, r.func) : '',
        r.garantia ? 'Garantía: ' + etiqueta(GARANTIA, r.garantia) + (r.garantia === 'V' && r.garantia_vence ? ' hasta ' + fechaLarga(r.garantia_vence) : '') : '',
        texto(r.observacion) ? 'Observación: ' + texto(r.observacion) : ''
      ].filter(Boolean).join(' · ');
    }
    case 'personas':
      return (r?.personas ?? []).filter(p => texto(p?.nombre))
        .map(p => `${p.calidad || 'Compareciente'}: ${texto(p.nombre)}${texto(p.rut) ? ' (' + texto(p.rut) + ')' : ''}`).join(' · ');
    case 'documento':
      if (!r?.estado) return '';
      return [etiqueta(ESTADOS_DOCUMENTO_ACTA, r.estado), r.soporte ? etiqueta(SOPORTES, r.soporte) : '',
        r.drive?.nombre ? 'Drive: ' + r.drive.nombre : ''].filter(Boolean).join(' · ');
    default: return '';
  }
}

/* Preguntas condicionales: config.condicion = { clave, valores: [...] } se
 * muestra solo si el punto con config.clave === clave tiene una respuesta
 * cuya opción está en `valores`. Sin la respuesta de origen, no se muestra. */
export function visibleSegunCondicion(item, items) {
  const cond = item?.config?.condicion;
  if (!cond?.clave) return true;
  const origen = (items ?? []).find(x => x?.config?.clave === cond.clave);
  const valor = origen?.respuesta?.opcion;
  return Boolean(valor) && (cond.valores ?? []).includes(valor);
}

export function fechaLarga(iso) {
  const s = texto(iso);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
  const [a, m, d] = s.slice(0, 10).split('-').map(Number);
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${d} de ${meses[m - 1]} de ${a}`;
}

// "Otra instalación" lleva el nombre que se escribió en terreno.
const nombreInstalacion = i => texto(i.respuesta?.nombre) || i.texto;

/* Valor simple de un punto para los campos del acta. */
function valorSimple(item) {
  const r = item?.respuesta;
  if (!r) return '';
  switch (item.tipo_ingreso) {
    case 'texto': return texto(r.texto);
    case 'numero': return r.numero == null ? '' : String(r.numero);
    case 'fecha': return r.fecha ? fechaLarga(r.fecha) : '';
    case 'seleccion': case 'opciones': return texto(r.opcion);
    default: return '';
  }
}

/**
 * Arma el acta desde un levantamiento con la plantilla del acta.
 * @param {object} p
 * @param {object} p.control    levantamiento (id, checkin_en, comunidad_id…)
 * @param {object} p.comunidad  { nombre, direccion, comuna }
 * @param {Array}  p.items      puntos del levantamiento (orden de la plantilla)
 * @param {Array}  p.fotos      adjuntos { id, control_item_id, clase, descripcion, orden, storage_path, tomada_en }
 * @returns {object} acta lista para el PDF y para guardarse como documento
 */
export function construirActa({ control = {}, comunidad = {}, items = [], fotos = [] }) {
  const porClave = new Map(items.filter(i => i?.config?.clave).map(i => [i.config.clave, i]));
  const campo = clave => valorSimple(porClave.get(clave));
  const visibles = items.filter(i => visibleSegunCondicion(i, items));
  const opcionModalidad = porClave.get('modalidad')?.respuesta?.opcion ?? '';
  const modalidad = opcionModalidad === MODALIDADES.cambio ? 'cambio' : opcionModalidad === MODALIDADES.inicial ? 'inicial' : '';

  // Anexo 2: fotos numeradas en el orden de la plantilla (categoría y punto) y,
  // dentro de cada punto, en el orden en que se tomaron.
  const fotosDe = id => fotos.filter(f => f.control_item_id === id && f.clase !== 'firma')
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || String(a.tomada_en ?? '').localeCompare(String(b.tomada_en ?? '')));
  const instalacionesItems = visibles.filter(i => i.tipo_ingreso === 'instalacion');
  const anexoFotos = [];
  const numerosPorItem = new Map();
  for (const i of instalacionesItems) {
    if (i.respuesta?.no_existe) continue;
    const nums = [];
    for (const f of fotosDe(i.id)) {
      const n = anexoFotos.length + 1;
      anexoFotos.push({ n, foto_id: f.id, storage_path: f.storage_path ?? null, instalacion: nombreInstalacion(i), tipologia: i.grupo, descripcion: texto(f.descripcion) || texto(i.respuesta?.ubicacion) });
      nums.push(n);
    }
    numerosPorItem.set(i.id, nums);
  }

  const instalaciones = instalacionesItems
    .filter(i => i.respuesta && !i.respuesta.no_existe)
    .map(i => ({
      tipologia: i.grupo, instalacion: nombreInstalacion(i),
      cantidad: i.respuesta.cantidad ?? '', ubicacion: texto(i.respuesta.ubicacion),
      estado: i.respuesta.estado ?? '', func: i.respuesta.func ?? '',
      garantia: i.respuesta.garantia ?? '', garantia_vence: i.respuesta.garantia_vence ?? '',
      fotos: numerosPorItem.get(i.id) ?? []
    }));
  const sinRegistrar = instalacionesItems.filter(i => !i.respuesta && i.obligatorio !== false).map(i => i.texto);

  const observaciones = instalacionesItems
    .filter(i => instalacionObservada(i.respuesta))
    .map((i, k) => ({
      n: k + 1, instalacion: nombreInstalacion(i),
      detalle: texto(i.respuesta.observacion) || [etiqueta(ESTADOS_INSTALACION, i.respuesta.estado), etiqueta(FUNCIONAMIENTO, i.respuesta.func)].filter(Boolean).join(', '),
      responsable: texto(i.respuesta.responsable), plazo: i.respuesta.plazo ? fechaLarga(i.respuesta.plazo) : ''
    }));

  const comparecientes = (porClave.get('comparecientes')?.respuesta?.personas ?? []).filter(p => texto(p?.nombre))
    .map(p => ({ calidad: p.calidad || '', nombre: texto(p.nombre), rut: texto(p.rut), rep_nombre: texto(p.rep_nombre), rep_rut: texto(p.rep_rut) }));

  const documentos = visibles.filter(i => i.tipo_ingreso === 'documento').map((i, k) => ({
    n: String(k + 1).padStart(2, '0'), documento: i.texto, base: i.config?.base ?? '',
    soporte: i.respuesta?.soporte ?? '', estado: i.respuesta?.estado ?? '',
    drive: i.respuesta?.drive ?? null
  }));

  const seccion = grupo => visibles.filter(i => i.grupo === grupo && !['instalacion', 'documento', 'personas', 'firma'].includes(i.tipo_ingreso) && i.config?.clave)
    .map(i => ({ clave: i.config.clave, campo: i.texto, valor: valorSimple(i), nota: texto(i.nota) }));

  const firmas = visibles.filter(i => i.tipo_ingreso === 'firma').map(i => {
    const f = fotos.find(x => x.control_item_id === i.id && x.clase === 'firma');
    return {
      calidad: i.config?.calidad ?? i.texto,
      nombre: texto(i.respuesta?.firmante_nombre), rut: texto(i.respuesta?.firmante_rut),
      firmada: Boolean(i.respuesta?.firmada), foto_id: f?.id ?? null, storage_path: f?.storage_path ?? null
    };
  });

  return {
    version: 1,
    control_id: control.id ?? null,
    generada_en: new Date().toISOString(),
    modalidad,
    modalidad_texto: MODALIDADES[modalidad] ?? '',
    condominio: {
      nombre: texto(comunidad.nombre), direccion: texto(comunidad.direccion), comuna: texto(comunidad.comuna),
      region: campo('region') || 'Región Metropolitana',
      rut: campo('rut_comunidad'), tipo: campo('tipo_condominio'), destino: campo('destino'),
      unidades: campo('n_unidades'), reglamento: campo('reglamento'), certificado: campo('certificado_copropiedad'),
      plano: campo('plano_archivado'), permiso: campo('permiso_edificacion'), recepcion_definitiva: campo('recepcion_definitiva'),
      etapa: campo('etapa_recibida') || 'la totalidad del condominio'
    },
    administrador: campo('administrador_razon_social') || 'Coproactiva Administración SpA',
    fecha_acta: campo('fecha_acta') || fechaLarga(String(control.checkin_en ?? new Date().toISOString()).slice(0, 10)),
    fecha_inspeccion: fechaLarga(String(control.checkin_en ?? '').slice(0, 10)),
    comparecientes,
    antecedentes: seccion('Antecedentes y plazo'),
    instalaciones,
    instalaciones_sin_registrar: sinRegistrar,
    observaciones,
    otras_circunstancias: campo('otras_circunstancias'),
    documentos,
    traspaso: modalidad === 'cambio' ? seccion('Traspaso financiero y administrativo') : [],
    llaves: seccion('Llaves, controles y medidores'),
    n_ejemplares: campo('n_ejemplares') || String(Math.max(2, comparecientes.length || 2)),
    firmas,
    fotos: anexoFotos
  };
}

/** Qué falta para emitir el acta (no bloquea generar un borrador). */
export function faltantesActa(acta) {
  const f = [];
  if (!acta.modalidad) f.push('Indica la modalidad de la recepción.');
  if (!acta.comparecientes.some(p => p.calidad === 'Entrega')) f.push('Falta quien entrega en comparecientes.');
  if (!acta.comparecientes.some(p => p.calidad === 'Recibe')) f.push('Falta quien recibe en comparecientes.');
  if (acta.instalaciones_sin_registrar.length) f.push(`Hay ${acta.instalaciones_sin_registrar.length} instalaciones sin registrar.`);
  if (acta.documentos.some(d => !d.estado)) f.push('Hay documentos del archivo sin estado.');
  if (acta.firmas.filter(x => x.firmada).length < 2) f.push('Se necesitan al menos dos firmas.');
  return f;
}
