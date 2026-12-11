-- Memoria estructurada por contacto de WhatsApp (P0 del agente, motor 2.4).
--
-- La identidad es el número (whatsapp_contacts, un chat por número desde #178).
-- La memoria guarda datos de la persona (nombre, correo, rol) y, por separado,
-- datos de cada comunidad (nombre, dirección, comuna, unidades), cada uno con
-- estado, fuente, mensaje, fecha y versión. Cada cambio queda auditado en
-- whatsapp_memoria_cambios; una corrección reemplaza el dato sin borrar el anterior.
--
-- Interruptor whatsapp_config.memoria_modo:
--   'apagada' (por defecto): nada cambia.
--   'sombra' : registra memoria y auditoría, pero el bot no la usa al responder.
--   'activa' : además reutiliza los datos confirmados y no los vuelve a pedir.
-- La memoria se guarda en la misma transacción que confirma el lote, por lo que
-- solo opera con agrupacion_activa=true.

alter table public.whatsapp_contacts
  add column if not exists memoria jsonb not null default '{}'::jsonb,
  add column if not exists memoria_version bigint not null default 0,
  add column if not exists memoria_actualizada_en timestamptz;

alter table public.whatsapp_contacts drop constraint if exists whatsapp_contacts_memoria_check;
alter table public.whatsapp_contacts add constraint whatsapp_contacts_memoria_check
  check (jsonb_typeof(memoria) = 'object' and pg_column_size(memoria) <= 65536);

alter table public.whatsapp_config
  add column if not exists memoria_modo text not null default 'apagada';
alter table public.whatsapp_config drop constraint if exists whatsapp_config_memoria_modo_check;
alter table public.whatsapp_config add constraint whatsapp_config_memoria_modo_check
  check (memoria_modo in ('apagada', 'sombra', 'activa'));

create table if not exists public.whatsapp_memoria_cambios (
  id bigint generated always as identity primary key,
  contacto_id uuid not null references public.whatsapp_contacts(id),
  conversation_id uuid references public.whatsapp_conversations(id),
  message_id uuid references public.whatsapp_messages(id),
  ambito text not null check (ambito in ('contacto', 'comunidad')),
  comunidad text,
  campo text not null,
  valor_anterior jsonb,
  valor_nuevo jsonb,
  estado text not null check (estado in ('confirmado', 'inferido', 'corregido')),
  version_motor text,
  creado_en timestamptz not null default now()
);
create index if not exists whatsapp_memoria_cambios_contacto_idx
  on public.whatsapp_memoria_cambios (contacto_id, creado_en desc);

alter table public.whatsapp_memoria_cambios enable row level security;
drop policy if exists whatsapp_memoria_cambios_read on public.whatsapp_memoria_cambios;
create policy whatsapp_memoria_cambios_read on public.whatsapp_memoria_cambios
  for select to authenticated using (public.whatsapp_es_admin());
revoke all on public.whatsapp_memoria_cambios from public, anon, authenticated;
grant select on public.whatsapp_memoria_cambios to authenticated;
grant all on public.whatsapp_memoria_cambios to service_role;
grant usage, select on sequence public.whatsapp_memoria_cambios_id_seq to service_role;

-- Igual que la versión de #182, más el guardado de memoria en la misma transacción.
-- p_plan->'memoria' = {version, datos, cambios[]}. El contacto se obtiene en el
-- servidor desde la conversación; nunca se acepta desde el plan. Si la versión
-- no coincide (otro proceso la cambió), no se pisa: se registra un evento.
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
  v_siguiente text;
  v_n integer := 0;
  v_mem jsonb := p_plan->'memoria';
  v_ok integer := 0;
begin
  select conversation_id into v_conv from public.whatsapp_messages where id = p_message and direccion = 'entrante';
  if v_conv is null then return false; end if;
  select contacto_id into v_contacto from public.whatsapp_conversations where id = v_conv for update;
  if p_ultimo_orden is not null then
    select tipo into v_siguiente
      from public.whatsapp_messages
     where conversation_id = v_conv and direccion = 'entrante' and procesado_en is null and orden > p_ultimo_orden
     order by orden limit 1;
    if v_siguiente = 'texto' then return false; end if;
  end if;
  if not public.whatsapp_process_commit(p_token, p_message, p_revision, p_plan - 'memoria') then return false; end if;
  if coalesce(array_length(p_agrupados, 1), 0) > 0 then
    update public.whatsapp_messages set procesado_en = now()
     where id = any(p_agrupados) and conversation_id = v_conv and direccion = 'entrante' and procesado_en is null;
    get diagnostics v_n = row_count;
    insert into public.whatsapp_events(conversation_id, evento, detalle)
    values (v_conv, 'mensajes_agrupados', jsonb_build_object('cantidad', v_n + 1, 'principal', p_message));
  end if;
  if jsonb_typeof(v_mem) = 'object' and jsonb_typeof(v_mem->'datos') = 'object'
     and (select memoria_modo from public.whatsapp_config where id) in ('sombra', 'activa')
     and not exists (select 1 from public.whatsapp_contactos_prueba t where t.contacto_id = v_contacto and t.activo) then
    update public.whatsapp_contacts
       set memoria = v_mem->'datos', memoria_version = memoria_version + 1, memoria_actualizada_en = now()
     where id = v_contacto and memoria_version = coalesce((v_mem->>'version')::bigint, -1)
       and pg_column_size(v_mem->'datos') <= 65536;
    get diagnostics v_ok = row_count;
    if v_ok = 1 then
      insert into public.whatsapp_memoria_cambios(contacto_id, conversation_id, message_id, ambito, comunidad, campo, valor_anterior, valor_nuevo, estado, version_motor)
      select v_contacto, v_conv, p_message, x->>'ambito', left(x->>'comunidad', 80), left(x->>'campo', 40), x->'anterior', x->'nuevo', x->>'estado', '2.4'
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

-- Reversión:
--   inmediata: update public.whatsapp_config set memoria_modo='apagada' where id;
--   función:   volver a aplicar whatsapp_process_commit_lote de 20261211150000_whatsapp_agrupacion_mensajes.sql
--   (columnas y tabla nuevas son aditivas; pueden quedarse o eliminarse después)
