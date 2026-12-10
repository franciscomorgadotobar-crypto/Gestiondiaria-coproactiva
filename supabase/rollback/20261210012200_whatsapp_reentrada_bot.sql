-- Reversión: definiciones previas de producción. Usar solo si no hubo cambios posteriores en estas funciones.
BEGIN;
CREATE OR REPLACE FUNCTION public.whatsapp_accion(p_conv uuid, p_accion text, p_valor text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

CREATE OR REPLACE FUNCTION public.whatsapp_ingresar(p_wa_id text, p_nombre text, p_meta_id text, p_tipo text, p_contenido text, p_fecha timestamp with time zone, p_metadatos jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_contact public.whatsapp_contacts; v_conv public.whatsapp_conversations; v_id uuid;
begin
 if not (select habilitado from public.whatsapp_config where id) then raise exception 'Canal deshabilitado'; end if;
 if p_wa_id !~ '^[0-9]{8,15}$' or nullif(p_meta_id,'') is null then raise exception 'Evento inválido'; end if;
 if p_metadatos - array['mime_type','filename','media_id'] <> '{}'::jsonb then raise exception 'Solo metadatos de adjuntos'; end if;
 if p_metadatos ? 'media_id' and coalesce(p_metadatos->>'media_id','') !~ '^[0-9]{5,30}$' then raise exception 'Identificador de archivo inválido'; end if;
 if exists(select 1 from public.whatsapp_messages where message_id_meta=p_meta_id) then return null; end if;
 insert into public.whatsapp_contacts(wa_id,telefono,nombre_whatsapp,ultimo_contacto) values(p_wa_id,'+'||p_wa_id,left(p_nombre,120),least(p_fecha,now()))
 on conflict(wa_id) do update set ultimo_contacto=greatest(whatsapp_contacts.ultimo_contacto,excluded.ultimo_contacto),nombre_whatsapp=coalesce(excluded.nombre_whatsapp,whatsapp_contacts.nombre_whatsapp)
 returning * into v_contact;
 select * into v_conv from public.whatsapp_conversations where contacto_id=v_contact.id and estado<>'cerrada' for update;
 if v_conv.id is null then
   insert into public.whatsapp_conversations(contacto_id) values(v_contact.id) returning * into v_conv;
   insert into public.whatsapp_events(conversation_id,evento) values(v_conv.id,'iniciada');
 end if;
 insert into public.whatsapp_messages(conversation_id,message_id_meta,direccion,tipo,contenido,metadatos,creado_en)
 values(v_conv.id,p_meta_id,'entrante',p_tipo,case when p_tipo in ('texto','interaccion') then left(p_contenido,3500) else '[Adjunto recibido: '||p_tipo||']' end,p_metadatos,least(p_fecha,now()))
 on conflict(message_id_meta) do nothing returning id into v_id;
 update public.whatsapp_conversations set ultima_interaccion=greatest(ultima_interaccion,least(p_fecha,now())) where id=v_conv.id;
 return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.whatsapp_preparar_envio(p_token uuid, p_message uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.whatsapp_messages;c public.whatsapp_conversations;t text;v_last timestamptz;begin
 if not exists(select 1 from public.whatsapp_config where id and habilitado and worker_token=p_token and worker_hasta>now()) then return null;end if;
 select * into m from public.whatsapp_messages where id=p_message and estado='pendiente';
 if m.id is null then return null;end if;
 select * into c from public.whatsapp_conversations where id=m.conversation_id for update;
 select * into m from public.whatsapp_messages where id=p_message and estado='pendiente' for update;
 if m.id is null then return null;end if;
 -- Final bot acknowledgements were queued by the same transactional handoff;
 -- any subsequent human action cancels those before a dispatch can begin.
 if m.es_bot and c.estado='atencion_humana' then update public.whatsapp_messages set estado='cancelado' where id=m.id;return null;end if;
 select max(creado_en) into v_last from public.whatsapp_messages where conversation_id=c.id and direccion='entrante';
 if v_last is null or v_last<=now()-interval '24 hours' then update public.whatsapp_messages set estado='fuera_ventana' where id=m.id;return null;end if;
 select wa_id into t from public.whatsapp_contacts where id=c.contacto_id;
 update public.whatsapp_messages set estado='enviando',lease_hasta=now()+interval '45 seconds' where id=m.id;
 return jsonb_build_object('id',m.id,'to',t,'reply',m.respuesta);
end; $function$;
COMMIT;
