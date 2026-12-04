alter table public.seo_oportunidades add column estado_gestion text not null default 'pendiente' check(estado_gestion in ('pendiente','planificada','postergada','descartada','resuelta')), add column nota_gestion text not null default '' check(length(nota_gestion)<=1200), add column gestionada_en timestamptz, add column gestionada_por uuid;
alter table public.seo_oportunidades_eventos drop constraint seo_oportunidades_eventos_tipo_check, add constraint seo_oportunidades_eventos_tipo_check check(tipo in ('deteccion','decision','gestion')), add constraint seo_oportunidades_gestion_valida check(tipo<>'gestion' or (propuesta_id is null and coalesce(evidencia->>'estado','') in ('pendiente','planificada','postergada','descartada','resuelta')));
grant update(estado_gestion,nota_gestion) on public.seo_oportunidades to authenticated;
create policy seo_oportunidades_gestionar on public.seo_oportunidades for update to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy seo_oportunidades_eventos_gestion on public.seo_oportunidades_eventos for insert to authenticated with check ((select public.es_admin()) and tipo='gestion' and propuesta_id is null and actor_id=(select auth.uid()));
create function public.seo_historial_gestion() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.estado_gestion is not distinct from old.estado_gestion and new.nota_gestion is not distinct from old.nota_gestion then return new; end if;
 new.gestionada_en:=now(); new.gestionada_por:=auth.uid();
 insert into public.seo_oportunidades_eventos(oportunidad_clave,tipo,huella,evidencia,actor_id)
 values(old.clave,'gestion','gestion:'||gen_random_uuid()::text,jsonb_build_object('estado_anterior',old.estado_gestion,'estado',new.estado_gestion,'observaciones',new.nota_gestion),auth.uid());
 return new;
end $$;
revoke all on function public.seo_historial_gestion() from public,anon,authenticated;
grant execute on function public.seo_historial_gestion() to service_role;
create trigger seo_oportunidades_historial_gestion before update of estado_gestion,nota_gestion on public.seo_oportunidades for each row execute function public.seo_historial_gestion();
create function public.seo_decidir_hallazgo(p_clave text,p_estado text,p_nota text default '') returns text language plpgsql security invoker set search_path='' as $$
declare k text;
begin
 if not public.es_admin() or auth.uid() is null then raise exception 'Acceso SEO no autorizado' using errcode='42501'; end if;
 if p_estado is null or p_estado not in ('pendiente','planificada','postergada','descartada','resuelta') then raise exception 'Estado de gestión inválido'; end if;
 if length(coalesce(p_nota,''))>1200 then raise exception 'Observación demasiado extensa'; end if;
 update public.seo_oportunidades set estado_gestion=p_estado,nota_gestion=coalesce(p_nota,'') where clave=p_clave returning clave into k;
 if k is null then raise exception 'Hallazgo no encontrado'; end if;
 return k;
end $$;
revoke all on function public.seo_decidir_hallazgo(text,text,text) from public,anon;
grant execute on function public.seo_decidir_hallazgo(text,text,text) to authenticated;
