CREATE OR REPLACE FUNCTION public.whatsapp_chats(p_estado text DEFAULT 'todas',p_busqueda text DEFAULT '',p_pagina integer DEFAULT 0,p_conv uuid DEFAULT NULL)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NOT public.whatsapp_es_admin() THEN RAISE EXCEPTION 'Sin permiso'; END IF;
 RETURN QUERY
 WITH actual AS (
   SELECT DISTINCT ON (c.contacto_id) c.*
   FROM public.whatsapp_conversations c
   WHERE p_conv IS NULL OR c.contacto_id=(SELECT a.contacto_id FROM public.whatsapp_conversations a WHERE a.id=p_conv)
   ORDER BY c.contacto_id,(c.estado<>'cerrada') DESC,c.ultima_interaccion DESC,c.id DESC
 ), filtrado AS (
   SELECT a.*,t.telefono,t.nombre_whatsapp,co.nombre AS nombre_comunidad,u.numero AS numero_unidad,p.nombre AS nombre_responsable,
     (SELECT max(c.ultima_interaccion) FROM public.whatsapp_conversations c WHERE c.contacto_id=a.contacto_id) AS actividad_chat
   FROM actual a JOIN public.whatsapp_contacts t ON t.id=a.contacto_id
   LEFT JOIN public.comunidades co ON co.id=a.comunidad_id
   LEFT JOIN public.unidades u ON u.id=a.unidad_id
   LEFT JOIN public.perfiles p ON p.id=a.asignado_a
   WHERE p_conv IS NOT NULL OR (
     (p_estado='todas' OR (p_estado='bot' AND a.estado IN ('bot','esperando_usuario')) OR a.estado=p_estado)
     AND (concat_ws(' ',t.nombre_whatsapp,t.telefono,a.datos->>'nombre',co.nombre,a.datos->>'comunidad') ILIKE '%'||left(coalesce(p_busqueda,''),100)||'%'
       OR EXISTS(SELECT 1 FROM public.whatsapp_conversations c LEFT JOIN public.comunidades cc ON cc.id=c.comunidad_id WHERE c.contacto_id=a.contacto_id AND concat_ws(' ',c.datos->>'nombre',c.datos->>'comunidad',cc.nombre) ILIKE '%'||left(coalesce(p_busqueda,''),100)||'%'))
   )
 ), pagina AS (
   SELECT f.*,count(*) OVER() AS total FROM filtrado f
   ORDER BY actividad_chat DESC,id DESC LIMIT 50 OFFSET CASE WHEN p_conv IS NULL THEN greatest(0,coalesce(p_pagina,0))::bigint*50 ELSE 0 END
 )
 SELECT (to_jsonb(a)-'telefono'-'nombre_whatsapp'-'nombre_comunidad'-'numero_unidad'-'nombre_responsable')||
   jsonb_build_object(
     'contacto',jsonb_build_object('telefono',a.telefono,'nombre_whatsapp',a.nombre_whatsapp),
     'comunidad',jsonb_build_object('nombre',a.nombre_comunidad),
     'unidad',jsonb_build_object('numero',a.numero_unidad),
     'responsable',jsonb_build_object('nombre',a.nombre_responsable),
     'atenciones',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'estado',c.estado,'motivo',c.motivo,'bitacora_id',c.bitacora_id,'prospecto_id',c.prospecto_id,'postulante_id',c.postulante_id,'proveedor_id',c.proveedor_id,'validacion',c.validacion,'iniciada_en',c.iniciada_en) ORDER BY c.iniciada_en,c.id),'[]'::jsonb) FROM public.whatsapp_conversations c WHERE c.contacto_id=a.contacto_id),
     'ultimo_mensaje',(SELECT jsonb_build_object('id',m.id,'contenido',m.contenido,'direccion',m.direccion,'tipo',m.tipo,'estado',m.estado,'es_bot',m.es_bot,'creado_en',m.creado_en) FROM public.whatsapp_messages m JOIN public.whatsapp_conversations c ON c.id=m.conversation_id WHERE c.contacto_id=a.contacto_id ORDER BY m.orden DESC LIMIT 1),
     'ultimo_entrante',(SELECT max(m.creado_en) FROM public.whatsapp_messages m WHERE m.conversation_id=a.id AND m.direccion='entrante')
   )
 FROM pagina a ORDER BY actividad_chat DESC,id DESC;
END; $$;
REVOKE ALL ON FUNCTION public.whatsapp_chats(text,text,integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.whatsapp_chats(text,text,integer,uuid) TO authenticated;