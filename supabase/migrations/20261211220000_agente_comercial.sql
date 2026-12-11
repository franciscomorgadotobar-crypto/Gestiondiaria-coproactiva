-- Agente ejecutivo: flujo de cotización de administración (P1).
--
-- Cuando el bot de WhatsApp vincula un prospecto, se encola una ejecución durable:
--   1. propuesta   : crea o reutiliza la propuesta comercial del prospecto (por UUID),
--                    con los datos de la conversación. Nunca inventa honorarios.
--   2. seguimiento : próxima acción en el CRM e hito en el historial del prospecto.
--   3. carpeta     : carpeta Drive del prospecto (edge function agente-comercial).
--   4. borrador    : correo con la plantilla 10 y el PDF archivado de la propuesta.
--                    Si faltan honorarios, PDF o correo, queda "bloqueado" con el motivo.
-- El envío del correo nunca es automático: el CEO lo aprueba desde Gestión Diaria y
-- sale por el motor de correo existente (correo-prospecto).
-- Estados: listo, en_ejecucion, error_recuperable, bloqueado, pendiente_aprobacion,
--          completado, cancelado. Una nueva versión del expediente invalida la anterior.

create table if not exists public.agente_automatizaciones (
  codigo text primary key,
  nombre text not null,
  descripcion text not null default '',
  activa boolean not null default false,
  disparador text not null,
  pasos jsonb not null default '[]'::jsonb,
  requiere_aprobacion jsonb not null default '[]'::jsonb,
  version integer not null default 1,
  editado_por uuid references public.perfiles(id),
  editado_en timestamptz not null default now()
);

insert into public.agente_automatizaciones(codigo, nombre, descripcion, activa, disparador, pasos, requiere_aprobacion)
values ('cotizacion_administracion', 'Cotización de administración',
  'Cuando alguien cotiza administración por WhatsApp: prepara la propuesta, deja el seguimiento en el CRM, asegura la carpeta Drive y deja el correo listo para revisar.',
  true, 'whatsapp.prospecto_vinculado',
  '["propuesta","seguimiento","carpeta","borrador"]'::jsonb,
  '["enviar_correo","modificar_honorarios"]'::jsonb)
on conflict (codigo) do nothing;

create table if not exists public.agente_ejecuciones (
  id uuid primary key default gen_random_uuid(),
  automatizacion text not null references public.agente_automatizaciones(codigo),
  clave text not null unique,
  prospecto_id uuid references public.prospectos(id) on delete set null,
  conversation_id uuid references public.whatsapp_conversations(id),
  origen text not null default 'whatsapp',
  estado text not null default 'listo' check (estado in ('listo','en_ejecucion','error_recuperable','bloqueado','pendiente_aprobacion','completado','cancelado')),
  pasos jsonb not null default '{}'::jsonb,
  bloqueo text,
  borrador jsonb,
  intentos integer not null default 0,
  lease_hasta timestamptz,
  proximo_intento timestamptz not null default now(),
  version_automatizacion integer not null default 1,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (jsonb_typeof(pasos) = 'object')
);
create index if not exists agente_ejecuciones_pendientes_idx on public.agente_ejecuciones (proximo_intento)
  where estado in ('listo','error_recuperable','bloqueado','pendiente_aprobacion','en_ejecucion');
create index if not exists agente_ejecuciones_prospecto_idx on public.agente_ejecuciones (prospecto_id, creado_en desc);

alter table public.agente_automatizaciones enable row level security;
alter table public.agente_ejecuciones enable row level security;
drop policy if exists agente_automatizaciones_read on public.agente_automatizaciones;
create policy agente_automatizaciones_read on public.agente_automatizaciones for select to authenticated using (public.whatsapp_es_admin());
drop policy if exists agente_ejecuciones_read on public.agente_ejecuciones;
create policy agente_ejecuciones_read on public.agente_ejecuciones for select to authenticated using (public.whatsapp_es_admin());
revoke all on public.agente_automatizaciones, public.agente_ejecuciones from public, anon, authenticated;
grant select on public.agente_automatizaciones, public.agente_ejecuciones to authenticated;
grant all on public.agente_automatizaciones, public.agente_ejecuciones to service_role;

-- Encolar (idempotente). Una ejecución nueva del mismo prospecto reemplaza a la anterior.
create or replace function public.agente_encolar_cotizacion(p_prospecto uuid, p_conv uuid, p_origen text default 'whatsapp')
returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare a public.agente_automatizaciones; v_id uuid; v_clave text;
begin
  select * into a from public.agente_automatizaciones where codigo = 'cotizacion_administracion';
  if a.codigo is null or not a.activa or p_prospecto is null then return null; end if;
  v_clave := 'cotizacion_administracion:' || p_prospecto || ':' || coalesce(p_conv::text, 'manual');
  perform pg_advisory_xact_lock(hashtextextended('agente:' || p_prospecto, 0));
  if exists (select 1 from public.agente_ejecuciones where clave = v_clave) then
    select id into v_id from public.agente_ejecuciones where clave = v_clave; return v_id;
  end if;
  update public.agente_ejecuciones
     set estado = 'cancelado', bloqueo = 'Reemplazada por una versión nueva del expediente', lease_hasta = null,
         borrador = case when borrador is null then null else borrador || jsonb_build_object('estado','obsoleto') end,
         actualizado_en = now()
   where prospecto_id = p_prospecto and automatizacion = 'cotizacion_administracion'
     and estado not in ('completado','cancelado');
  insert into public.agente_ejecuciones(automatizacion, clave, prospecto_id, conversation_id, origen, version_automatizacion)
  values ('cotizacion_administracion', v_clave, p_prospecto, p_conv, p_origen, a.version)
  returning id into v_id;
  return v_id;
end; $function$;
revoke all on function public.agente_encolar_cotizacion(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.agente_encolar_cotizacion(uuid, uuid, text) to service_role;

create or replace function public.agente_tras_prospecto_vinculado()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if new.evento = 'prospecto_vinculado' and new.detalle ? 'prospecto_id' then
    begin
      perform public.agente_encolar_cotizacion((new.detalle->>'prospecto_id')::uuid, new.conversation_id, 'whatsapp');
    exception when others then
      -- Nunca bloquear la atención de WhatsApp por la automatización.
      insert into public.whatsapp_events(conversation_id, evento, detalle)
      values (new.conversation_id, 'agente_encolar_error', jsonb_build_object('error', left(sqlerrm, 200)));
    end;
  end if;
  return null;
end; $function$;
drop trigger if exists agente_tras_prospecto_vinculado on public.whatsapp_events;
create trigger agente_tras_prospecto_vinculado after insert on public.whatsapp_events
  for each row when (new.evento = 'prospecto_vinculado') execute function public.agente_tras_prospecto_vinculado();

-- Reclamar la próxima ejecución (edge function agente-comercial, service_role).
create or replace function public.agente_reclamar()
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare e public.agente_ejecuciones;
begin
  select * into e from public.agente_ejecuciones
   where proximo_intento <= now()
     and (estado in ('listo','error_recuperable','bloqueado','pendiente_aprobacion')
          or (estado = 'en_ejecucion' and lease_hasta < now()))
   order by proximo_intento for update skip locked limit 1;
  if e.id is null then return null; end if;
  if e.prospecto_id is null then
    update public.agente_ejecuciones set estado='cancelado', bloqueo='El prospecto ya no existe', actualizado_en=now() where id=e.id;
    return jsonb_build_object('id', e.id, 'cancelada', true);
  end if;
  update public.agente_ejecuciones set estado='en_ejecucion', lease_hasta=now()+interval '2 minutes', intentos=intentos+1, actualizado_en=now()
   where id = e.id returning * into e;
  return to_jsonb(e);
end; $function$;

create or replace function public.agente_paso_registrar(p_id uuid, p_paso text, p_estado text, p_resultado jsonb default '{}'::jsonb, p_error text default null)
returns void language sql security definer set search_path to 'public' as $function$
  update public.agente_ejecuciones
     set pasos = pasos || jsonb_build_object(p_paso, jsonb_build_object('estado', p_estado, 'resultado', coalesce(p_resultado,'{}'::jsonb), 'error', left(p_error, 300), 'en', now())),
         actualizado_en = now()
   where id = p_id;
$function$;

create or replace function public.agente_finalizar(p_id uuid, p_estado text, p_bloqueo text default null, p_reintento interval default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if p_estado not in ('listo','error_recuperable','bloqueado','pendiente_aprobacion','completado','cancelado') then raise exception 'Estado no válido'; end if;
  update public.agente_ejecuciones
     set estado = p_estado, bloqueo = left(p_bloqueo, 300), lease_hasta = null,
         proximo_intento = case when p_reintento is null then 'infinity'::timestamptz else now() + p_reintento end,
         intentos = case when p_estado in ('bloqueado','pendiente_aprobacion') then 0 else intentos end,
         actualizado_en = now()
   where id = p_id and estado = 'en_ejecucion';
end; $function$;

-- Paso 1: propuesta comercial del prospecto (por UUID). Solo completa campos vacíos.
create or replace function public.agente_paso_propuesta(p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare e public.agente_ejecuciones; p public.prospectos; v_prop uuid; v_nombre text; v_creada boolean := false;
begin
  select * into e from public.agente_ejecuciones where id = p_id;
  select * into p from public.prospectos where id = e.prospecto_id;
  if p.id is null then raise exception 'Prospecto inexistente'; end if;
  perform pg_advisory_xact_lock(hashtextextended('propuesta-prospecto:' || p.id, 0));
  select id into v_prop from public.propuestas_comerciales where prospecto_id = p.id order by actualizado_en desc limit 1 for update;
  if v_prop is null then
    v_nombre := left(btrim(coalesce(nullif(p.nombre_condominio,''), 'Prospecto WhatsApp')), 140);
    if exists (select 1 from public.propuestas_comerciales where nombre = v_nombre) then
      v_nombre := left(v_nombre, 140) || ' · ' || left(p.id::text, 8);
    end if;
    insert into public.propuestas_comerciales(nombre, prospecto_id, datos)
    values (v_nombre, p.id, jsonb_build_object(
      'comunidad', coalesce(p.nombre_condominio,''), 'direccion', coalesce(p.direccion,''), 'comuna', coalesce(p.comuna,''),
      'destinatario', coalesce(p.nombre_contacto,''), 'fecha', to_char((now() at time zone 'America/Santiago')::date, 'YYYY-MM-DD'),
      'vigencia','30','tipoHonorarios','porcentaje','base','','pct','9','montoFijo','','montoFijoTipo','neto',
      'diasPago','5','mesesContrato','12','email','','firmante','','cargo','',
      'origen','agente_whatsapp','unidadesReferencia', p.unidades))
    returning id into v_prop;
    v_creada := true;
  else
    update public.propuestas_comerciales c set datos = c.datos
      || case when coalesce(c.datos->>'comunidad','')='' then jsonb_build_object('comunidad', coalesce(p.nombre_condominio,'')) else '{}'::jsonb end
      || case when coalesce(c.datos->>'direccion','')='' then jsonb_build_object('direccion', coalesce(p.direccion,'')) else '{}'::jsonb end
      || case when coalesce(c.datos->>'comuna','')='' then jsonb_build_object('comuna', coalesce(p.comuna,'')) else '{}'::jsonb end
      || case when coalesce(c.datos->>'destinatario','')='' then jsonb_build_object('destinatario', coalesce(p.nombre_contacto,'')) else '{}'::jsonb end
     where c.id = v_prop
       and (coalesce(c.datos->>'comunidad','')='' or coalesce(c.datos->>'direccion','')='' or coalesce(c.datos->>'comuna','')='' or coalesce(c.datos->>'destinatario','')='');
  end if;
  return jsonb_build_object('propuesta_id', v_prop, 'creada', v_creada);
end; $function$;

-- Paso 2: seguimiento en el CRM, sin duplicar el hito de esta ejecución.
create or replace function public.agente_paso_seguimiento(p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare e public.agente_ejecuciones; v_marca text;
begin
  select * into e from public.agente_ejecuciones where id = p_id;
  v_marca := 'Agente · ejecución ' || e.id::text;
  update public.prospectos
     set proxima_accion = 'Completar honorarios y revisar la propuesta generada desde WhatsApp',
         fecha_proxima_accion = now() + interval '1 day', fecha_ultima_interaccion = now(), editado_en = now()
   where id = e.prospecto_id and (fecha_proxima_accion is null or fecha_proxima_accion < now() or proxima_accion is null);
  if not exists (select 1 from public.prospecto_historial where prospecto_id = e.prospecto_id and notas like v_marca || '%') then
    insert into public.prospecto_historial(prospecto_id, accion, notas)
    values (e.prospecto_id, 'Solicitud de cotización por WhatsApp', v_marca || '. Propuesta en preparación; requiere honorarios y revisión antes del envío.');
  end if;
  return jsonb_build_object('ok', true);
end; $function$;

-- Paso 4: borrador de correo. No envía. Bloquea si falta algo indispensable.
create or replace function public.agente_paso_borrador(p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare e public.agente_ejecuciones; p public.prospectos; c public.propuestas_comerciales; t public.plantillas_correo_crm;
  v_pdf uuid; v_base numeric; v_fijo numeric; v_carpeta text; v_nombre text; v_cuerpo text; v_version int;
begin
  select * into e from public.agente_ejecuciones where id = p_id;
  select * into p from public.prospectos where id = e.prospecto_id;
  select * into c from public.propuestas_comerciales where prospecto_id = e.prospecto_id order by actualizado_en desc limit 1;
  if c.id is null then return jsonb_build_object('bloqueo', 'Falta la propuesta comercial'); end if;
  v_base := nullif(regexp_replace(coalesce(c.datos->>'base',''), '[^0-9]', '', 'g'), '')::numeric;
  v_fijo := nullif(regexp_replace(coalesce(c.datos->>'montoFijo',''), '[^0-9]', '', 'g'), '')::numeric;
  if (coalesce(c.datos->>'tipoHonorarios','porcentaje') = 'porcentaje' and coalesce(v_base,0) <= 0)
     or (c.datos->>'tipoHonorarios' = 'fijo' and coalesce(v_fijo,0) <= 0) then
    return jsonb_build_object('bloqueo', 'Faltan honorarios: completa la base mensual o el monto fijo en Propuestas', 'propuesta_id', c.id);
  end if;
  v_pdf := case when coalesce(c.datos#>>'{pdfArchivado,id}','') ~ '^[0-9a-f-]{36}$' then (c.datos#>>'{pdfArchivado,id}')::uuid end;
  if v_pdf is null or not exists (select 1 from public.correo_archivos_drive a where a.id = v_pdf and a.eliminado_en is null and a.mime = 'application/pdf') then
    return jsonb_build_object('bloqueo', 'Falta archivar el PDF de la propuesta en Drive', 'propuesta_id', c.id);
  end if;
  v_carpeta := e.pasos#>>'{carpeta,resultado,carpeta_id}';
  if v_carpeta is not null and not exists (select 1 from public.correo_archivos_drive a where a.id = v_pdf and a.carpeta_drive_id = v_carpeta) then
    return jsonb_build_object('bloqueo', 'El PDF no está en la carpeta del prospecto; vuelve a sincronizar la carpeta', 'propuesta_id', c.id);
  end if;
  if coalesce(p.email,'') !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    return jsonb_build_object('bloqueo', 'Falta un correo válido del contacto', 'propuesta_id', c.id);
  end if;
  -- El mismo PDF ya tiene borrador vigente: no se duplica.
  if e.borrador is not null and e.borrador->>'adjunto_id' = v_pdf::text and e.borrador->>'estado' = 'pendiente_aprobacion' then
    return jsonb_build_object('listo', true, 'sin_cambios', true);
  end if;
  select * into t from public.plantillas_correo_crm where codigo = '10' and activa limit 1;
  if t.id is null then return jsonb_build_object('bloqueo', 'Falta la plantilla de correo 10 (Propuesta de administración)'); end if;
  v_nombre := split_part(btrim(coalesce(nullif(c.datos->>'destinatario',''), p.nombre_contacto, '')), ' ', 1);
  v_cuerpo := replace(replace(t.cuerpo, '{{nombre}}', coalesce(nullif(v_nombre,''), '')), '{{comunidad}}', coalesce(nullif(c.datos->>'comunidad',''), p.nombre_condominio, 'su comunidad'));
  v_version := coalesce((e.borrador->>'version')::int, 0) + 1;
  update public.agente_ejecuciones set borrador = jsonb_build_object(
      'estado', 'pendiente_aprobacion', 'version', v_version, 'prospecto_id', p.id, 'propuesta_id', c.id,
      'plantilla_id', t.id, 'plantilla_codigo', '10', 'destinatario', lower(p.email),
      'asunto', left(t.asunto || ' | ' || coalesce(nullif(c.datos->>'comunidad',''), p.nombre_condominio, ''), 160),
      'mensaje', v_cuerpo, 'adjunto_id', v_pdf, 'adjuntos', jsonb_build_array('b:' || v_pdf::text),
      'adjunto_nombre', c.datos#>>'{pdfArchivado,nombre}', 'preparado_en', now()),
    actualizado_en = now()
   where id = p_id;
  return jsonb_build_object('listo', true, 'version', v_version);
end; $function$;

revoke all on function public.agente_reclamar() from public, anon, authenticated;
revoke all on function public.agente_paso_registrar(uuid, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.agente_finalizar(uuid, text, text, interval) from public, anon, authenticated;
revoke all on function public.agente_paso_propuesta(uuid) from public, anon, authenticated;
revoke all on function public.agente_paso_seguimiento(uuid) from public, anon, authenticated;
revoke all on function public.agente_paso_borrador(uuid) from public, anon, authenticated;
grant execute on function public.agente_reclamar(), public.agente_paso_registrar(uuid, text, text, jsonb, text),
  public.agente_finalizar(uuid, text, text, interval), public.agente_paso_propuesta(uuid),
  public.agente_paso_seguimiento(uuid), public.agente_paso_borrador(uuid) to service_role;

-- Acciones desde Gestión Diaria (administradores). El envío lo hace correo-prospecto
-- con la sesión del usuario; aquí solo se registra la aprobación y el resultado.
create or replace function public.agente_ejecucion_accion(p_id uuid, p_accion text, p_detalle jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare e public.agente_ejecuciones;
begin
  if not public.whatsapp_es_admin() then raise exception 'Sin permiso'; end if;
  select * into e from public.agente_ejecuciones where id = p_id for update;
  if e.id is null then raise exception 'Ejecución inexistente'; end if;
  if p_accion = 'reintentar' then
    if e.estado in ('completado','cancelado','en_ejecucion') then raise exception 'La ejecución no admite reintento'; end if;
    update public.agente_ejecuciones set estado='listo', proximo_intento=now(), intentos=0, actualizado_en=now() where id=e.id;
  elsif p_accion = 'cancelar' then
    if e.estado in ('completado','cancelado') then raise exception 'La ejecución ya terminó'; end if;
    update public.agente_ejecuciones set estado='cancelado', bloqueo='Cancelada por '||coalesce((select nombre from public.perfiles where id=auth.uid()),'administración'),
      lease_hasta=null, proximo_intento='infinity', actualizado_en=now() where id=e.id;
  elsif p_accion = 'registrar_envio' then
    -- Llamado por la app después de que correo-prospecto confirmó el envío.
    if e.estado <> 'pendiente_aprobacion' or e.borrador->>'estado' <> 'pendiente_aprobacion' then raise exception 'No hay un borrador pendiente de aprobación'; end if;
    if not exists (select 1 from public.prospecto_correos where id = (p_detalle->>'correo_id')::uuid and prospecto_id = e.prospecto_id and estado = 'enviado') then
      raise exception 'El envío no está confirmado por el motor de correo';
    end if;
    update public.agente_ejecuciones set estado='completado', proximo_intento='infinity', actualizado_en=now(),
      borrador = borrador || jsonb_build_object('estado','enviado','aprobado_por',auth.uid(),'aprobado_en',now(),'correo_id',p_detalle->>'correo_id')
     where id=e.id;
    update public.prospectos set proxima_accion='Seguimiento de propuesta (plantilla 25)', fecha_proxima_accion=now()+interval '6 days', editado_en=now()
     where id=e.prospecto_id;
  else raise exception 'Acción no válida';
  end if;
  insert into public.whatsapp_events(conversation_id, actor_id, evento, detalle)
  values (e.conversation_id, auth.uid(), 'agente_'||p_accion, jsonb_build_object('ejecucion', e.id));
  select * into e from public.agente_ejecuciones where id = p_id;
  return to_jsonb(e);
end; $function$;
revoke all on function public.agente_ejecucion_accion(uuid, text, jsonb) from public, anon;
grant execute on function public.agente_ejecucion_accion(uuid, text, jsonb) to authenticated;

-- Activar o pausar una automatización (solo superadmin, efectivo en backend).
create or replace function public.agente_automatizacion_configurar(p_codigo text, p_activa boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare a public.agente_automatizaciones;
begin
  if not exists (select 1 from public.perfiles where id = auth.uid() and activo and rol::text = 'superadmin') then raise exception 'Solo superadmin'; end if;
  update public.agente_automatizaciones set activa = p_activa, version = version + 1, editado_por = auth.uid(), editado_en = now()
   where codigo = p_codigo returning * into a;
  if a.codigo is null then raise exception 'Automatización inexistente'; end if;
  insert into public.whatsapp_events(conversation_id, actor_id, evento, detalle)
  values (null, auth.uid(), 'automatizacion_configurada', jsonb_build_object('codigo', p_codigo, 'activa', p_activa, 'version', a.version));
  return to_jsonb(a);
end; $function$;
revoke all on function public.agente_automatizacion_configurar(text, boolean) from public, anon;
grant execute on function public.agente_automatizacion_configurar(text, boolean) to authenticated;

-- Reversión:
--   inmediata: update agente_automatizaciones set activa=false where codigo='cotizacion_administracion';
--   completa : drop trigger agente_tras_prospecto_vinculado on whatsapp_events; (tablas aditivas)
