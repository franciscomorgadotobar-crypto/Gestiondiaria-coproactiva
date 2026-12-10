-- Reentrada sin borrar datos, ni reemplazar las Edge Functions de coexistencia.
DO $patch$
DECLARE d text; a text; b text;
BEGIN
  d:=pg_get_functiondef('public.whatsapp_ingresar(text,text,text,text,text,timestamptz,jsonb)'::regprocedure);
  a:='v_id uuid;';
  b:='v_id uuid; v_cmd text; v_fecha timestamptz; v_reciente boolean; v_libre boolean; v_aviso boolean:=false; v_reinicio boolean:=false; v_retoma boolean:=false; v_reply jsonb;';
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Firma ingreso inesperada'; END IF;
  d:=replace(d,a,b);
  a:=' if v_conv.id is null then';
  b:=$code$
 -- Recheck after locking the contact, so a replay cannot close a second session.
 if exists(select 1 from public.whatsapp_messages where message_id_meta=p_meta_id) then return null; end if;
 v_fecha:=least(p_fecha,now());
 v_cmd:=case when p_tipo in ('texto','interaccion') then lower(translate(btrim(coalesce(p_contenido,'')),'áéíóúÁÉÍÓÚ','aeiouAEIOU')) else '' end;
 if v_conv.id is not null then
   v_reciente:=v_fecha>=date_trunc('second',v_conv.ultima_interaccion) and v_fecha>now()-interval '24 hours';
   v_libre:=not exists(select 1 from public.whatsapp_messages where conversation_id=v_conv.id and estado='enviando' and lease_hasta>now());
   if v_reciente and v_libre and v_conv.estado in ('derivada','atencion_humana') then
     if v_cmd in ('menu','wa_nueva_consulta','nueva consulta','iniciar nueva consulta') then
       update public.whatsapp_messages set estado='cancelado' where conversation_id=v_conv.id and direccion='saliente' and estado='pendiente';
       update public.whatsapp_conversations set estado='cerrada',cerrada_en=now(),revision=revision+1 where id=v_conv.id;
       insert into public.whatsapp_events(conversation_id,evento,detalle) values(v_conv.id,'cerrar',jsonb_build_object('motivo','nueva_consulta_por_contacto'));
       v_conv:=null;
       v_reinicio:=true;
     elsif v_cmd in ('wa_continuar_atencion','wa_hablar_admin') then
       -- The user's choice remains in the existing human queue.
       null;
     elsif (v_conv.estado='derivada' and v_cmd in ('hola','buenos dias','buenas tardes','buenas noches','buenas'))
        or v_fecha-v_conv.ultima_interaccion>=interval '24 hours' then
       v_aviso:=not exists(select 1 from public.whatsapp_messages where conversation_id=v_conv.id and direccion='saliente' and (estado in ('pendiente','enviando') or (respuesta->>'reentrada'='true' and creado_en>now()-interval '2 minutes') or (v_conv.estado='atencion_humana' and not es_bot and estado in ('enviado','entregado','leido') and creado_en>v_fecha-interval '24 hours')));
     end if;
   elsif v_reciente and v_libre and v_conv.estado in ('bot','esperando_usuario') and v_conv.paso_actual not in ('inicio','retomar')
       and v_fecha-v_conv.ultima_interaccion>=interval '24 hours' and p_tipo in ('texto','interaccion')
       and v_cmd not in ('menu','wa_nueva_consulta','nueva consulta','iniciar nueva consulta')
       and not exists(select 1 from public.whatsapp_messages where conversation_id=v_conv.id and ((direccion='saliente' and estado in ('pendiente','enviando')) or (direccion='entrante' and procesado_en is null))) then
     v_retoma:=true;
   end if;
 end if;
 if v_conv.id is null then$code$;
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Ingreso: no se encuentra selección de sesión'; END IF;
  d:=replace(d,a,b);
  a:=' update public.whatsapp_conversations set ultima_interaccion=greatest(ultima_interaccion,least(p_fecha,now())) where id=v_conv.id;';
  b:=$code$
 if v_id is not null and v_aviso then
   v_reply:=jsonb_build_object('text','¡Hola nuevamente! Tu atención anterior sigue registrada. ¿Cómo podemos ayudarte?','choices',jsonb_build_array(jsonb_build_object('id','wa_continuar_atencion','title','Continuar atención'),jsonb_build_object('id','wa_nueva_consulta','title','Nueva consulta'),jsonb_build_object('id','wa_hablar_admin','title','Hablar con admin.')),'reentrada',true);
   insert into public.whatsapp_messages(conversation_id,direccion,tipo,contenido,respuesta,estado,es_bot) values(v_conv.id,'saliente','interaccion',v_reply->>'text',v_reply,'pendiente',true);
 elsif v_id is not null and v_retoma then
   v_reply:=jsonb_build_object('text','Tienes una atención en curso. ¿Deseas continuar o iniciar una nueva consulta?','choices',jsonb_build_array(jsonb_build_object('id','continuar','title','Continuar'),jsonb_build_object('id','menu','title','Nueva consulta')));
   update public.whatsapp_conversations set paso_actual='retomar',datos=datos||jsonb_build_object('resume_step',v_conv.paso_actual,'last_prompt',v_reply),revision=revision+1 where id=v_conv.id;
   update public.whatsapp_messages set procesado_en=now() where id=v_id;
   insert into public.whatsapp_messages(conversation_id,direccion,tipo,contenido,respuesta,estado,es_bot) values(v_conv.id,'saliente','interaccion',v_reply->>'text',v_reply,'pendiente',true);
 end if;
 update public.whatsapp_conversations set ultima_interaccion=greatest(ultima_interaccion,least(p_fecha,now())) where id=v_conv.id;$code$;
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Ingreso: no se encuentra actualización final'; END IF;
  d:=replace(d,a,b);
  -- Normaliza únicamente el comando de nueva consulta al iniciar una sesión nueva;
  -- el menú inicial se produce por el flujo ya desplegado. Conserva texto original.
  EXECUTE d;
  d:=pg_get_functiondef('public.whatsapp_preparar_envio(uuid,uuid)'::regprocedure);
  a:='if m.es_bot and c.estado=''atencion_humana'' then';
  b:='if m.es_bot and c.estado=''atencion_humana'' and coalesce(m.respuesta->>''reentrada'',''false'')<>''true'' then';
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Despacho: condición inesperada'; END IF;
  EXECUTE replace(d,a,b);
  d:=pg_get_functiondef('public.whatsapp_accion(uuid,text,text)'::regprocedure);
  a:=' elsif p_accion=''responder'' then';
  b:=$code$ elsif p_accion='responder' then
   -- A human response supersedes a pending automated reentry prompt.
   update public.whatsapp_messages set estado='cancelado' where conversation_id=c.id and direccion='saliente' and es_bot and estado='pendiente' and respuesta->>'reentrada'='true';$code$;
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'Acciones: condición inesperada'; END IF;
  EXECUTE replace(d,a,b);
END $patch$;
