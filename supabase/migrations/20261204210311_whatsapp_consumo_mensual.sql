create or replace function public.whatsapp_consumo_mensual(p_mes date default null)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare
  v_mes date := date_trunc('month',coalesce(p_mes,(now() at time zone 'America/Santiago')::date))::date;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_result jsonb;
begin
  if not public.whatsapp_es_admin() then raise exception 'Sin permiso' using errcode='42501'; end if;
  if v_mes < date '2026-10-01' or v_mes > date_trunc('month',now() at time zone 'America/Santiago')::date then
    raise exception 'Mes fuera del periodo disponible';
  end if;
  v_inicio := v_mes::timestamp at time zone 'America/Santiago';
  v_fin := (v_mes+interval '1 month') at time zone 'America/Santiago';
  with mensajes as (
    select m.direccion,m.estado,m.es_bot,m.autor_id,m.tipo,m.message_id_meta,
      left(t.wa_id,2)='56' as chile,
      (m.es_bot or m.autor_id is not null) as api
    from public.whatsapp_messages m
    join public.whatsapp_conversations c on c.id=m.conversation_id
    join public.whatsapp_contacts t on t.id=c.contacto_id
    where m.creado_en>=v_inicio and m.creado_en<v_fin
  ), clasificados as (
    select *, direccion='saliente' and api and message_id_meta is not null
      and estado in ('entregado','leido') and tipo in ('texto','interaccion','imagen','documento','audio','video','sticker') as servicio_entregado
    from mensajes
  )
  select jsonb_build_object(
    'mes',v_mes,'zona_horaria','America/Santiago','actualizado_en',now(),
    'recibidos',count(*) filter(where direccion='entrante'),
    'bot_entregados',count(*) filter(where servicio_entregado and es_bot),
    'administracion_entregados',count(*) filter(where servicio_entregado and not es_bot),
    'otros_mercados',count(*) filter(where servicio_entregado and chile is not true),
    'telefono',count(*) filter(where direccion='saliente' and not api and message_id_meta is not null),
    'api_sin_confirmar',count(*) filter(where direccion='saliente' and api and estado in ('pendiente','enviando','enviado','incierto')),
    'api_fallidos',count(*) filter(where direccion='saliente' and api and estado in ('fallido','cancelado')),
    'api_no_clasificados',count(*) filter(where direccion='saliente' and api and estado in ('entregado','leido') and not servicio_entregado)
  ) into v_result from clasificados;
  return v_result;
end $$;
revoke all on function public.whatsapp_consumo_mensual(date) from public,anon;
grant execute on function public.whatsapp_consumo_mensual(date) to authenticated;;
