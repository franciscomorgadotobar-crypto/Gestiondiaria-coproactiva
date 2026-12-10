CREATE TABLE IF NOT EXISTS public.whatsapp_contactos_prueba (
 contacto_id uuid PRIMARY KEY REFERENCES public.whatsapp_contacts(id) ON DELETE CASCADE,
 nombre text NOT NULL CHECK(length(nombre) BETWEEN 1 AND 100),
 comunidad text NOT NULL CHECK(length(comunidad) BETWEEN 1 AND 120),
 unidad text NOT NULL CHECK(length(unidad) BETWEEN 1 AND 30),
 activo boolean NOT NULL DEFAULT true
);
ALTER TABLE public.whatsapp_contactos_prueba ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_contactos_prueba FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.whatsapp_contactos_prueba TO service_role;
-- Defense in depth: test contacts cannot create business records through the worker.
DO $patch$
DECLARE d text; a text; b text;
BEGIN
 d:=pg_get_functiondef('public.whatsapp_process_commit(uuid,uuid,bigint,jsonb)'::regprocedure);
 a:=' if c.revision<>p_revision then return false;end if;';
 b:=$code$ if c.revision<>p_revision then return false;end if;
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
 end if;$code$;
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'No se encuentra punto de control de revisión'; END IF;
 EXECUTE replace(d,a,b);
END $patch$;