-- Encender el bot en una conversación desde la bandeja de WhatsApp.
-- Devuelve el chat al bot (lo apaga "Tomar conversación"): el bot retoma desde
-- el saludo cuando la persona vuelva a escribir. No envía nada por sí solo.
create or replace function public.whatsapp_activar_bot(p_conv uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare c public.whatsapp_conversations; v_actor uuid := auth.uid();
begin
  if not public.whatsapp_es_admin() then raise exception 'Sin permiso'; end if;
  select * into c from public.whatsapp_conversations where id = p_conv for update;
  if not found then raise exception 'Conversación inexistente'; end if;
  if c.estado = 'cerrada' then raise exception 'Conversación cerrada'; end if;
  if c.asignado_a is not null and c.asignado_a <> v_actor then
    raise exception 'La atiende otra persona; pide que te la reasigne';
  end if;
  if c.estado in ('derivada', 'atencion_humana') then
    update public.whatsapp_conversations
       set estado = 'bot', paso_actual = 'inicio', motivo = null, datos = '{}'::jsonb,
           asignado_a = null, agente_modo = null, revision = revision + 1
     where id = c.id;
  else
    update public.whatsapp_conversations
       set agente_modo = null, revision = revision + 1
     where id = c.id and agente_modo in ('suspendido', 'copiloto', 'observador');
  end if;
  insert into public.whatsapp_events(conversation_id, actor_id, evento, detalle)
  values (c.id, v_actor, 'activar_bot', jsonb_build_object('estado_anterior', c.estado));
end;
$$;

revoke all on function public.whatsapp_activar_bot(uuid) from public, anon;
grant execute on function public.whatsapp_activar_bot(uuid) to authenticated;
