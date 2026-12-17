// Artículos del blog para el CRM: listado público y vista previa del correo.
// Autenticación obligatoria y mismos roles que el envío desde el CRM.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { firmaEstandar } from '../_compartido/motor-correo.ts';
import { LOGO_PNG } from '../_compartido/logo.ts';
import {
  listarArticulos, resolverArticulo, correoBlogHtml
} from '../_compartido/blog-coproactiva.ts';

const BASE = Deno.env.get('SUPABASE_URL') || '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const ORIGEN = 'https://app.coproactiva.cl';

const cors = {
  'access-control-allow-origin': ORIGEN,
  'access-control-allow-headers': 'authorization, apikey, x-client-info, content-type',
  'access-control-allow-methods': 'POST,OPTIONS',
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store'
};
const respuesta = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return respuesta({ error: 'Método no permitido' }, 405);
  if (req.headers.get('origin') && req.headers.get('origin') !== ORIGEN)
    return respuesta({ error: 'Origen no permitido' }, 403);
  const autorizacion = req.headers.get('authorization');
  if (!autorizacion || !BASE || !ANON || !SERVICE) return respuesta({ error: 'Servicio no configurado o sin sesión' }, 503);

  const dbUsuario = createClient(BASE, ANON, { global: { headers: { Authorization: autorizacion } } });
  const { data: { user }, error: sesionError } = await dbUsuario.auth.getUser();
  if (sesionError || !user) return respuesta({ error: 'Sesión inválida' }, 401);

  const admin = createClient(BASE, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: perfil, error: perfilError } = await admin.from('perfiles')
    .select('id,nombre,rol,activo,telefono').eq('id', user.id).maybeSingle();
  if (perfilError || !perfil?.activo || !['superadmin', 'admin', 'jefatura'].includes(perfil.rol))
    return respuesta({ error: 'No tienes permiso para usar el CRM' }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return respuesta({ error: 'Solicitud inválida' }, 400); }

  try {
    if (body?.accion === 'listar') {
      return respuesta({ articulos: await listarArticulos() });
    }
    if (body?.accion === 'vista_previa') {
      const articulo = await resolverArticulo(String(body?.url ?? ''));
      const mensaje = String(body?.mensaje ?? '').slice(0, 5000);
      const { data: firma } = await admin.from('firmas_correo')
        .select('*').eq('usuario_id', user.id).maybeSingle();
      const firmaVista = firmaEstandar(firma, perfil, {});
      return respuesta({
        articulo,
        // En la vista previa no hay adjuntos: el logo se incrusta como dato.
        html: correoBlogHtml(articulo, mensaje, firmaVista.html)
          .replaceAll('cid:logo', 'data:image/png;base64,' + LOGO_PNG)
      });
    }
    return respuesta({ error: 'Acción no reconocida' }, 400);
  } catch (e) {
    const motivo = e instanceof Error ? e.message : 'No fue posible leer el blog';
    return respuesta({ error: motivo }, 422);
  }
});
