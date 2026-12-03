-- Recepción WhatsApp: reabrir una conversación cerrada desde la bandeja.
-- Queda en atención humana asignada a quien la reabre (el bot no responde).
-- Si el contacto ya inició otra conversación, no se reabre la anterior.
create or replace function public.whatsapp_accion(p_conv uuid, p_accion text, p_valor text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare c public.whatsapp_conversations;v_actor uuid:=auth.uid();v_target uuid;v_correlativo text; begin
 if not public.whatsapp_es_admin() then raise exception 'Sin permiso';end if;
 select * into c from public.whatsapp_conversations where id=p_conv for update;
 if c.id is null then raise exception 'Conversación inexistente';end if;
 if p_accion in ('tomar','reasignar','cerrar') and exists(select 1 from public.whatsapp_messages where conversation_id=c.id and estado='enviando' and lease_hasta>now()) then raise exception 'Hay un envío en curso. Intenta nuevamente en unos segundos.';end if;
 if p_accion='tomar' then
   if c.estado='cerrada' then raise exception 'Conversación cerrada';end if;
   if c.asignado_a is not null and c.asignado_a<>v_actor then raise exception 'Ya tiene responsable; usa Reasignar';end if;
   update public.whatsapp_conversations set estado='atencion_humana',asignado_a=v_actor,revision=revision+1 where id=c.id;
 elsif p_accion='reasignar' then
   if c.estado='cerrada' then raise exception 'Conversación cerrada';end if;
   v_target:=p_valor::uuid;
   if not exists(select 1 from public.perfiles where id=v_target and activo and rol::text in ('admin','superadmin')) then raise exception 'Responsable no válido';end if;
   update public.whatsapp_conversations set estado='atencion_humana',asignado_a=v_target,revision=revision+1 where id=c.id;
 elsif p_accion='cerrar' then
   update public.whatsapp_conversations set estado='cerrada',cerrada_en=now(),revision=revision+1 where id=c.id;
 elsif p_accion='reabrir' then
   if c.estado<>'cerrada' then raise exception 'La conversación ya está abierta';end if;
   if exists(select 1 from public.whatsapp_conversations where contacto_id=c.contacto_id and estado<>'cerrada' and id<>c.id) then
     raise exception 'Este contacto tiene otra conversación abierta; atiéndela en esa conversación';
   end if;
   update public.whatsapp_conversations set estado='atencion_humana',asignado_a=v_actor,cerrada_en=null,revision=revision+1 where id=c.id;
 elsif p_accion='responder' then
   if c.estado<>'atencion_humana' or c.asignado_a<>v_actor then raise exception 'Toma la conversación antes de responder';end if;
   if nullif(btrim(p_valor),'') is null or length(p_valor)>3500 then raise exception 'Mensaje no válido';end if;
   if not exists(select 1 from public.whatsapp_messages where conversation_id=c.id and direccion='entrante' and creado_en>now()-interval '24 hours') then raise exception 'Fuera de la ventana de 24 horas';end if;
   insert into public.whatsapp_messages(conversation_id,direccion,tipo,contenido,respuesta,estado,autor_id)
   values(c.id,'saliente','texto',p_valor,jsonb_build_object('text',p_valor),'pendiente',v_actor);
 elsif p_accion='crear_bitacora' then
   if c.estado<>'atencion_humana' or c.asignado_a<>v_actor then raise exception 'Toma la conversación antes de registrar';end if;
   v_correlativo:=public.whatsapp_registrar_bitacora(c.id,v_actor);
 else raise exception 'Acción no válida';end if;
 if p_accion in ('tomar','reasignar','cerrar') then
   update public.whatsapp_messages set estado='cancelado' where conversation_id=c.id and estado='pendiente' and (es_bot or p_accion in ('cerrar','reasignar'));
   update public.whatsapp_messages set procesado_en=now() where conversation_id=c.id and direccion='entrante' and procesado_en is null;
 end if;
 insert into public.whatsapp_events(conversation_id,actor_id,evento,detalle) values(c.id,v_actor,p_accion,jsonb_build_object('responsable',v_target));
end; $function$;
