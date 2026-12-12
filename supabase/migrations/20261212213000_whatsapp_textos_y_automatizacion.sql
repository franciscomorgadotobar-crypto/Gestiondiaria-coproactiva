-- 1) Reentrada: texto más natural ("¡Hola de nuevo!").
do $$
declare d text;
begin
  select pg_get_functiondef('public.whatsapp_ingresar(text,text,text,text,text,timestamp with time zone,jsonb)'::regprocedure) into d;
  if position('¡Hola nuevamente! Tu atención anterior sigue registrada. ¿Cómo podemos ayudarte?' in d)>0 then
    execute replace(d,'¡Hola nuevamente! Tu atención anterior sigue registrada. ¿Cómo podemos ayudarte?','¡Hola de nuevo! Tenemos tu consulta anterior. ¿Seguimos con ella o necesitas otra cosa?');
  end if;
end $$;

-- 2) Automatización comercial desde la bandeja: conserva lo que ya se sabe de la comunidad,
--    pregunta solo lo que falta y marca la conversación para que el bot lea lo ya conversado.
CREATE OR REPLACE FUNCTION public.whatsapp_iniciar_cotizacion(p_conv uuid, p_servicio text, p_comuna text DEFAULT NULL::text, p_intro text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c public.whatsapp_conversations; actor uuid:=auth.uid(); nombre text; tel text; servicio_nombre text; intro text; mensaje text; v_datos jsonb;
 previo jsonb; v_comunidad text; v_direccion text; v_comuna text; v_unidades jsonb; v_email text; pregunta text; paso text; opciones jsonb; respuesta jsonb; hay_previos boolean;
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
 IF length(coalesce(p_intro,''))>600 OR length(coalesce(p_comuna,''))>100 THEN RAISE EXCEPTION 'Datos demasiado extensos'; END IF;
 SELECT nombre_whatsapp,wa_id INTO nombre,tel FROM public.whatsapp_contacts WHERE id=c.contacto_id;
 -- Lo que ya se sabe de la comunidad se conserva.
 previo:=coalesce(c.datos,'{}'::jsonb);
 v_comunidad:=nullif(left(btrim(previo->>'comunidad'),120),'');
 v_direccion:=nullif(left(btrim(previo->>'direccion'),200),'');
 v_comuna:=coalesce(nullif(btrim(p_comuna),''),nullif(left(btrim(previo->>'comuna'),100),''));
 v_unidades:=CASE WHEN jsonb_typeof(previo->'unidades')='number' THEN previo->'unidades' ELSE NULL END;
 v_email:=nullif(left(btrim(previo->>'email'),254),'');
 nombre:=coalesce(nullif(left(btrim(previo->>'nombre'),160),''),nullif(left(btrim(nombre),160),''));
 hay_previos:=v_comunidad IS NOT NULL OR v_direccion IS NOT NULL OR v_unidades IS NOT NULL;
 intro:=coalesce(nullif(btrim(p_intro),''),CASE WHEN hay_previos THEN 'Perfecto, para preparar la propuesta solo nos faltan algunos datos.' ELSE 'Perfecto, para preparar una propuesta necesitamos algunos datos de la comunidad.' END);
 IF v_comunidad IS NULL AND v_direccion IS NULL THEN paso:='cot_comunidad'; pregunta:='¿Cuál es el nombre y la dirección de la comunidad?';
 ELSIF v_comunidad IS NULL THEN paso:='cot_comunidad'; pregunta:='¿Cómo se llama la comunidad o condominio?';
 ELSIF v_direccion IS NULL THEN paso:='cot_direccion'; pregunta:='¿Cuál es la dirección de la comunidad? Indica calle, número y comuna.';
 ELSIF v_comuna IS NULL THEN paso:='cot_comuna'; pregunta:='¿En qué comuna está '||left(v_direccion,120)||'?';
 ELSIF v_unidades IS NULL THEN paso:='cot_unidades'; pregunta:='¿Cuántas casas o departamentos tiene aproximadamente? Puedes escribir la cantidad.';
 ELSIF nombre IS NOT NULL THEN paso:='cot_nombre_confirmar'; pregunta:='¿La solicitud quedará a nombre de '||left(nombre,100)||'?';
   opciones:=jsonb_build_array(jsonb_build_object('id','nombre_si','title','Sí, es mi nombre'),jsonb_build_object('id','nombre_otro','title','Otro nombre'));
 ELSE paso:='cot_nombre'; pregunta:='¿Cuál es tu nombre y apellido?';
 END IF;
 mensaje:=intro||E'\n\n'||pregunta;
 respuesta:=CASE WHEN opciones IS NULL THEN jsonb_build_object('text',mensaje) ELSE jsonb_build_object('text',mensaje,'choices',opciones) END;
 v_datos:=jsonb_strip_nulls(jsonb_build_object('servicio',p_servicio,'servicio_nombre',servicio_nombre,'comunidad',v_comunidad,'direccion',v_direccion,'direccion_preguntada',CASE WHEN v_direccion IS NOT NULL THEN true END,'comuna',v_comuna,'unidades',v_unidades,'email',v_email,'nombre',nombre,'telefono','+'||tel,'comentario','Solicitud comercial iniciada por administración desde WhatsApp.','automatizacion_manual',true,'retomado',true,'last_prompt',respuesta));
 UPDATE public.whatsapp_conversations SET estado='esperando_usuario',motivo='cotizacion',paso_actual=paso,datos=v_datos,revision=revision+1,comunidad_id=NULL,unidad_id=NULL,residente_id=NULL,copropietario_id=NULL,validacion='pendiente',ultima_interaccion=now() WHERE id=c.id;
 INSERT INTO public.whatsapp_messages(conversation_id,direccion,tipo,contenido,respuesta,estado,es_bot,autor_id) VALUES(c.id,'saliente','texto',mensaje,respuesta,'pendiente',true,actor);
 INSERT INTO public.whatsapp_events(conversation_id,actor_id,evento,detalle) VALUES(c.id,actor,'automatizacion_cotizacion',jsonb_build_object('servicio',p_servicio,'comuna_precargada',nullif(btrim(p_comuna),'') IS NOT NULL,'datos_previos',hay_previos,'paso',paso));
END; $function$;
