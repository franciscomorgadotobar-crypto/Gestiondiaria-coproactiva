-- Al encender el bot se conserva también el tema pendiente (descripción, tema, casa o
-- depto y categoría), para que un mensaje suelto que quedó en cola, como el correo que
-- dejó el cliente, no reinicie la conversación.
create or replace function public.whatsapp_activar_bot(p_conv uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare c public.whatsapp_conversations; v_actor uuid := auth.uid(); v_ultima_salida timestamptz; v_retomados int := 0;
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
       set estado = 'bot', paso_actual = 'inicio', motivo = null,
           datos = coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(coalesce(c.datos, '{}'::jsonb)) e
                              where e.key in ('servicio','servicio_nombre','comunidad','comuna','direccion','unidades','nombre','email',
                                              'descripcion','tema','unidad','categoria','categoria_nombre')), '{}'::jsonb)
                   || '{"retomado": true}'::jsonb,
           asignado_a = null, agente_modo = null, revision = revision + 1
     where id = c.id;
  else
    update public.whatsapp_conversations
       set agente_modo = null, revision = revision + 1
     where id = c.id and agente_modo in ('suspendido', 'copiloto', 'observador');
  end if;
  select max(creado_en) into v_ultima_salida from public.whatsapp_messages
   where conversation_id = c.id and direccion = 'saliente' and estado <> 'cancelado';
  update public.whatsapp_messages set procesado_en = null
   where conversation_id = c.id and direccion = 'entrante' and procesado_en is not null
     and creado_en > now() - interval '24 hours'
     and creado_en > coalesce(v_ultima_salida, '-infinity'::timestamptz);
  get diagnostics v_retomados = row_count;
  insert into public.whatsapp_events(conversation_id, actor_id, evento, detalle)
  values (c.id, v_actor, 'activar_bot', jsonb_build_object('estado_anterior', c.estado, 'mensajes_retomados', v_retomados));
end;
$$;

revoke all on function public.whatsapp_activar_bot(uuid) from public, anon;
grant execute on function public.whatsapp_activar_bot(uuid) to authenticated;
