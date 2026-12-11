-- Modos del agente de WhatsApp (P0/P1: atención humana y copiloto).
--
-- Global (whatsapp_config.agente_modo, solo superadmin):
--   autonomo   : comportamiento normal.
--   observador : el bot analiza y registra su propuesta, pero no responde.
--   suspendido : el bot no responde ni registra memoria (pausa general).
-- Por conversación (whatsapp_conversations.agente_modo, administradores; null = heredar):
--   autonomo, copiloto (una persona responde; el agente solo extrae datos),
--   observador, suspendido.
-- Con atención humana (derivada / atencion_humana) el modo efectivo es copiloto.
-- Los interruptores se aplican en la base de datos: al confirmar el turno y otra
-- vez justo antes de cada envío.

alter table public.whatsapp_config
  add column if not exists agente_modo text not null default 'autonomo';
alter table public.whatsapp_config drop constraint if exists whatsapp_config_agente_modo_check;
alter table public.whatsapp_config add constraint whatsapp_config_agente_modo_check
  check (agente_modo in ('autonomo', 'observador', 'suspendido'));

alter table public.whatsapp_conversations
  add column if not exists agente_modo text;
alter table public.whatsapp_conversations drop constraint if exists whatsapp_conversations_agente_modo_check;
alter table public.whatsapp_conversations add constraint whatsapp_conversations_agente_modo_check
  check (agente_modo is null or agente_modo in ('autonomo', 'copiloto', 'observador', 'suspendido'));

create or replace function public.whatsapp_modo_efectivo(p_conv uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $function$
  select case
    when g.agente_modo = 'suspendido' or c.agente_modo = 'suspendido' then 'suspendido'
    when g.agente_modo = 'observador' or c.agente_modo = 'observador' then 'observador'
    when c.agente_modo = 'copiloto' or c.estado in ('derivada', 'atencion_humana') then 'copiloto'
    else 'autonomo' end
  from public.whatsapp_conversations c cross join public.whatsapp_config g
  where c.id = p_conv and g.id;
$function$;
revoke all on function public.whatsapp_modo_efectivo(uuid) from public, anon;
grant execute on function public.whatsapp_modo_efectivo(uuid) to authenticated, service_role;

-- Confirmación del lote: como 20261211200000, más los modos sin respuesta.
create or replace function public.whatsapp_process_commit_lote(
  p_token uuid, p_message uuid, p_revision bigint, p_plan jsonb,
  p_agrupados uuid[] default '{}', p_ultimo_orden bigint default null)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_conv uuid;
  v_contacto uuid;
  v_estado text;
  v_revision bigint;
  v_siguiente text;
  v_n integer := 0;
  v_mem jsonb := p_plan->'memoria';
  v_ok integer := 0;
  v_modo text;
begin
  select conversation_id into v_conv from public.whatsapp_messages where id = p_message and direccion = 'entrante';
  if v_conv is null then return false; end if;
  select contacto_id, estado, revision into v_contacto, v_estado, v_revision
    from public.whatsapp_conversations where id = v_conv for update;
  if p_ultimo_orden is not null then
    select tipo into v_siguiente
      from public.whatsapp_messages
     where conversation_id = v_conv and direccion = 'entrante' and procesado_en is null and orden > p_ultimo_orden
     order by orden limit 1;
    if v_siguiente = 'texto' then return false; end if;
  end if;
  v_modo := public.whatsapp_modo_efectivo(v_conv);
  if v_modo in ('observador', 'suspendido', 'copiloto') and v_estado in ('bot', 'esperando_usuario') then
    -- Sin respuesta al cliente: se marca el lote y se deja constancia interna.
    if not exists (select 1 from public.whatsapp_config where id and worker_token = p_token and worker_hasta > now()) then return false; end if;
    if v_revision <> p_revision then return false; end if;
    update public.whatsapp_messages set procesado_en = now()
     where conversation_id = v_conv and direccion = 'entrante' and procesado_en is null
       and (id = p_message or id = any(coalesce(p_agrupados, '{}')));
    get diagnostics v_n = row_count;
    insert into public.whatsapp_events(conversation_id, evento, detalle)
    values (v_conv, case v_modo when 'observador' then 'propuesta_observador' when 'copiloto' then 'copiloto_sin_respuesta' else 'suspendido_sin_respuesta' end,
      jsonb_build_object('principal', p_message, 'mensajes', v_n)
      || case when v_modo = 'observador' then jsonb_build_object('respuestas', p_plan->'replies', 'paso', p_plan->>'step', 'estado', p_plan->>'state', 'accion', p_plan->>'action') else '{}'::jsonb end);
    if coalesce(p_plan#>>'{data,urgente}', 'false') = 'true' then
      insert into public.whatsapp_events(conversation_id, evento, detalle)
      values (v_conv, 'riesgo_sin_respuesta', jsonb_build_object('modo', v_modo, 'principal', p_message));
    end if;
  else
    if not public.whatsapp_process_commit(p_token, p_message, p_revision, p_plan - 'memoria') then return false; end if;
    if coalesce(array_length(p_agrupados, 1), 0) > 0 then
      update public.whatsapp_messages set procesado_en = now()
       where id = any(p_agrupados) and conversation_id = v_conv and direccion = 'entrante' and procesado_en is null;
      get diagnostics v_n = row_count;
      insert into public.whatsapp_events(conversation_id, evento, detalle)
      values (v_conv, 'mensajes_agrupados', jsonb_build_object('cantidad', v_n + 1, 'principal', p_message));
    end if;
  end if;
  if v_modo <> 'suspendido'
     and jsonb_typeof(v_mem) = 'object' and jsonb_typeof(v_mem->'datos') = 'object'
     and (select memoria_modo from public.whatsapp_config where id) in ('sombra', 'activa')
     and not exists (select 1 from public.whatsapp_contactos_prueba t where t.contacto_id = v_contacto and t.activo) then
    update public.whatsapp_contacts
       set memoria = v_mem->'datos', memoria_version = memoria_version + 1, memoria_actualizada_en = now()
     where id = v_contacto and memoria_version = coalesce((v_mem->>'version')::bigint, -1)
       and pg_column_size(v_mem->'datos') <= 65536;
    get diagnostics v_ok = row_count;
    if v_ok = 1 then
      insert into public.whatsapp_memoria_cambios(contacto_id, conversation_id, message_id, ambito, comunidad, campo, valor_anterior, valor_nuevo, estado, version_motor)
      select v_contacto, v_conv, p_message, x->>'ambito', left(x->>'comunidad', 80), left(x->>'campo', 40), x->'anterior', x->'nuevo', x->>'estado', '2.5'
        from jsonb_array_elements(coalesce(v_mem->'cambios', '[]'::jsonb)) x
       where x->>'ambito' in ('contacto', 'comunidad') and x->>'estado' in ('confirmado', 'inferido', 'corregido')
       limit 30;
    else
      insert into public.whatsapp_events(conversation_id, evento, detalle)
      values (v_conv, 'memoria_no_guardada', jsonb_build_object('motivo', 'version', 'principal', p_message));
    end if;
  end if;
  return true;
end;
$function$;
revoke all on function public.whatsapp_process_commit_lote(uuid, uuid, bigint, jsonb, uuid[], bigint) from public, anon, authenticated;
grant execute on function public.whatsapp_process_commit_lote(uuid, uuid, bigint, jsonb, uuid[], bigint) to service_role;

-- Antes de cada envío: igual que la versión vigente, más los modos sin respuesta.
create or replace function public.whatsapp_preparar_envio(p_token uuid, p_message uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare m public.whatsapp_messages;c public.whatsapp_conversations;t text;v_last timestamptz;v_modo text;begin
 if not exists(select 1 from public.whatsapp_config where id and habilitado and worker_token=p_token and worker_hasta>now()) then return null;end if;
 select * into m from public.whatsapp_messages where id=p_message and estado='pendiente';
 if m.id is null then return null;end if;
 select * into c from public.whatsapp_conversations where id=m.conversation_id for update;
 select * into m from public.whatsapp_messages where id=p_message and estado='pendiente' for update;
 if m.id is null then return null;end if;
 if m.es_bot and c.estado='atencion_humana' and coalesce(m.respuesta->>'reentrada','false')<>'true' then update public.whatsapp_messages set estado='cancelado' where id=m.id;return null;end if;
 -- Pausa general, observación o copiloto activados después de encolar: el bot no envía.
 if m.es_bot then
   v_modo:=public.whatsapp_modo_efectivo(c.id);
   if v_modo in ('observador','suspendido') or c.agente_modo='copiloto' then
     update public.whatsapp_messages set estado='cancelado',error_codigo='modo_'||v_modo where id=m.id;
     insert into public.whatsapp_events(conversation_id,evento,detalle) values(c.id,'envio_cancelado_por_modo',jsonb_build_object('modo',v_modo,'mensaje',m.id));
     return null;
   end if;
 end if;
 select max(creado_en) into v_last from public.whatsapp_messages where conversation_id=c.id and direccion='entrante';
 if v_last is null or v_last<=now()-interval '24 hours' then update public.whatsapp_messages set estado='fuera_ventana' where id=m.id;return null;end if;
 select wa_id into t from public.whatsapp_contacts where id=c.contacto_id;
 update public.whatsapp_messages set estado='enviando',lease_hasta=now()+interval '45 seconds' where id=m.id;
 return jsonb_build_object('id',m.id,'to',t,'reply',m.respuesta);
end; $function$;

-- Cambiar el modo de una conversación (administradores). 'heredar' vuelve al global.
create or replace function public.whatsapp_agente_modo(p_conv uuid, p_modo text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_prev text; v_modo text := nullif(p_modo, 'heredar');
begin
  if not public.whatsapp_es_admin() then raise exception 'Sin permiso'; end if;
  if v_modo is not null and v_modo not in ('autonomo', 'copiloto', 'observador', 'suspendido') then raise exception 'Modo no válido'; end if;
  select agente_modo into v_prev from public.whatsapp_conversations where id = p_conv for update;
  if not found then raise exception 'Conversación inexistente'; end if;
  update public.whatsapp_conversations set agente_modo = v_modo, revision = revision + 1 where id = p_conv;
  if v_modo in ('copiloto', 'observador', 'suspendido') then
    update public.whatsapp_messages set estado = 'cancelado', error_codigo = 'modo_' || v_modo
     where conversation_id = p_conv and es_bot and estado = 'pendiente';
  end if;
  insert into public.whatsapp_events(conversation_id, actor_id, evento, detalle)
  values (p_conv, auth.uid(), 'modo_agente', jsonb_build_object('anterior', v_prev, 'nuevo', v_modo));
  return public.whatsapp_modo_efectivo(p_conv);
end;
$function$;
revoke all on function public.whatsapp_agente_modo(uuid, text) from public, anon;
grant execute on function public.whatsapp_agente_modo(uuid, text) to authenticated;

-- Pausa general / observación global (solo superadmin).
create or replace function public.whatsapp_agente_modo_global(p_modo text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_prev text;
begin
  if not exists (select 1 from public.perfiles where id = auth.uid() and activo and rol::text = 'superadmin') then raise exception 'Solo superadmin'; end if;
  if p_modo not in ('autonomo', 'observador', 'suspendido') then raise exception 'Modo no válido'; end if;
  select agente_modo into v_prev from public.whatsapp_config where id for update;
  update public.whatsapp_config set agente_modo = p_modo, editado_en = now() where id;
  insert into public.whatsapp_events(conversation_id, actor_id, evento, detalle)
  values (null, auth.uid(), 'modo_agente_global', jsonb_build_object('anterior', v_prev, 'nuevo', p_modo));
  return p_modo;
end;
$function$;
revoke all on function public.whatsapp_agente_modo_global(text) from public, anon;
grant execute on function public.whatsapp_agente_modo_global(text) to authenticated;

-- Reversión:
--   inmediata: update whatsapp_config set agente_modo='autonomo' where id; update whatsapp_conversations set agente_modo=null;
--   funciones: reaplicar whatsapp_process_commit_lote de 20261211200000 y whatsapp_preparar_envio vigente (0083 + ajustes de producción).
