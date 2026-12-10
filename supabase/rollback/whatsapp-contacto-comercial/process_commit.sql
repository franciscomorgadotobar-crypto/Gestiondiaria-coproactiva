CREATE OR REPLACE FUNCTION public.whatsapp_process_commit(p_token uuid, p_message uuid, p_revision bigint, p_plan jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.whatsapp_messages; c public.whatsapp_conversations; d jsonb:=p_plan->'data'; ctx jsonb; cfg public.whatsapp_config; r jsonb; v_correlativo text; v_prospect uuid; v_tel text; v_ref uuid; v_nombre_wa text;
begin
 select * into cfg from public.whatsapp_config where id;
 if cfg.worker_token is distinct from p_token or cfg.worker_hasta<now() then return false;end if;
 select * into m from public.whatsapp_messages where id=p_message and direccion='entrante';
 if m.id is null or m.procesado_en is not null then return false;end if;
 select * into c from public.whatsapp_conversations where id=m.conversation_id for update;
 select * into m from public.whatsapp_messages where id=p_message for update;
 if m.procesado_en is not null then return false;end if;
 if c.estado in ('derivada','atencion_humana','cerrada') then
   update public.whatsapp_messages set procesado_en=now() where id=m.id;return true;
 end if;
 if c.revision<>p_revision then return false;end if;
 if exists(select 1 from public.whatsapp_contactos_prueba t where t.contacto_id=c.contacto_id and t.activo) then
   d:=coalesce(d,'{}'::jsonb)||jsonb_build_object('modo_prueba',true);
   -- Never accept a simulated context as an actual identity.
   d:=d-'context'-'contexts';
   p_plan:=jsonb_set(p_plan,'{data}',d);
   if p_plan->>'action' is not null or p_plan->>'state'='derivada' then
     p_plan:=p_plan||jsonb_build_object('action',null,'state','cerrada','step','fin','replies',
       jsonb_build_array(jsonb_build_object('text',case when coalesce(d->>'urgente','false')='true'
          then 'MODO PRUEBA: derivación de riesgo simulada. En una emergencia real contacta a los servicios de emergencia. No se creó ninguna solicitud real.'
          else 'MODO PRUEBA: atención simulada correctamente. No se creó ningún registro real. Escribe Hola para volver a probar.' end)));
   end if;
 end if;
 ctx:=d->'context';
 select wa_id, nombre_whatsapp into v_tel, v_nombre_wa from public.whatsapp_contacts where id=c.contacto_id;
 if ctx is not null and ctx<>'null'::jsonb and not exists(select 1 from jsonb_array_elements(public.whatsapp_contextos(v_tel)) x where x->>'unidad_id'=ctx->>'unidad_id') then
   ctx:=null; d:=d-'context';
   p_plan:=p_plan||jsonb_build_object('state','derivada','step','humano','action','revision');
 end if;
 update public.whatsapp_conversations set motivo=p_plan->>'motive',estado=p_plan->>'state',paso_actual=p_plan->>'step',datos=d,revision=revision+1,
   comunidad_id=case when ctx is not null then (ctx->>'comunidad_id')::uuid else comunidad_id end,
   unidad_id=case when ctx is not null then (ctx->>'unidad_id')::uuid else unidad_id end,
   residente_id=case when ctx is not null then (ctx->>'residente_id')::uuid else residente_id end,
   copropietario_id=case when ctx is not null then (ctx->>'copropietario_id')::uuid else copropietario_id end,
   validacion=case when ctx is not null then 'telefono' else validacion end,
   cerrada_en=case when p_plan->>'state'='cerrada' then now() else null end where id=c.id;
 if p_plan->>'action'='bitacora' then
   v_correlativo:=public.whatsapp_registrar_bitacora(c.id,cfg.responsable_recepcion);
   p_plan:=jsonb_set(p_plan,'{replies}',jsonb_build_array(jsonb_build_object('text','Solicitud registrada: '||v_correlativo||'. Administración la revisará.')));
 elsif p_plan->>'action'='prospecto' then
   perform pg_advisory_xact_lock(hashtextextended('wa-prospecto:'||v_tel||':'||lower(btrim(d->>'comunidad')),0));
   select id into v_prospect from public.prospectos where public.whatsapp_telefono(telefono)=v_tel and lower(btrim(nombre_condominio))=lower(btrim(d->>'comunidad')) order by creado_en limit 1 for update;
   if v_prospect is null then
     insert into public.prospectos(nombre_condominio,comuna,unidades,nombre_contacto,telefono,email,tipo_servicio,fuente,observaciones)
     values(d->>'comunidad',d->>'comuna',(d->>'unidades')::integer,d->>'nombre','+'||v_tel,d->>'email',(d->>'servicio')::public.tipo_servicio,'WhatsApp',concat_ws(E'\n','Solicitud WhatsApp · '||c.id::text,d->>'comentario')) returning id into v_prospect;
   else
     update public.prospectos set observaciones=concat_ws(E'\n',observaciones,'Solicitud WhatsApp · '||c.id::text||' · '||(d->>'servicio_nombre'),d->>'comentario'),fecha_ultima_interaccion=now(),editado_en=now() where id=v_prospect;
   end if;
   update public.whatsapp_conversations set prospecto_id=v_prospect where id=c.id;
   insert into public.whatsapp_events(conversation_id,evento,detalle) values(c.id,'prospecto_vinculado',jsonb_build_object('prospecto_id',v_prospect));
   p_plan:=jsonb_set(p_plan,'{replies}',jsonb_build_array(jsonb_build_object('text','Recibimos tu solicitud de cotización. Te contactaremos.')));
 elsif p_plan->>'action'='postulante' then
   perform pg_advisory_xact_lock(hashtextextended('wa-postulante:'||v_tel,0));
   select id into v_ref from public.postulantes where public.whatsapp_telefono(telefono)=v_tel order by creado_en desc limit 1 for update;
   if v_ref is null then
     insert into public.postulantes(nombre,telefono,comuna,cargo_propuesto,estado,origen,notas,fecha_postulacion,tiene_cv_adjunto)
     values(left(coalesce(nullif(btrim(d->>'nombre'),''),v_nombre_wa,'Sin nombre'),160),'+'||v_tel,left(d->>'comuna',120),left(d->>'area',120),'nuevo','whatsapp','Postulación por WhatsApp · conversación '||c.id::text,now(),false)
     returning id into v_ref;
   else
     update public.postulantes set nombre=coalesce(nullif(btrim(d->>'nombre'),''),nombre),comuna=coalesce(nullif(d->>'comuna',''),comuna),cargo_propuesto=coalesce(nullif(d->>'area',''),cargo_propuesto),
       notas=concat_ws(E'\n',notas,'Nueva postulación por WhatsApp · '||coalesce(d->>'area','')||' · conversación '||c.id::text) where id=v_ref;
   end if;
   update public.whatsapp_conversations set postulante_id=v_ref where id=c.id;
   insert into public.whatsapp_events(conversation_id,evento,detalle) values(c.id,'postulante_registrado',jsonb_build_object('postulante_id',v_ref));
 elsif p_plan->>'action'='proveedor' then
   perform pg_advisory_xact_lock(hashtextextended('wa-proveedor:'||v_tel,0));
   select id into v_ref from public.proveedores
    where public.whatsapp_telefono(telefono)=v_tel or (nullif(btrim(d->>'empresa'),'') is not null and lower(btrim(empresa))=lower(btrim(d->>'empresa')))
    order by creado_en limit 1 for update;
   if v_ref is null then
     insert into public.proveedores(empresa,contacto_nombre,telefono,rubro,servicios,estado,origen,tipo_registro,notas,fecha_contacto)
     values(left(coalesce(nullif(btrim(d->>'empresa'),''),v_nombre_wa,'Sin nombre'),200),left(v_nombre_wa,160),'+'||v_tel,left(d->>'servicio',200),left(d->>'servicio',1000),'nuevo','whatsapp','empresa','Registro por WhatsApp · conversación '||c.id::text,now())
     returning id into v_ref;
   else
     update public.proveedores set telefono=coalesce(telefono,'+'||v_tel),fecha_contacto=now(),
       notas=concat_ws(E'\n',notas,'Contacto por WhatsApp · '||coalesce(d->>'servicio','')||' · conversación '||c.id::text) where id=v_ref;
   end if;
   insert into public.proveedor_interacciones(proveedor_id,canal,detalle) values(v_ref,'whatsapp','Contacto por el bot de WhatsApp. Servicio: '||coalesce(d->>'servicio','sin detalle')||'. Conversación '||c.id::text);
   update public.whatsapp_conversations set proveedor_id=v_ref where id=c.id;
   insert into public.whatsapp_events(conversation_id,evento,detalle) values(c.id,'proveedor_registrado',jsonb_build_object('proveedor_id',v_ref));
 elsif p_plan->>'action'='revision' then
   p_plan:=jsonb_set(p_plan,'{replies}',jsonb_build_array(jsonb_build_object('text','Recibimos tu solicitud. Administración revisará tus datos y la gestionará.')));
 end if;
 if p_plan->>'state' in ('derivada','cerrada') then
   update public.whatsapp_messages set estado='cancelado' where conversation_id=c.id and es_bot and estado='pendiente';
 end if;
 for r in select value from jsonb_array_elements(coalesce(p_plan->'replies','[]')) loop
   insert into public.whatsapp_messages(conversation_id,direccion,tipo,contenido,respuesta,estado,es_bot)
   values(c.id,'saliente',case when r ? 'choices' then 'interaccion' else 'texto' end,r->>'text',r,'pendiente',true);
 end loop;
 update public.whatsapp_messages set procesado_en=now() where id=m.id;
 if p_plan->>'state' in ('derivada','cerrada') then
   insert into public.whatsapp_events(conversation_id,evento,detalle) values(c.id,p_plan->>'state',jsonb_build_object('bot',true,'paso',p_plan->>'step'));
 end if;
 return true;
end; $function$;
