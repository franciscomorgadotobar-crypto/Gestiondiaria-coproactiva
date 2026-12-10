CREATE OR REPLACE FUNCTION public.whatsapp_iniciar_cotizacion(p_conv uuid,p_servicio text,p_comuna text DEFAULT NULL,p_intro text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.whatsapp_conversations; actor uuid:=auth.uid(); nombre text; tel text; servicio_nombre text; intro text; mensaje text; v_datos jsonb;
BEGIN
 IF NOT public.whatsapp_es_admin() THEN RAISE EXCEPTION 'Sin permiso'; END IF;
 SELECT * INTO c FROM public.whatsapp_conversations WHERE id=p_conv FOR UPDATE;
 IF c.id IS NULL OR c.estado<>'atencion_humana' OR c.asignado_a IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Toma la conversación antes de iniciar la automatización'; END IF;
 IF c.bitacora_id IS NOT NULL OR c.proveedor_id IS NOT NULL OR c.postulante_id IS NOT NULL OR c.prospecto_id IS NOT NULL THEN RAISE EXCEPTION 'Esta atención ya tiene un registro vinculado. Inicia una nueva consulta para no mezclar datos.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.whatsapp_config WHERE id AND habilitado AND flujo_rapido) THEN RAISE EXCEPTION 'El bot conversacional está deshabilitado'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.whatsapp_messages WHERE conversation_id=c.id AND direccion='entrante' AND creado_en>now()-interval '24 hours') THEN RAISE EXCEPTION 'Fuera de la ventana de 24 horas'; END IF;
 IF EXISTS(SELECT 1 FROM public.whatsapp_messages WHERE conversation_id=c.id AND direccion='saliente' AND estado IN ('pendiente','enviando')) THEN RAISE EXCEPTION 'Hay mensajes pendientes de envío. Intenta nuevamente cuando estén enviados.'; END IF;
 IF EXISTS(SELECT 1 FROM public.whatsapp_messages WHERE conversation_id=c.id AND direccion='entrante' AND procesado_en IS NULL) THEN RAISE EXCEPTION 'Hay mensajes nuevos pendientes de procesar. Revisa la conversación antes de continuar.'; END IF;
 servicio_nombre:=CASE p_servicio WHEN 'administracion' THEN 'Cambio de administración' WHEN 'primera_administracion' THEN 'Primera administración' WHEN 'auditoria' THEN 'Auditoría' WHEN 'asesoria' THEN 'Asesoría' ELSE NULL END;
 IF servicio_nombre IS NULL THEN RAISE EXCEPTION 'Selecciona un servicio válido'; END IF;
 intro:=coalesce(nullif(btrim(p_intro),''),'Perfecto, para preparar una propuesta necesitamos algunos datos de la comunidad.');
 IF length(intro)>600 OR length(coalesce(p_comuna,''))>100 THEN RAISE EXCEPTION 'Datos demasiado extensos'; END IF;
 SELECT nombre_whatsapp,wa_id INTO nombre,tel FROM public.whatsapp_contacts WHERE id=c.contacto_id;
 mensaje:=intro||E'\n\n¿Cuál es el nombre del edificio o comunidad?';
 v_datos:=jsonb_strip_nulls(jsonb_build_object('servicio',p_servicio,'servicio_nombre',servicio_nombre,'comuna',nullif(btrim(p_comuna),''),'nombre',nullif(left(btrim(nombre),160),''),'telefono','+'||tel,'comentario','Solicitud comercial iniciada por administración desde WhatsApp.','automatizacion_manual',true,'last_prompt',jsonb_build_object('text',mensaje)));
 UPDATE public.whatsapp_conversations SET estado='esperando_usuario',motivo='cotizacion',paso_actual='cot_comunidad',datos=v_datos,revision=revision+1,comunidad_id=NULL,unidad_id=NULL,residente_id=NULL,copropietario_id=NULL,validacion='pendiente',ultima_interaccion=now() WHERE id=c.id;
 INSERT INTO public.whatsapp_messages(conversation_id,direccion,tipo,contenido,respuesta,estado,es_bot,autor_id) VALUES(c.id,'saliente','texto',mensaje,jsonb_build_object('text',mensaje),'pendiente',true,actor);
 INSERT INTO public.whatsapp_events(conversation_id,actor_id,evento,detalle) VALUES(c.id,actor,'automatizacion_cotizacion',jsonb_build_object('servicio',p_servicio,'comuna_precargada',nullif(btrim(p_comuna),'') IS NOT NULL));
END; $$;
REVOKE ALL ON FUNCTION public.whatsapp_iniciar_cotizacion(uuid,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.whatsapp_iniciar_cotizacion(uuid,text,text,text) TO authenticated;