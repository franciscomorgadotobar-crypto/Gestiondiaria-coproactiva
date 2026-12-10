-- Ejecutar en transacción y revertir, nunca enviar a Meta.
begin;

DO $test$
DECLARE tel text:='999'||substring(replace(gen_random_uuid()::text,'-',''),1,0)||lpad((floor(random()*1000000000))::bigint::text,9,'0'); old_id uuid; new_id uuid; mid uuid; n int; c public.whatsapp_conversations;
BEGIN
 mid:=public.whatsapp_ingresar(tel,'PRUEBA ROLLBACK','test-reentry-'||gen_random_uuid(),'texto','Hola',now()-interval '2 days','{}');
 select conversation_id into old_id from public.whatsapp_messages where id=mid;
 update public.whatsapp_conversations set estado='derivada',paso_actual='humano',ultima_interaccion=now()-interval '2 days',datos='{"descripcion":"solicitud anterior"}' where id=old_id;
 update public.whatsapp_messages set procesado_en=now() where id=mid;
 mid:=public.whatsapp_ingresar(tel,'PRUEBA ROLLBACK','test-reentry-'||gen_random_uuid(),'texto','Hola',now(),'{}');
 if not exists(select 1 from public.whatsapp_messages where conversation_id=old_id and respuesta->>'reentrada'='true' and estado='pendiente') then raise exception 'No se generó menú de reentrada';end if;
 mid:=public.whatsapp_ingresar(tel,'PRUEBA ROLLBACK','test-reentry-'||gen_random_uuid(),'interaccion','wa_nueva_consulta',now(),'{}');
 select conversation_id into new_id from public.whatsapp_messages where id=mid;
 if new_id=old_id or new_id is null then raise exception 'No abrió otra atención';end if;
 if not exists(select 1 from public.whatsapp_conversations where id=old_id and estado='cerrada' and datos->>'descripcion'='solicitud anterior') then raise exception 'Historial no conservado';end if;
 if not exists(select 1 from public.whatsapp_conversations where id=new_id and estado='bot' and paso_actual='inicio') then raise exception 'Nueva atención no inicia en bot';end if;
 update public.whatsapp_conversations set estado='atencion_humana',ultima_interaccion=now() where id=new_id;
 mid:=public.whatsapp_ingresar(tel,'PRUEBA ROLLBACK','test-reentry-'||gen_random_uuid(),'texto','Hola',now(),'{}');
 if not exists(select 1 from public.whatsapp_messages where id=mid and conversation_id=new_id) or exists(select 1 from public.whatsapp_messages where conversation_id=new_id and respuesta->>'reentrada'='true') then raise exception 'Interfirió con atención humana activa';end if;
 update public.whatsapp_conversations set ultima_interaccion=now()-interval '2 days' where id=new_id;
 mid:=public.whatsapp_ingresar(tel,'PRUEBA ROLLBACK','test-reentry-'||gen_random_uuid(),'texto','Hola',now(),'{}');
 if not exists(select 1 from public.whatsapp_messages where conversation_id=new_id and respuesta->>'reentrada'='true' and estado='pendiente') then raise exception 'No ofreció retomar tras 24h';end if;
END $test$;

rollback;
