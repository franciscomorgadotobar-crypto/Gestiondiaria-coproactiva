-- Conversación que atiende una persona y se retoma después de 24 horas o más:
-- el menú fijo "¡Hola de nuevo! ... ¿Seguimos con ella o necesitas otra cosa?" queda
-- solo para un saludo o un botón. Un archivo o un mensaje con contenido lo atiende el
-- bot (whatsapp-retomada.mjs): lee la conversación, acusa recibo y avisa al equipo.
do $$
declare d text; viejo text; nuevo text;
begin
  select pg_get_functiondef('public.whatsapp_ingresar(text,text,text,text,text,timestamp with time zone,jsonb)'::regprocedure) into d;
  viejo:=$v$or v_fecha-v_conv.ultima_interaccion>=interval '24 hours' then$v$;
  nuevo:=$n$or (v_fecha-v_conv.ultima_interaccion>=interval '24 hours' and (p_tipo='interaccion' or v_cmd ~ '^[¡¿ ]*(hola|holi|ola|alo|buenas|buenos dias|buenas tardes|buenas noches|buen dia|hello|hi)[ !.?,]*$')) then$n$;
  if position(nuevo in d)>0 then return; end if;
  if position(viejo in d)=0 then raise exception 'whatsapp_ingresar cambió: revisar la reentrada a mano'; end if;
  execute replace(d,viejo,nuevo);
end $$;
