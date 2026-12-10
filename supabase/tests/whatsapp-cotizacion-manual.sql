BEGIN;
DO $test$
DECLARE actor uuid; mid uuid; cid uuid; v public.whatsapp_conversations;
BEGIN
 SELECT id INTO actor FROM public.perfiles WHERE activo AND rol::text='superadmin' LIMIT 1;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 mid:=public.whatsapp_ingresar('999'||lpad((floor(random()*1000000000))::bigint::text,9,'0'),'Persona ficticia','test-manual-'||gen_random_uuid(),'texto','Quiero cotizar administración',now(),'{}');
 SELECT conversation_id INTO cid FROM public.whatsapp_messages WHERE id=mid;
 PERFORM public.whatsapp_accion(cid,'tomar');
 PERFORM public.whatsapp_iniciar_cotizacion(cid,'administracion','Comuna ficticia','Perfecto, necesitamos algunos datos.');
 SELECT * INTO v FROM public.whatsapp_conversations WHERE id=cid;
 IF v.estado<>'esperando_usuario' OR v.paso_actual<>'cot_comunidad' OR v.motivo<>'cotizacion' OR v.datos->>'comuna'<>'Comuna ficticia' OR v.asignado_a IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Flujo incorrecto';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.whatsapp_messages WHERE conversation_id=cid AND direccion='saliente' AND es_bot AND estado='pendiente' AND contenido LIKE '%nombre del edificio%') THEN RAISE EXCEPTION 'Mensaje no encolado';END IF;
 BEGIN PERFORM public.whatsapp_iniciar_cotizacion(cid,'administracion',null,null); RAISE EXCEPTION 'Doble activación aceptada'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Doble activación aceptada' THEN RAISE; END IF; END;
 PERFORM public.whatsapp_accion(cid,'tomar');
 IF NOT EXISTS(SELECT 1 FROM public.whatsapp_conversations WHERE id=cid AND estado='atencion_humana') THEN RAISE EXCEPTION 'No permite retomar';END IF;
 IF EXISTS(SELECT 1 FROM public.whatsapp_messages WHERE conversation_id=cid AND direccion='saliente' AND estado='pendiente') THEN RAISE EXCEPTION 'No canceló mensaje pendiente';END IF;
END $test$;
ROLLBACK;