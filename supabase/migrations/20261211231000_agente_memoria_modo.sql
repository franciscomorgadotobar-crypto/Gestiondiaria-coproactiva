-- Control CEO: interruptor de la memoria por contacto (superadmin), con traza.
create or replace function public.agente_memoria_modo(p_modo text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.perfiles where id = auth.uid() and activo and rol::text = 'superadmin') then raise exception 'Solo superadmin'; end if;
  if p_modo not in ('apagada','sombra','activa') then raise exception 'Modo inválido'; end if;
  update public.whatsapp_config set memoria_modo = p_modo, editado_en = now() where id;
  insert into public.whatsapp_events (conversation_id, actor_id, evento, detalle) values (null, auth.uid(), 'memoria_modo', jsonb_build_object('modo', p_modo));
  return p_modo;
end $$;
revoke all on function public.agente_memoria_modo(text) from public, anon;
grant execute on function public.agente_memoria_modo(text) to authenticated;
