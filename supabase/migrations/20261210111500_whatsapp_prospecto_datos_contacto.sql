DO $patch$
DECLARE def text; old text; replacement text;
BEGIN
 def:=pg_get_functiondef('public.whatsapp_process_commit(uuid,uuid,bigint,jsonb)'::regprocedure);
 old:='insert into public.prospectos(nombre_condominio,comuna,unidades,nombre_contacto,telefono,email,tipo_servicio,fuente,observaciones)';
 replacement:='insert into public.prospectos(nombre_condominio,direccion,comuna,unidades,nombre_contacto,telefono,email,tipo_servicio,fuente,observaciones)';
 IF strpos(def,old)=0 THEN RAISE EXCEPTION 'No se encontró inserción de prospectos'; END IF;
 def:=replace(def,old,replacement);
 old:='values(d->>''comunidad'',d->>''comuna'',(d->>''unidades'')::integer,d->>''nombre'',''+''||v_tel,d->>''email'',';
 replacement:='values(d->>''comunidad'',nullif(btrim(d->>''direccion''),''''),d->>''comuna'',(d->>''unidades'')::integer,d->>''nombre'',''+''||v_tel,d->>''email'',';
 IF strpos(def,old)=0 THEN RAISE EXCEPTION 'No se encontró valores de prospectos'; END IF;
 def:=replace(def,old,replacement);
 old:='update public.prospectos set observaciones=';
 replacement:='update public.prospectos set direccion=coalesce(nullif(btrim(d->>''direccion''),''''),direccion), email=coalesce(nullif(btrim(d->>''email''),''''),email), nombre_contacto=coalesce(nullif(btrim(d->>''nombre''),''''),nombre_contacto), comuna=coalesce(nullif(btrim(d->>''comuna''),''''),comuna), unidades=coalesce((d->>''unidades'')::integer,unidades), observaciones=';
 IF strpos(def,old)=0 THEN RAISE EXCEPTION 'No se encontró actualización de prospectos'; END IF;
 def:=replace(def,old,replacement);
 EXECUTE def;
END $patch$;