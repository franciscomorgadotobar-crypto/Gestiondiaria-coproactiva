BEGIN;
DO $test$
DECLARE actor uuid; n int; unique_n int; expected int; old uuid; anchor uuid; result jsonb;
BEGIN
 SELECT id INTO actor FROM public.perfiles WHERE activo AND rol::text='superadmin' LIMIT 1;
 IF actor IS NULL THEN RAISE EXCEPTION 'Falta admin'; END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 SELECT count(*),count(DISTINCT x->>'contacto_id') INTO n,unique_n FROM public.whatsapp_chats() x;
 SELECT count(DISTINCT contacto_id) INTO expected FROM public.whatsapp_conversations;
 IF n<>least(expected,50) OR n<>unique_n THEN RAISE EXCEPTION 'Duplicados o paginación incorrecta'; END IF;
 SELECT c.id INTO old FROM public.whatsapp_conversations c WHERE c.estado='cerrada' AND EXISTS(SELECT 1 FROM public.whatsapp_conversations a WHERE a.contacto_id=c.contacto_id AND a.estado<>'cerrada') LIMIT 1;
 IF old IS NOT NULL THEN
 SELECT x INTO result FROM public.whatsapp_chats('todas','',0,old) x;
 IF result->>'estado'='cerrada' OR NOT (result->'atenciones' @> jsonb_build_array(jsonb_build_object('id',old))) THEN RAISE EXCEPTION 'No conserva enlace e historial'; END IF;
 END IF;
 IF has_function_privilege('anon','public.whatsapp_chats(text,text,integer,uuid)','execute') THEN RAISE EXCEPTION 'Permiso anónimo'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
 BEGIN PERFORM public.whatsapp_chats();RAISE EXCEPTION 'Acceso no autorizado';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Sin permiso' THEN RAISE; END IF;END;
END $test$;
ROLLBACK;