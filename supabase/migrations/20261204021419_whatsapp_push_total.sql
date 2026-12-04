create or replace function public.whatsapp_push_total(p_usuario uuid)
returns bigint language sql stable security invoker set search_path=public as $$
select count(*) from public.whatsapp_messages m left join public.whatsapp_lecturas l on l.usuario_id=p_usuario and l.conversation_id=m.conversation_id
where m.direccion='entrante' and m.orden>coalesce(l.ultimo_orden,0)
$$;
revoke all on function public.whatsapp_push_total(uuid) from public,anon,authenticated;
grant execute on function public.whatsapp_push_total(uuid) to service_role;;
