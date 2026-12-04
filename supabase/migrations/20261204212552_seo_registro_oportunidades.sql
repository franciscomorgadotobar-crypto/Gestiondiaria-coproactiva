-- Registro persistente de señales SEO; las decisiones de publicación siguen en seo_propuestas.
create table public.seo_oportunidades (
 clave text primary key check (length(clave) between 1 and 600),
 clase text not null check (clase in ('consulta','tecnico','analytics','conexiones','contenido','local','conversion')),
 titulo text not null check (length(titulo) between 1 and 500),
 ruta text, consulta text, fuente text not null,
 creada_en timestamptz not null default now()
);
create table public.seo_oportunidades_eventos (
 id bigint generated always as identity primary key,
 oportunidad_clave text not null references public.seo_oportunidades(clave) on delete restrict,
 tipo text not null check(tipo in ('deteccion','decision')),
 huella text not null,
 evidencia jsonb not null check(jsonb_typeof(evidencia)='object' and octet_length(evidencia::text)<=30000),
 propuesta_id uuid references public.seo_propuestas(id) on delete restrict,
 actor_id uuid,
 creado_en timestamptz not null default now(),
 unique(oportunidad_clave,huella)
);
create index seo_oportunidades_eventos_fecha on public.seo_oportunidades_eventos(oportunidad_clave,creado_en desc,id desc);
create index seo_oportunidades_eventos_propuesta on public.seo_oportunidades_eventos(propuesta_id) where propuesta_id is not null;
alter table public.seo_oportunidades enable row level security;
alter table public.seo_oportunidades_eventos enable row level security;
revoke all on public.seo_oportunidades,public.seo_oportunidades_eventos from anon,authenticated;
grant select,insert on public.seo_oportunidades,public.seo_oportunidades_eventos to authenticated;
grant usage,select on sequence public.seo_oportunidades_eventos_id_seq to authenticated;
grant all on public.seo_oportunidades,public.seo_oportunidades_eventos to service_role;
grant usage,select on sequence public.seo_oportunidades_eventos_id_seq to service_role;
create policy seo_oportunidades_leer on public.seo_oportunidades for select to authenticated using ((select public.es_admin()));
create policy seo_oportunidades_crear on public.seo_oportunidades for insert to authenticated with check ((select public.es_admin()));
create policy seo_oportunidades_eventos_leer on public.seo_oportunidades_eventos for select to authenticated using ((select public.es_admin()));
create policy seo_oportunidades_eventos_detectar on public.seo_oportunidades_eventos for insert to authenticated with check ((select public.es_admin()) and tipo='deteccion' and propuesta_id is null and actor_id=(select auth.uid()));
-- Normalización equivalente a la del frontend para consultas en español.
create function public.seo_clave_consulta(q text) returns text language sql immutable security invoker set search_path='' as $$
 select 'consulta:' || regexp_replace(trim(translate(lower(coalesce(q,'')),'áéíóúüñ','aeiouun')),'[[:space:]]+',' ','g');
$$;
revoke all on function public.seo_clave_consulta(text) from public,anon;
grant execute on function public.seo_clave_consulta(text) to authenticated,service_role;
create function public.seo_guardar_hallazgos(p_hallazgos jsonb) returns integer language plpgsql security invoker set search_path='' as $$
declare h jsonb; k text; ev jsonb; n integer:=0; inserted integer;
begin
 if not public.es_admin() or auth.uid() is null then raise exception 'Acceso SEO no autorizado' using errcode='42501'; end if;
 if jsonb_typeof(p_hallazgos) is distinct from 'array' or jsonb_array_length(p_hallazgos)>100 then raise exception 'Lote SEO inválido'; end if;
 for h in select value from jsonb_array_elements(p_hallazgos) loop
   k:=case when h->>'clase'='consulta' then public.seo_clave_consulta(h->>'consulta') else h->>'clave' end;
   ev:=h->'evidencia';
   if k is null or length(k)>600 or k='consulta:' or jsonb_typeof(ev) is distinct from 'object' then raise exception 'Hallazgo inválido'; end if;
   insert into public.seo_oportunidades(clave,clase,titulo,ruta,consulta,fuente)
   values(k,h->>'clase',h->>'titulo',nullif(h->>'ruta',''),nullif(h->>'consulta',''),h->>'fuente')
   on conflict(clave) do nothing;
   insert into public.seo_oportunidades_eventos(oportunidad_clave,tipo,huella,evidencia,actor_id)
   values(k,'deteccion','det:'||md5(ev::text),ev,auth.uid()) on conflict(oportunidad_clave,huella) do nothing;
   get diagnostics inserted=row_count;
   n:=n+inserted;
 end loop;
 return n;
end $$;
revoke all on function public.seo_guardar_hallazgos(jsonb) from public,anon;
grant execute on function public.seo_guardar_hallazgos(jsonb) to authenticated;
-- Cada decisión se registra con el ID de la propuesta y los textos concretos.
-- Nunca cambia el estado de otra acción que comparta consulta o URL.
create function public.seo_registrar_decision_oportunidad(p public.seo_propuestas) returns void language plpgsql security invoker set search_path='' as $$
declare q text; k text; ev jsonb;
begin
 for q in select distinct value from jsonb_array_elements_text(case when jsonb_typeof(p.consultas)='array' and jsonb_array_length(p.consultas)>0 then p.consultas else jsonb_build_array(p.consulta_principal) end) loop
   k:=public.seo_clave_consulta(q);
   if k='consulta:' then continue; end if;
   insert into public.seo_oportunidades(clave,clase,titulo,consulta,fuente)
   values(k,'consulta','Revisar: '||left(q,480),q,'Google Search Console') on conflict(clave) do nothing;
   ev:=jsonb_build_object('estado',p.estado,'ruta',p.ruta,'titulo_actual',p.titulo_actual,'titulo_propuesto',p.titulo_propuesto,'descripcion_actual',p.descripcion_actual,'descripcion_propuesta',p.descripcion_propuesta,'observaciones',p.observaciones,'pr_url',p.pr_url,'verificada_en',p.verificada_en,'fecha_decision',p.editada_en);
   insert into public.seo_oportunidades_eventos(oportunidad_clave,tipo,huella,evidencia,propuesta_id,actor_id,creado_en)
   values(k,'decision','prop:'||p.id::text||':'||md5((ev-'fecha_decision')::text),ev,p.id,coalesce(p.revisor_id,p.autor_id),coalesce(p.editada_en,p.creada_en,now()))
   on conflict(oportunidad_clave,huella) do nothing;
 end loop;
end $$;
revoke all on function public.seo_registrar_decision_oportunidad(public.seo_propuestas) from public,anon,authenticated;
grant execute on function public.seo_registrar_decision_oportunidad(public.seo_propuestas) to service_role;
create function public.seo_trigger_decision_oportunidad() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if TG_OP='UPDATE' then
   if new.estado is not distinct from old.estado and new.titulo_propuesto is not distinct from old.titulo_propuesto and new.descripcion_propuesta is not distinct from old.descripcion_propuesta and new.observaciones is not distinct from old.observaciones and new.pr_url is not distinct from old.pr_url and new.verificada_en is not distinct from old.verificada_en then return new; end if;
 end if;
 perform public.seo_registrar_decision_oportunidad(new);
 return new;
end $$;
revoke all on function public.seo_trigger_decision_oportunidad() from public,anon,authenticated;
grant execute on function public.seo_trigger_decision_oportunidad() to service_role;
create trigger seo_propuestas_historial_oportunidad after insert or update on public.seo_propuestas for each row execute function public.seo_trigger_decision_oportunidad();
-- Migrar únicamente decisiones que realmente existen; no inventar estados anteriores.
select public.seo_registrar_decision_oportunidad(p) from public.seo_propuestas p;
