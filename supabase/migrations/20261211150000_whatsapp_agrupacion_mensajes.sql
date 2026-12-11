-- Agrupación de mensajes entrantes de WhatsApp (P0 del agente).
--
-- Varios textos enviados seguidos por la misma persona forman un solo turno:
-- el worker espera unos segundos de silencio (o un máximo desde el primero),
-- interpreta el conjunto y responde una sola vez. Caso de referencia: "¡Hola!
-- Necesito comunicarme con ustedes." + "Por adm" recibió dos respuestas
-- genéricas el 11-12-2026.
--
-- Reversible: whatsapp_config.agrupacion_activa=false vuelve al proceso de a un
-- mensaje (el worker conserva ese camino sin cambios).

-- Hora real de recepción en el servidor. creado_en guarda la hora informada por
-- Meta (segundos enteros), que puede llegar atrasada.
alter table public.whatsapp_messages
  add column if not exists recibido_en timestamptz default now();

alter table public.whatsapp_config
  add column if not exists agrupacion_activa boolean not null default false,
  add column if not exists agrupar_segundos numeric not null default 5,
  add column if not exists agrupar_max_segundos numeric not null default 15;

alter table public.whatsapp_config drop constraint if exists whatsapp_config_agrupar_segundos_check;
alter table public.whatsapp_config add constraint whatsapp_config_agrupar_segundos_check
  check (agrupar_segundos between 2 and 10 and agrupar_max_segundos between agrupar_segundos and 30);

create index if not exists whatsapp_messages_entrantes_pendientes_idx
  on public.whatsapp_messages (conversation_id, orden)
  where direccion = 'entrante' and procesado_en is null;

-- Próximo lote a procesar.
--   listo=true : el lote cumplió el silencio o la espera máxima; ids en orden.
--   listo=false: no hay lotes listos; se informa el más próximo y cuánto falta.
--   null       : no hay mensajes pendientes o el token no es válido.
-- Un lote son los textos consecutivos al inicio de lo pendiente de una
-- conversación (máximo 10). Un botón o archivo se procesa solo.
create or replace function public.whatsapp_lote_siguiente(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  cfg public.whatsapp_config;
  v_silencio interval;
  v_maximo interval;
  r record;
  v_ids uuid[];
  v_vence timestamptz;
  v_mejor jsonb;
  v_mejor_vence timestamptz;
begin
  select * into cfg from public.whatsapp_config where id;
  if cfg.worker_token is distinct from p_token or cfg.worker_hasta < now() then return null; end if;
  v_silencio := make_interval(secs => cfg.agrupar_segundos);
  v_maximo := make_interval(secs => cfg.agrupar_max_segundos);
  for r in
    select conversation_id,
           min(orden) as primer_orden,
           max(coalesce(recibido_en, creado_en)) as ultimo,
           min(coalesce(recibido_en, creado_en)) as primero
      from public.whatsapp_messages
     where direccion = 'entrante' and procesado_en is null
     group by conversation_id
     order by min(orden)
     limit 50
  loop
    select array_agg(id order by orden) into v_ids
      from (
        select id, orden, tipo,
               row_number() over (order by orden) as rn,
               sum(case when tipo <> 'texto' then 1 else 0 end) over (order by orden) as cortes
          from public.whatsapp_messages
         where conversation_id = r.conversation_id and direccion = 'entrante' and procesado_en is null
         order by orden
         limit 10
      ) x
     where (rn = 1) or (cortes = 0);
    v_vence := least(r.ultimo + v_silencio, r.primero + v_maximo);
    if v_vence <= now() then
      return jsonb_build_object('listo', true, 'conversation_id', r.conversation_id, 'ids', to_jsonb(v_ids));
    end if;
    if v_mejor is null or v_vence < v_mejor_vence then
      v_mejor_vence := v_vence;
      v_mejor := jsonb_build_object('listo', false, 'conversation_id', r.conversation_id, 'ids', to_jsonb(v_ids),
        'espera_ms', ceil(extract(epoch from (v_vence - now())) * 1000)::bigint);
    end if;
  end loop;
  return v_mejor;
end;
$function$;

-- Confirma un lote: aplica el plan sobre el mensaje principal con la misma
-- función de siempre y marca el resto del lote como procesado, todo en una
-- transacción. Si llegó otro texto inmediatamente después del lote mientras se
-- preparaba la respuesta, no confirma nada (el worker vuelve a armar el lote).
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
  v_siguiente text;
  v_n integer := 0;
begin
  select conversation_id into v_conv from public.whatsapp_messages where id = p_message and direccion = 'entrante';
  if v_conv is null then return false; end if;
  perform 1 from public.whatsapp_conversations where id = v_conv for update;
  if p_ultimo_orden is not null then
    select tipo into v_siguiente
      from public.whatsapp_messages
     where conversation_id = v_conv and direccion = 'entrante' and procesado_en is null and orden > p_ultimo_orden
     order by orden limit 1;
    if v_siguiente = 'texto' then return false; end if;
  end if;
  if not public.whatsapp_process_commit(p_token, p_message, p_revision, p_plan) then return false; end if;
  if coalesce(array_length(p_agrupados, 1), 0) > 0 then
    update public.whatsapp_messages set procesado_en = now()
     where id = any(p_agrupados) and conversation_id = v_conv and direccion = 'entrante' and procesado_en is null;
    get diagnostics v_n = row_count;
    insert into public.whatsapp_events(conversation_id, evento, detalle)
    values (v_conv, 'mensajes_agrupados', jsonb_build_object('cantidad', v_n + 1, 'principal', p_message));
  end if;
  return true;
end;
$function$;

revoke all on function public.whatsapp_lote_siguiente(uuid) from public, anon, authenticated;
revoke all on function public.whatsapp_process_commit_lote(uuid, uuid, bigint, jsonb, uuid[], bigint) from public, anon, authenticated;
grant execute on function public.whatsapp_lote_siguiente(uuid) to service_role;
grant execute on function public.whatsapp_process_commit_lote(uuid, uuid, bigint, jsonb, uuid[], bigint) to service_role;

-- Reversión:
--   update public.whatsapp_config set agrupacion_activa=false where id;
--   drop function if exists public.whatsapp_process_commit_lote(uuid, uuid, bigint, jsonb, uuid[], bigint);
--   drop function if exists public.whatsapp_lote_siguiente(uuid);
--   (las columnas nuevas son aditivas y pueden quedarse)
