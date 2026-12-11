-- Auditor, entrenador, vigilancia e informes del agente (P2/P3).
-- Reglas: el auditor no envía contenido a terceros; el entrenador solo propone;
-- ningún cambio se activa sin una persona (superadmin) que lo apruebe; los
-- cambios de código, seguridad o permisos nunca se activan desde aquí.

alter table public.whatsapp_config add column if not exists auditor_modo text not null default 'sombra'
  check (auditor_modo in ('apagado','sombra','bloqueo'));

-- Incidentes detectados por el auditor o la vigilancia.
create table if not exists public.agente_incidentes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.whatsapp_conversations(id) on delete cascade,
  message_id uuid references public.whatsapp_messages(id) on delete set null,
  origen text not null default 'auditor' check (origen in ('auditor','vigilancia','interlocutor')),
  categoria text not null check (categoria ~ '^[a-z_]{3,50}$'),
  severidad text not null check (severidad in ('critica','alta','media','baja')),
  detalle text check (char_length(detalle) <= 300),
  paso text,
  bloqueado boolean not null default false,
  estado text not null default 'abierto' check (estado in ('abierto','revisado','descartado')),
  revisado_por uuid references public.perfiles(id),
  revisado_en timestamptz,
  creado_en timestamptz not null default now()
);
create index if not exists agente_incidentes_abiertos on public.agente_incidentes (categoria, creado_en desc) where estado = 'abierto';
create index if not exists agente_incidentes_conv on public.agente_incidentes (conversation_id, creado_en desc);

-- Propuestas del entrenador. Ciclo: detectado → propuesto → en_prueba → aprobado → activo → revertido.
create table if not exists public.agente_propuestas_mejora (
  id uuid primary key default gen_random_uuid(),
  categoria text not null,
  tipo text not null default 'regla_conversacion' check (tipo in ('regla_conversacion','plantilla','escenario','configuracion','codigo','seguridad','permisos')),
  titulo text not null check (char_length(titulo) between 3 and 160),
  descripcion text check (char_length(descripcion) <= 2000),
  evidencia jsonb not null default '{}'::jsonb,
  estado text not null default 'detectado' check (estado in ('detectado','propuesto','en_prueba','aprobado','activo','revertido','descartado')),
  resultado_pruebas jsonb,
  historial jsonb not null default '[]'::jsonb,
  aprobado_por uuid references public.perfiles(id),
  aprobado_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create unique index if not exists agente_propuestas_abierta_por_categoria on public.agente_propuestas_mejora (categoria)
  where estado in ('detectado','propuesto','en_prueba','aprobado');

-- Informes periódicos (diario a primera hora y semanal).
create table if not exists public.agente_informes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('diario','semanal')),
  desde timestamptz not null,
  hasta timestamptz not null,
  metricas jsonb not null,
  creado_en timestamptz not null default now(),
  unique (tipo, desde)
);

alter table public.agente_incidentes enable row level security;
alter table public.agente_propuestas_mejora enable row level security;
alter table public.agente_informes enable row level security;
create policy agente_incidentes_read on public.agente_incidentes for select to authenticated using (public.whatsapp_es_admin());
create policy agente_propuestas_read on public.agente_propuestas_mejora for select to authenticated using (public.whatsapp_es_admin());
create policy agente_informes_read on public.agente_informes for select to authenticated using (public.whatsapp_es_admin());
revoke all on public.agente_incidentes, public.agente_propuestas_mejora, public.agente_informes from public, anon, authenticated;
grant select on public.agente_incidentes, public.agente_propuestas_mejora, public.agente_informes to authenticated;
grant all on public.agente_incidentes, public.agente_propuestas_mejora, public.agente_informes to service_role;

-- Registro de hallazgos desde el worker (solo servicio).
create or replace function public.whatsapp_auditoria_registrar(p_conv uuid, p_message uuid, p_paso text, p_hallazgos jsonb, p_bloqueado boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer := 0; h jsonb;
begin
  if jsonb_typeof(p_hallazgos) <> 'array' then return 0; end if;
  for h in select * from jsonb_array_elements(p_hallazgos) limit 20 loop
    if coalesce(h->>'categoria','') !~ '^[a-z_]{3,50}$' or coalesce(h->>'severidad','') not in ('critica','alta','media','baja') then continue; end if;
    insert into public.agente_incidentes (conversation_id, message_id, origen, categoria, severidad, detalle, paso, bloqueado)
    values (p_conv, p_message, case when h->>'origen' = 'interlocutor' then 'interlocutor' else 'auditor' end, h->>'categoria', h->>'severidad',
            left(h->>'detalle', 300), left(p_paso, 60), coalesce(p_bloqueado, false) and h->>'severidad' = 'critica');
    n := n + 1;
  end loop;
  if p_bloqueado then
    insert into public.whatsapp_events (conversation_id, actor_id, evento, detalle)
    values (p_conv, null, 'auditor_bloqueo', jsonb_build_object('mensaje', p_message, 'categorias', (select jsonb_agg(distinct x->>'categoria') from jsonb_array_elements(p_hallazgos) x where x->>'severidad' = 'critica')));
  end if;
  return n;
end $$;
revoke all on function public.whatsapp_auditoria_registrar(uuid, uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.whatsapp_auditoria_registrar(uuid, uuid, text, jsonb, boolean) to service_role;

-- Títulos legibles para las propuestas por categoría.
create or replace function public.agente_titulo_categoria(p text) returns text language sql immutable set search_path = '' as $$
  select case p
    when 'pregunta_dato_conocido' then 'El agente vuelve a pedir datos ya confirmados'
    when 'respuestas_multiples' then 'Varias respuestas en un mismo turno'
    when 'saludo_repetido' then 'Saludo repetido en conversaciones ya iniciadas'
    when 'pregunta_repetida' then 'Repite la misma pregunta'
    when 'ciclo_generico' then 'Respuestas genéricas encadenadas'
    when 'recita_datos' then 'Repite datos recién entregados'
    when 'monto_no_autorizado' then 'Respuestas con montos no autorizados'
    when 'promesa_sin_evidencia' then 'Promesas de acciones no confirmadas'
    when 'detalle_interno_expuesto' then 'Menciona detalles internos del sistema'
    when 'frustracion' then 'Interlocutores frustrados'
    when 'correccion' then 'Interlocutores que corrigen al agente'
    when 'proceso_atascado' then 'Procesos atascados'
    when 'envio_atascado' then 'Envíos de WhatsApp sin despachar'
    when 'ejecucion_bloqueada' then 'Automatizaciones comerciales bloqueadas'
    else 'Patrón detectado: ' || replace(p, '_', ' ') end
$$;

-- Entrenador: agrupa incidentes repetidos (≥3 en 7 días) en propuestas. Solo propone.
create or replace function public.agente_entrenador_ejecutar()
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select categoria, count(*) total, count(distinct conversation_id) conversaciones, max(severidad) filter (where severidad = 'critica') critica,
           (array_agg(id order by creado_en desc))[1:10] ejemplos, min(creado_en) desde, max(creado_en) hasta
    from public.agente_incidentes
    where estado = 'abierto' and creado_en > now() - interval '7 days'
    group by categoria having count(*) >= 3
  loop
    insert into public.agente_propuestas_mejora (categoria, tipo, titulo, descripcion, evidencia, estado, historial)
    values (r.categoria,
            case when r.categoria in ('proceso_atascado','envio_atascado','ejecucion_bloqueada') then 'configuracion' else 'regla_conversacion' end,
            public.agente_titulo_categoria(r.categoria),
            'Detectado automáticamente: ' || r.total || ' casos en ' || r.conversaciones || ' conversaciones. Revisar los ejemplos, agregar un escenario al laboratorio y proponer la corrección.',
            jsonb_build_object('casos', r.total, 'conversaciones', r.conversaciones, 'critica', r.critica is not null, 'ejemplos', to_jsonb(r.ejemplos), 'desde', r.desde, 'hasta', r.hasta),
            'detectado', jsonb_build_array(jsonb_build_object('estado','detectado','en',now(),'por','entrenador')))
    on conflict (categoria) where estado in ('detectado','propuesto','en_prueba','aprobado')
    do update set evidencia = excluded.evidencia, descripcion = excluded.descripcion, actualizado_en = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.agente_entrenador_ejecutar() from public, anon, authenticated;
grant execute on function public.agente_entrenador_ejecutar() to service_role;

-- Acciones humanas sobre propuestas. Aprobar/activar/revertir: solo superadmin.
-- Código, seguridad y permisos no se activan desde aquí: requieren una PR revisada.
create or replace function public.agente_propuesta_accion(p_id uuid, p_accion text, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.agente_propuestas_mejora; nuevo text; superadmin boolean;
begin
  if not public.whatsapp_es_admin() then raise exception 'Sin permiso'; end if;
  superadmin := exists (select 1 from public.perfiles where id = auth.uid() and activo and rol::text = 'superadmin');
  select * into p from public.agente_propuestas_mejora where id = p_id for update;
  if not found then raise exception 'Propuesta no encontrada'; end if;
  nuevo := case
    when p_accion = 'proponer' and p.estado = 'detectado' then 'propuesto'
    when p_accion = 'probar' and p.estado in ('detectado','propuesto') then 'en_prueba'
    when p_accion = 'aprobar' and p.estado in ('propuesto','en_prueba') then 'aprobado'
    when p_accion = 'activar' and p.estado = 'aprobado' then 'activo'
    when p_accion = 'revertir' and p.estado in ('activo','aprobado') then 'revertido'
    when p_accion = 'descartar' and p.estado in ('detectado','propuesto','en_prueba') then 'descartado'
    else null end;
  if nuevo is null then raise exception 'Acción no permitida en el estado actual'; end if;
  if p_accion in ('aprobar','activar','revertir') and not superadmin then raise exception 'Solo superadmin puede aprobar, activar o revertir'; end if;
  if p_accion = 'activar' and p.tipo in ('codigo','seguridad','permisos') then raise exception 'Los cambios de código, seguridad o permisos se activan con una PR revisada'; end if;
  update public.agente_propuestas_mejora set estado = nuevo, actualizado_en = now(),
    aprobado_por = case when nuevo = 'aprobado' then auth.uid() else aprobado_por end,
    aprobado_en = case when nuevo = 'aprobado' then now() else aprobado_en end,
    historial = historial || jsonb_build_array(jsonb_build_object('estado', nuevo, 'en', now(), 'por', auth.uid(), 'nota', left(p_nota, 500)))
  where id = p_id;
  -- Al descartar o activar, los incidentes que la originaron quedan revisados.
  if nuevo in ('descartado','activo') then
    update public.agente_incidentes set estado = case when nuevo = 'descartado' then 'descartado' else 'revisado' end, revisado_por = auth.uid(), revisado_en = now()
    where estado = 'abierto' and categoria = p.categoria and creado_en <= now();
  end if;
  return jsonb_build_object('id', p_id, 'estado', nuevo);
end $$;
revoke all on function public.agente_propuesta_accion(uuid, text, text) from public, anon;
grant execute on function public.agente_propuesta_accion(uuid, text, text) to authenticated;

create or replace function public.agente_incidente_revisar(p_id uuid, p_estado text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.whatsapp_es_admin() then raise exception 'Sin permiso'; end if;
  if p_estado not in ('revisado','descartado','abierto') then raise exception 'Estado inválido'; end if;
  update public.agente_incidentes set estado = p_estado, revisado_por = case when p_estado = 'abierto' then null else auth.uid() end,
    revisado_en = case when p_estado = 'abierto' then null else now() end where id = p_id;
end $$;
revoke all on function public.agente_incidente_revisar(uuid, text) from public, anon;
grant execute on function public.agente_incidente_revisar(uuid, text) to authenticated;

-- Control CEO: interruptor del auditor (superadmin).
create or replace function public.agente_auditor_modo(p_modo text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.perfiles where id = auth.uid() and activo and rol::text = 'superadmin') then raise exception 'Solo superadmin'; end if;
  if p_modo not in ('apagado','sombra','bloqueo') then raise exception 'Modo inválido'; end if;
  update public.whatsapp_config set auditor_modo = p_modo, editado_en = now() where id;
  insert into public.whatsapp_events (conversation_id, actor_id, evento, detalle) values (null, auth.uid(), 'auditor_modo', jsonb_build_object('modo', p_modo));
  return p_modo;
end $$;
revoke all on function public.agente_auditor_modo(text) from public, anon;
grant execute on function public.agente_auditor_modo(text) to authenticated;

-- Vigilancia (cada 15 min): procesos atascados, envíos sin despachar, ejecuciones bloqueadas.
-- Crea un incidente por problema y no duplica mientras el anterior siga abierto.
create or replace function public.agente_vigilancia()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare entr integer; sal integer; bloq integer; liberadas integer;
begin
  select count(*) into entr from public.whatsapp_messages where direccion = 'entrante' and procesado_en is null and creado_en < now() - interval '10 minutes';
  select count(*) into sal from public.whatsapp_messages where direccion = 'saliente' and estado = 'pendiente' and creado_en < now() - interval '10 minutes';
  select count(*) into bloq from public.agente_ejecuciones where estado = 'bloqueado' and actualizado_en < now() - interval '24 hours';
  -- agente_reclamar retoma solas las reservas vencidas; si llevan más de 10 minutos, el proceso no está corriendo.
  select count(*) into liberadas from public.agente_ejecuciones where estado = 'en_ejecucion' and lease_hasta < now() - interval '10 minutes';
  entr := entr + liberadas;
  if entr > 0 and not exists (select 1 from public.agente_incidentes where categoria = 'proceso_atascado' and estado = 'abierto' and creado_en > now() - interval '6 hours') then
    insert into public.agente_incidentes (origen, categoria, severidad, detalle) values ('vigilancia', 'proceso_atascado', 'alta', entr || ' mensajes entrantes sin procesar por más de 10 minutos');
  end if;
  if sal > 0 and not exists (select 1 from public.agente_incidentes where categoria = 'envio_atascado' and estado = 'abierto' and creado_en > now() - interval '6 hours') then
    insert into public.agente_incidentes (origen, categoria, severidad, detalle) values ('vigilancia', 'envio_atascado', 'alta', sal || ' respuestas pendientes de envío por más de 10 minutos');
  end if;
  if bloq > 0 and not exists (select 1 from public.agente_incidentes where categoria = 'ejecucion_bloqueada' and estado = 'abierto' and creado_en > now() - interval '24 hours') then
    insert into public.agente_incidentes (origen, categoria, severidad, detalle) values ('vigilancia', 'ejecucion_bloqueada', 'media', bloq || ' automatizaciones bloqueadas por más de 24 horas');
  end if;
  return jsonb_build_object('entrantes', entr, 'salientes', sal, 'bloqueadas', bloq, 'ejecuciones_detenidas', liberadas);
end $$;
revoke all on function public.agente_vigilancia() from public, anon, authenticated;
grant execute on function public.agente_vigilancia() to service_role;

-- Métricas de un periodo, sin datos personales.
create or replace function public.agente_metricas(p_desde timestamptz, p_hasta timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'conversaciones', (select count(distinct conversation_id) from public.whatsapp_messages where creado_en >= p_desde and creado_en < p_hasta),
    'mensajes_entrantes', (select count(*) from public.whatsapp_messages where direccion = 'entrante' and creado_en >= p_desde and creado_en < p_hasta),
    'mensajes_salientes', (select count(*) from public.whatsapp_messages where direccion = 'saliente' and creado_en >= p_desde and creado_en < p_hasta),
    'envios_fallidos', (select count(*) from public.whatsapp_messages where direccion = 'saliente' and estado in ('fallido','incierto') and creado_en >= p_desde and creado_en < p_hasta),
    'derivaciones', (select count(*) from public.whatsapp_events where evento in ('derivada','handoff','atencion_humana') and creado_en >= p_desde and creado_en < p_hasta),
    'bloqueos_auditor', (select count(*) from public.whatsapp_events where evento = 'auditor_bloqueo' and creado_en >= p_desde and creado_en < p_hasta),
    'incidentes', coalesce((select jsonb_object_agg(categoria, n) from (select categoria, count(*) n from public.agente_incidentes where creado_en >= p_desde and creado_en < p_hasta group by categoria) x), '{}'::jsonb),
    'incidentes_criticos', (select count(*) from public.agente_incidentes where severidad = 'critica' and creado_en >= p_desde and creado_en < p_hasta),
    'memoria_cambios', (select count(*) from public.whatsapp_memoria_cambios where creado_en >= p_desde and creado_en < p_hasta),
    'ejecuciones', coalesce((select jsonb_object_agg(estado, n) from (select estado, count(*) n from public.agente_ejecuciones where creado_en >= p_desde and creado_en < p_hasta group by estado) x), '{}'::jsonb),
    'borradores_pendientes', (select count(*) from public.agente_ejecuciones where estado = 'pendiente_aprobacion'),
    'ejecuciones_bloqueadas', (select count(*) from public.agente_ejecuciones where estado = 'bloqueado'),
    'propuestas_abiertas', (select count(*) from public.agente_propuestas_mejora where estado in ('detectado','propuesto','en_prueba','aprobado')),
    'ia_solicitudes', (select coalesce(sum(solicitudes), 0) from public.whatsapp_ia_cuota where dia >= (p_desde at time zone 'America/Santiago')::date and dia < (p_hasta at time zone 'America/Santiago')::date),
    'ia_limite_diario', 100
  )
$$;
revoke all on function public.agente_metricas(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.agente_metricas(timestamptz, timestamptz) to service_role;

-- Informe del periodo y aviso in-app a los superadmin (sin enviar correos ni WhatsApp).
create or replace function public.agente_informe_generar(p_tipo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_hasta timestamptz; v_desde timestamptz; v_id uuid; m jsonb;
begin
  if p_tipo not in ('diario','semanal') then raise exception 'Tipo inválido'; end if;
  v_hasta := date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago';
  v_desde := v_hasta - case when p_tipo = 'diario' then interval '1 day' else interval '7 days' end;
  m := public.agente_metricas(v_desde, v_hasta);
  insert into public.agente_informes (tipo, desde, hasta, metricas) values (p_tipo, v_desde, v_hasta, m)
  on conflict (tipo, desde) do update set metricas = excluded.metricas, creado_en = now() returning id into v_id;
  insert into public.notificaciones (destinatario_id, tipo, titulo, mensaje)
  select p.id, 'agente_informe', 'Informe ' || p_tipo || ' del agente',
         (m->>'conversaciones') || ' conversaciones, ' || (m->>'incidentes_criticos') || ' incidentes críticos, ' || (m->>'borradores_pendientes') || ' borradores por aprobar.'
  from public.perfiles p where p.activo and p.rol::text = 'superadmin';
  return v_id;
end $$;
revoke all on function public.agente_informe_generar(text) from public, anon, authenticated;
grant execute on function public.agente_informe_generar(text) to service_role;

-- Resumen para el Centro de Inteligencia (administradores).
create or replace function public.agente_resumen()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.whatsapp_es_admin() then raise exception 'Sin permiso'; end if;
  return public.agente_metricas(now() - interval '7 days', now()) || jsonb_build_object(
    'config', (select jsonb_build_object('agente_modo', agente_modo, 'memoria_modo', memoria_modo, 'auditor_modo', auditor_modo, 'agrupacion_activa', agrupacion_activa, 'ia_habilitada', ia_habilitada, 'habilitado', habilitado) from public.whatsapp_config where id),
    'es_superadmin', exists (select 1 from public.perfiles where id = auth.uid() and activo and rol::text = 'superadmin'));
end $$;
revoke all on function public.agente_resumen() from public, anon;
grant execute on function public.agente_resumen() to authenticated;

-- Tareas programadas (horario de Chile vía UTC; pg_cron usa UTC).
select cron.unschedule(jobid) from cron.job where jobname in ('agente-vigilancia','agente-entrenador','agente-informe-diario','agente-informe-semanal');
select cron.schedule('agente-vigilancia', '*/15 * * * *', $$select public.agente_vigilancia()$$);
select cron.schedule('agente-entrenador', '7 * * * *', $$select public.agente_entrenador_ejecutar()$$);
select cron.schedule('agente-informe-diario', '10 11 * * *', $$select public.agente_informe_generar('diario')$$);
select cron.schedule('agente-informe-semanal', '20 11 * * 1', $$select public.agente_informe_generar('semanal')$$);
