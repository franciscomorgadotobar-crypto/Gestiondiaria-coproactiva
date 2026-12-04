create table public.seo_contenidos (
 id uuid primary key default gen_random_uuid(),
 oportunidad_clave text references public.seo_oportunidades(clave) on delete restrict,
 slug text not null unique check (length(slug) between 3 and 100 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 titulo text not null check(length(titulo) between 1 and 180),
 titulo_seo text not null default '' check(length(titulo_seo)<=80),
 descripcion text not null default '' check(length(descripcion)<=200),
 cuerpo text not null default '' check(length(cuerpo)<=40000),
 fuentes text[] not null default '{}' check(cardinality(fuentes)<=20),
 cta text not null default 'Solicitar diagnóstico' check(length(cta)<=100),
 imagen_url text not null default '' check(length(imagen_url)<=250),
 fecha_programada date,
 estado text not null default 'borrador' check(estado in ('borrador','revision','aprobado','preparando','preparado','integrado','publicado','error_preparacion')),
 version integer not null default 1 check(version>0),
 autor_id uuid not null default auth.uid(),
 editado_por uuid,
 creado_en timestamptz not null default now(),
 editado_en timestamptz not null default now(),
 pr_numero integer, pr_url text, rama_git text, pr_head_sha text, publicacion_sha text, verificada_en timestamptz, verificacion_detalle text
);
create index seo_contenidos_oportunidad_idx on public.seo_contenidos(oportunidad_clave);
create index seo_contenidos_estado_fecha_idx on public.seo_contenidos(estado,fecha_programada);
create table public.seo_contenido_versiones (
 contenido_id uuid not null references public.seo_contenidos(id) on delete restrict,
 version integer not null,
 estado text not null,
 datos jsonb not null,
 actor_id uuid,
 creado_en timestamptz not null default now(),
 primary key(contenido_id,version)
);
alter table public.seo_contenidos enable row level security;
alter table public.seo_contenido_versiones enable row level security;
revoke all on public.seo_contenidos,public.seo_contenido_versiones from public,anon,authenticated;
grant select on public.seo_contenidos,public.seo_contenido_versiones to authenticated;
grant insert(oportunidad_clave,slug,titulo,titulo_seo,descripcion,cuerpo,fuentes,cta,imagen_url,fecha_programada,estado) on public.seo_contenidos to authenticated;
grant update(slug,titulo,titulo_seo,descripcion,cuerpo,fuentes,cta,imagen_url,fecha_programada,estado) on public.seo_contenidos to authenticated;
grant all on public.seo_contenidos,public.seo_contenido_versiones to service_role;
create policy seo_contenidos_leer on public.seo_contenidos for select to authenticated using((select public.es_admin()));
create policy seo_contenidos_crear on public.seo_contenidos for insert to authenticated with check((select public.es_admin()) and autor_id=(select auth.uid()) and estado='borrador');
create policy seo_contenidos_editar on public.seo_contenidos for update to authenticated using((select public.es_admin()) and estado in ('borrador','revision','aprobado')) with check((select public.es_admin()) and estado in ('borrador','revision','aprobado'));
create policy seo_contenido_versiones_leer on public.seo_contenido_versiones for select to authenticated using((select public.es_admin()));
create schema if not exists seo_privado;
revoke all on schema seo_privado from public,anon,authenticated;
create function seo_privado.versionar_contenido() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='UPDATE' then
   if to_jsonb(new)-array['version','editado_en','editado_por'] = to_jsonb(old)-array['version','editado_en','editado_por'] then return old; end if;
   if auth.uid() is not null and new.estado='aprobado' then
    if old.estado<>'revision' or row(new.slug,new.titulo,new.titulo_seo,new.descripcion,new.cuerpo,new.fuentes,new.cta,new.imagen_url,new.fecha_programada) is distinct from row(old.slug,old.titulo,old.titulo_seo,old.descripcion,old.cuerpo,old.fuentes,old.cta,old.imagen_url,old.fecha_programada) then raise exception 'Aprueba únicamente la versión revisada, sin editarla'; end if;
   end if;
   new.version:=old.version+1;
 else new.version:=1;
 end if;
 new.editado_en:=now();
 new.editado_por:=coalesce(auth.uid(),new.editado_por,new.autor_id);
 if new.estado in ('revision','aprobado','preparando','preparado','integrado','publicado') and (length(trim(new.titulo_seo))<5 or length(trim(new.descripcion))<10 or length(trim(new.cuerpo))<100 or cardinality(new.fuentes)=0) then raise exception 'Completa título SEO, descripción, texto y al menos una fuente antes de revisar'; end if;
 return new;
end $$;
revoke all on function seo_privado.versionar_contenido() from public,anon,authenticated;
create function seo_privado.registrar_version_contenido() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.seo_contenido_versiones(contenido_id,version,estado,datos,actor_id)
 values(new.id,new.version,new.estado,to_jsonb(new),new.editado_por) on conflict(contenido_id,version) do nothing;
 return new;
end $$;
revoke all on function seo_privado.registrar_version_contenido() from public,anon,authenticated;
create trigger seo_contenidos_version before insert or update on public.seo_contenidos for each row execute function seo_privado.versionar_contenido();
create trigger seo_contenidos_historial after insert or update on public.seo_contenidos for each row execute function seo_privado.registrar_version_contenido();
create function public.seo_guardar_contenido(p_datos jsonb,p_id uuid default null,p_version integer default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.seo_contenidos; f text[]; e text;
begin
 if not public.es_admin() or auth.uid() is null then raise exception 'Acceso SEO no autorizado' using errcode='42501'; end if;
 if jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Datos editoriales inválidos'; end if;
 e:=coalesce(p_datos->>'estado','borrador');
 if e not in ('borrador','revision','aprobado') then raise exception 'Estado editorial inválido'; end if;
 if jsonb_typeof(coalesce(p_datos->'fuentes','[]'::jsonb)) is distinct from 'array' then raise exception 'Fuentes inválidas'; end if;
 select coalesce(array_agg(value),'{}') into f from jsonb_array_elements_text(coalesce(p_datos->'fuentes','[]'::jsonb));
 if exists(select 1 from unnest(f) s where length(s)>500 or s !~ '^https://[^[:space:]]+$') then raise exception 'Las fuentes deben ser enlaces HTTPS válidos'; end if;
 if p_id is null then
   if e<>'borrador' then raise exception 'Guarda primero un borrador'; end if;
   insert into public.seo_contenidos(oportunidad_clave,slug,titulo,titulo_seo,descripcion,cuerpo,fuentes,cta,imagen_url,fecha_programada,estado)
   values(nullif(p_datos->>'oportunidad_clave',''),p_datos->>'slug',p_datos->>'titulo',coalesce(p_datos->>'titulo_seo',''),coalesce(p_datos->>'descripcion',''),coalesce(p_datos->>'cuerpo',''),f,coalesce(p_datos->>'cta','Solicitar diagnóstico'),coalesce(p_datos->>'imagen_url',''),nullif(p_datos->>'fecha_programada','')::date,e) returning * into r;
 else
   if p_version is null then raise exception 'Falta versión de edición'; end if;
   update public.seo_contenidos set slug=p_datos->>'slug',titulo=p_datos->>'titulo',titulo_seo=coalesce(p_datos->>'titulo_seo',''),descripcion=coalesce(p_datos->>'descripcion',''),cuerpo=coalesce(p_datos->>'cuerpo',''),fuentes=f,cta=coalesce(p_datos->>'cta','Solicitar diagnóstico'),imagen_url=coalesce(p_datos->>'imagen_url',''),fecha_programada=nullif(p_datos->>'fecha_programada','')::date,estado=e
   where id=p_id and version=p_version and estado in ('borrador','revision','aprobado') returning * into r;
   if r.id is null then raise exception 'El borrador cambió o está bloqueado por publicación. Vuelve a cargarlo.'; end if;
 end if;
 return to_jsonb(r);
end $$;
revoke all on function public.seo_guardar_contenido(jsonb,uuid,integer) from public,anon;
grant execute on function public.seo_guardar_contenido(jsonb,uuid,integer) to authenticated;
revoke insert on public.seo_oportunidades from authenticated;
grant insert(clave,clase,titulo,ruta,consulta,fuente) on public.seo_oportunidades to authenticated;
