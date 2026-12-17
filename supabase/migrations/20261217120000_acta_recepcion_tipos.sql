-- Acta de recepción del condominio (Ley 21.442 · DS 7): tipos de punto del
-- levantamiento y tipo de documento del Gestor documental.
--
-- Va separada de la siembra de la plantilla: Postgres no permite usar un valor
-- nuevo de un enum en la misma transacción en que se agrega.

alter type public.tipo_ingreso add value if not exists 'fecha';
alter type public.tipo_ingreso add value if not exists 'instalacion';
alter type public.tipo_ingreso add value if not exists 'personas';
alter type public.tipo_ingreso add value if not exists 'documento';

alter table public.documentos_gestion drop constraint if exists documentos_gestion_tipo_check;
alter table public.documentos_gestion add constraint documentos_gestion_tipo_check
  check (tipo = any (array['seguimiento_documental','primera_administracion','informe_gestion','acta_recepcion']));

-- guardar_documento_gestion valida la lista de tipos en su cuerpo: se agrega
-- 'acta_recepcion' sin tocar el resto de la función (autorización, versión).
do $$
declare v_def text; v_nueva text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'guardar_documento_gestion';
  if v_def is null then raise exception 'No existe guardar_documento_gestion'; end if;
  if position('''acta_recepcion''' in v_def) > 0 then return; end if;
  v_nueva := replace(v_def,
    'p_tipo not in (''seguimiento_documental'',''primera_administracion'',''informe_gestion'')',
    'p_tipo not in (''seguimiento_documental'',''primera_administracion'',''informe_gestion'',''acta_recepcion'')');
  if v_nueva = v_def then raise exception 'No se encontró la lista de tipos en guardar_documento_gestion'; end if;
  execute v_nueva;
end $$;
