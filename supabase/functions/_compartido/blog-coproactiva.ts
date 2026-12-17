/* Artículos del blog público de Coproactiva para correos.
 * Lee el índice y las páginas desde el sitio publicado (solo hosts de la marca,
 * solo HTTPS, sin seguir redirecciones) y arma el HTML del correo. */

const HOSTS_PERMITIDOS = new Set(['www.coproactiva.cl', 'coproactiva.cl']);
const BLOG_INDICE = 'https://www.coproactiva.cl/blog/';
const COLOR_TEXTO = '#1e1a13';
const COLOR_SUAVE = '#516576';
const COLOR_BOTON = '#516576';

export type ArticuloBlog = {
  url: string;
  titulo: string;
  descripcion: string;
  imagen: string;
  fecha: string;
};

export const escapar = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c] ?? c);

function decodificar(v: string): string {
  return v
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

/* Solo URLs https de la marca. Devuelve la URL normalizada o lanza error. */
export function urlBlogValida(raw: string): URL {
  let u: URL;
  try { u = new URL(String(raw ?? '').trim()); } catch { throw new Error('La dirección del artículo no es válida.'); }
  if (u.protocol !== 'https:' || !HOSTS_PERMITIDOS.has(u.hostname))
    throw new Error('Solo se pueden enviar artículos del blog de coproactiva.cl.');
  if (u.username || u.password) throw new Error('La dirección del artículo no es válida.');
  return u;
}

async function leerPagina(url: string): Promise<string> {
  const r = await fetch(url, {
    redirect: 'error',
    headers: { 'User-Agent': 'CoproactivaCRM/1.0', Accept: 'text/html' },
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new Error('El artículo no está disponible en este momento.');
  return (await r.text()).slice(0, 600000);
}

/* Índice público del blog: una entrada por tarjeta de artículo. */
export async function listarArticulos(): Promise<ArticuloBlog[]> {
  const html = await leerPagina(BLOG_INDICE);
  const base = new URL(BLOG_INDICE);
  const tarjetas = [...html.matchAll(/<a class="article-card" href="([^"]+)">([\s\S]*?)<\/a>/g)];
  return tarjetas.map(([, href, bloque]) => {
    const img = /<img src="([^"]+)"[^>]*alt="([^"]*)"/.exec(bloque);
    const fecha = /<small>([\s\S]*?)<\/small>/.exec(bloque)?.[1] ?? '';
    const titulo = /<h2>([\s\S]*?)<\/h2>/.exec(bloque)?.[1] ?? '';
    const descripcion = /<p>([\s\S]*?)<\/p>/.exec(bloque)?.[1] ?? '';
    return {
      url: new URL(href, base).toString(),
      titulo: decodificar(titulo),
      descripcion: decodificar(descripcion),
      imagen: img ? new URL(img[1], base).toString() : '',
      fecha: decodificar(fecha)
    };
  }).filter(a => a.titulo && a.url.startsWith('https://www.coproactiva.cl/'));
}

/* Datos de un artículo a partir de su URL (título, descripción e imagen). */
export async function resolverArticulo(raw: string): Promise<ArticuloBlog> {
  const u = urlBlogValida(raw);
  const url = u.toString();
  const html = await leerPagina(url);
  const titulo = decodificar(
    /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.replace(/\s*\|\s*Coproactiva\s*$/i, '') ?? ''
  );
  const descripcion = decodificar(
    /<meta name="description" content="([^"]*)"/i.exec(html)?.[1] ?? ''
  );
  const imgRel = /<img src="([^"]*assets\/[^"]+)"/i.exec(html)?.[1] ?? '';
  let imagen = imgRel ? new URL(imgRel, url).toString() : '';
  if (!titulo) throw new Error('No se pudo leer el título del artículo.');
  // Si la página no trae descripción o imagen propias, se usan las de su tarjeta en el índice.
  if (!descripcion || !imagen) {
    const tarjeta = (await listarArticulos().catch(() => [])).find(a => a.url === url);
    if (tarjeta) {
      return {
        url, titulo, fecha: tarjeta.fecha,
        descripcion: descripcion || tarjeta.descripcion,
        imagen: imagen || tarjeta.imagen
      };
    }
  }
  return { url, titulo, descripcion, imagen, fecha: '' };
}

/* Correo HTML: cabecera con logo, imagen, título, resumen y botón. Usa cid:logo
 * (el motor adjunta el logo). La firma y el mensaje personal van alrededor. */
export function correoBlogHtml(
  articulo: ArticuloBlog,
  mensaje: string,
  firmaHtml: string
): string {
  const parrafos = mensaje.trim()
    ? '<p style="margin:0 0 18px;font:15px/1.6 Arial,sans-serif;color:#292f36">' +
      escapar(mensaje.trim()).replace(/\n/g, '<br>') + '</p>'
    : '';
  const imagen = articulo.imagen
    ? '<img src="' + escapar(articulo.imagen) + '" alt="' + escapar(articulo.titulo) +
      '" width="552" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:10px"/>'
    : '';
  return '<div style="background:#fcfcfb;padding:24px 0">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e4e0d9;border-radius:12px">' +
    '<tr><td style="padding:24px 24px 8px">' +
      '<img src="cid:logo" alt="Coproactiva" width="150" style="display:block;width:150px;height:auto;border:0"/>' +
    '</td></tr>' +
    '<tr><td style="padding:0 24px"><div style="height:3px;background:#d5863b;border-radius:2px"></div></td></tr>' +
    '<tr><td style="padding:22px 24px 0">' + parrafos + '</td></tr>' +
    '<tr><td style="padding:0 24px">' + imagen + '</td></tr>' +
    '<tr><td style="padding:20px 24px 0">' +
      '<p style="margin:0 0 6px;font:600 12px/1.4 Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:' + COLOR_SUAVE + '">Blog Coproactiva</p>' +
      '<h1 style="margin:0 0 10px;font:700 22px/1.3 Arial,sans-serif;color:' + COLOR_TEXTO + '">' + escapar(articulo.titulo) + '</h1>' +
      (articulo.descripcion
        ? '<p style="margin:0 0 20px;font:15px/1.6 Arial,sans-serif;color:#3a3f45">' + escapar(articulo.descripcion) + '</p>'
        : '') +
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:8px;background:' + COLOR_BOTON + '">' +
        '<a href="' + escapar(articulo.url) + '" style="display:inline-block;padding:12px 22px;font:600 15px/1.2 Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:8px">Leer el artículo</a>' +
      '</td></tr></table>' +
      '<p style="margin:14px 0 0;font:12px/1.5 Arial,sans-serif;color:#6b7280">Si el botón no funciona, copia este enlace: <a href="' + escapar(articulo.url) + '" style="color:' + COLOR_SUAVE + '">' + escapar(articulo.url) + '</a></p>' +
    '</td></tr>' +
    '<tr><td style="padding:22px 24px 24px">' + firmaHtml + '</td></tr>' +
    '</table></div>';
}

export function correoBlogTexto(articulo: ArticuloBlog, mensaje: string, firmaTexto: string): string {
  return [
    mensaje.trim(),
    'Blog Coproactiva',
    articulo.titulo,
    articulo.descripcion,
    'Leer el artículo: ' + articulo.url,
    firmaTexto
  ].filter(Boolean).join('\n\n');
}
