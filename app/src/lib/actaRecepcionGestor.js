import { supabase } from './supabase';
import { construirActa, faltantesActa } from './actaRecepcion';
import { generarPdfActa, nombrePdfActa } from './actaRecepcionPdf';
import { nombreDocumentoDePlantilla } from './nombresDocumentales';
import { subirADrive } from './drive';

/* Conexión del acta con el levantamiento, el almacenamiento de fotos y el
 * Gestor documental. La lógica del acta está en actaRecepcion.js (pura). */

const BUCKET_EVIDENCIA = 'evidencia';

/** Reduce una imagen para el PDF: fotos en JPEG de hasta 1200 px, firmas en PNG. */
export async function reducirImagen(blob, { max = 1200, png = false, calidad = 0.7 } = {}) {
  const bmp = await createImageBitmap(blob);
  const escala = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * escala)), h = Math.max(1, Math.round(bmp.height * escala));
  const lienzo = document.createElement('canvas');
  lienzo.width = w; lienzo.height = h;
  const ctx = lienzo.getContext('2d');
  if (!png) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return { data: lienzo.toDataURL(png ? 'image/png' : 'image/jpeg', calidad), w, h, formato: png ? 'PNG' : 'JPEG' };
}

/** Fotos y firmas del acta, desde el teléfono (si aún no se suben) o desde el almacenamiento. */
export async function imagenesActa(acta, fotosLocales = []) {
  const pedidos = [
    ...acta.fotos.map(f => ({ id: f.foto_id, path: f.storage_path, png: false })),
    ...acta.firmas.filter(f => f.foto_id).map(f => ({ id: f.foto_id, path: f.storage_path, png: true }))
  ];
  const locales = new Map(fotosLocales.filter(f => f.blob).map(f => [f.id, f.blob]));
  // Si el acta se armó antes de que una foto terminara de subirse, su ruta se
  // recupera ahora desde los adjuntos.
  const sinRuta = pedidos.filter(x => !x.path && !locales.has(x.id)).map(x => x.id);
  if (sinRuta.length) {
    const { data } = await supabase.from('adjuntos').select('id, storage_path').in('id', sinRuta);
    const rutas = new Map((data ?? []).map(a => [a.id, a.storage_path]));
    for (const x of pedidos) if (!x.path) x.path = rutas.get(x.id) ?? null;
  }
  const remotos = pedidos.filter(x => !locales.has(x.id) && x.path);
  let urls = new Map();
  if (remotos.length) {
    const { data } = await supabase.storage.from(BUCKET_EVIDENCIA).createSignedUrls(remotos.map(x => x.path), 600);
    urls = new Map((data ?? []).filter(u => u.signedUrl).map(u => [u.path, u.signedUrl]));
  }
  const salida = {};
  let i = 0;
  const trabajar = async () => {
    while (i < pedidos.length) {
      const x = pedidos[i++];
      try {
        let blob = locales.get(x.id);
        if (!blob) {
          const url = urls.get(x.path);
          if (!url) continue;
          const r = await fetch(url);
          if (!r.ok) continue;
          blob = await r.blob();
        }
        salida[x.id] = await reducirImagen(blob, { png: x.png, max: x.png ? 800 : 1200 });
      } catch { /* una foto ilegible no impide el acta: queda como "Imagen no disponible" */ }
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
  return salida;
}

export async function pdfActa(acta, fotosLocales = []) {
  const imagenes = await imagenesActa(acta, fotosLocales);
  const blob = generarPdfActa(acta, imagenes);
  return new File([blob], nombrePdfActa(acta), { type: 'application/pdf' });
}

export function descargarArchivo(archivo) {
  const url = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = url; a.download = archivo.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Datos del levantamiento desde la base (para actualizar un acta desde el gestor). */
export async function datosLevantamiento(controlId) {
  const [c, it, ad] = await Promise.all([
    supabase.from('controles_con_avance').select('id, comunidad_id, checkin_en, destino_nombre, destino_direccion, destino_comuna, estado').eq('id', controlId).single(),
    supabase.from('control_items').select('id, grupo, texto, orden, estado, nota, respuesta, tipo_ingreso, config').eq('control_id', controlId).order('orden'),
    supabase.from('adjuntos').select('id, control_item_id, clase, descripcion, orden, storage_path, tomada_en').eq('control_id', controlId)
  ]);
  if (c.error) throw c.error;
  if (it.error) throw it.error;
  if (ad.error) throw ad.error;
  return { control: c.data, items: it.data ?? [], fotos: ad.data ?? [] };
}

export function actaDesdeLevantamiento({ control, items, fotos }) {
  return construirActa({
    control,
    comunidad: { nombre: control.destino_nombre, direccion: control.destino_direccion, comuna: control.destino_comuna },
    items, fotos
  });
}

/** Busca el acta ya creada para este levantamiento. */
export async function actaExistente(controlId) {
  const { data, error } = await supabase.from('documentos_gestion')
    .select('id, version, estado, titulo').eq('tipo', 'acta_recepcion').eq('contenido->>control_id', controlId)
    .order('actualizado_en', { ascending: false }).limit(1);
  if (error) throw error;
  return data?.[0] ?? null;
}

/** Crea o actualiza el acta en el Gestor documental. Un acta emitida no se reescribe. */
export async function guardarActa({ acta, comunidadId, existente = null, estado = null }) {
  if (existente && ['emitido', 'archivado'].includes(existente.estado) && !estado) {
    throw new Error('El acta ya fue emitida: no se reemplaza con datos nuevos.');
  }
  const { data, error } = await supabase.rpc('guardar_documento_con_relaciones', {
    p_id: existente?.id ?? null,
    p_tipo: 'acta_recepcion',
    p_titulo: nombreDocumentoDePlantilla('acta_recepcion', acta.condominio?.nombre),
    p_estado: estado ?? existente?.estado ?? 'borrador',
    p_prospecto_id: null,
    p_comunidad_id: comunidadId,
    p_contenido: acta,
    p_version_esperada: existente?.version ?? null
  });
  if (error) throw error;
  return data;
}

/** Al emitir, el PDF queda archivado en el Drive de la comunidad, en
 * 01 Administración › Documentos administrativos (origen "administrativo":
 * "informe" lo mandaría a Seguimiento). */
export async function archivarActaEnDrive({ documento, archivo }) {
  return subirADrive({
    comunidadId: documento.comunidad_id, origenTipo: 'administrativo',
    archivo, descripcion: 'Acta de recepción del condominio',
    clave: 'acta-' + documento.id + '-v' + documento.version
  });
}

export { faltantesActa };
