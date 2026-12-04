create table public.seo_resultados_diarios(
 fecha date primary key,
 capturado_en timestamptz not null default now(),
 datos jsonb not null check(jsonb_typeof(datos)='object')
);
alter table public.seo_resultados_diarios enable row level security;
revoke all on public.seo_resultados_diarios from public,anon,authenticated;
grant select on public.seo_resultados_diarios to authenticated;
grant all on public.seo_resultados_diarios to service_role;
create policy seo_resultados_admin on public.seo_resultados_diarios for select to authenticated using((select public.es_admin()));
create function seo_privado.capturar_resultados() returns void language plpgsql security definer set search_path='' as $$
declare
 hoy date:=(now() at time zone 'America/Santiago')::date;
 datos jsonb;
begin
 select jsonb_build_object(
 'crm',jsonb_build_object(
 'total',(select count(*) from public.prospectos),
 'web',(select count(*) from public.prospectos where fuente='web_coproactiva_cl'),
 'ganados_web',(select count(*) from public.prospectos where fuente='web_coproactiva_cl' and etapa::text='ganado'),
 'propuestas_web',(select count(*) from public.prospectos where fuente='web_coproactiva_cl' and etapa::text='propuesta'),
 'perdidos_web',(select count(*) from public.prospectos where fuente='web_coproactiva_cl' and etapa::text='perdido'),
 'etapas_web',coalesce((select jsonb_object_agg(etapa,n) from (select etapa::text etapa,count(*) n from public.prospectos where fuente='web_coproactiva_cl' group by 1) s),'{}'::jsonb),
 'nuevos_web_28d',(select count(*) from public.prospectos where fuente='web_coproactiva_cl' and (creado_en at time zone 'America/Santiago')::date between hoy-27 and hoy)),
 'formularios',jsonb_build_object(
 'total',(select count(*) from public.web_form_ingresos),
 'con_utm',(select count(*) from public.web_form_ingresos where nullif(btrim(utm_source),'') is not null or nullif(btrim(utm_medium),'') is not null or nullif(btrim(utm_campaign),'') is not null),
 'organico_declarado',(select count(*) from public.web_form_ingresos where lower(btrim(utm_medium))='organic')),
 'oportunidades',coalesce((select jsonb_object_agg(estado_gestion,n) from (select estado_gestion,count(*) n from public.seo_oportunidades group by 1) s),'{}'::jsonb),
 'contenidos',coalesce((select jsonb_object_agg(estado,n) from (select estado,count(*) n from public.seo_contenidos group by 1) s),'{}'::jsonb),
 'mejoras_publicadas',(select count(*) from public.seo_propuestas where estado='publicada' and verificada_en is not null),
 'editorial_7d',(select count(*) from public.seo_contenidos where fecha_programada between hoy and hoy+7 and estado not in ('publicado','integrado')),
 'editorial_atrasado',(select count(*) from public.seo_contenidos where fecha_programada<hoy and estado not in ('publicado','integrado'))
 ) into datos;
 insert into public.seo_resultados_diarios(fecha,capturado_en,datos) values(hoy,now(),datos)
 on conflict(fecha) do update set capturado_en=excluded.capturado_en,datos=excluded.datos;
end $$;
revoke all on function seo_privado.capturar_resultados() from public,anon,authenticated;
grant execute on function seo_privado.capturar_resultados() to service_role;
select seo_privado.capturar_resultados();
select cron.schedule('seo-resultados-diarios','15 11 * * *','select seo_privado.capturar_resultados();');
