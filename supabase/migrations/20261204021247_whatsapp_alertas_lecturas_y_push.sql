create table public.whatsapp_lecturas (
 usuario_id uuid not null references public.perfiles(id) on delete cascade,
 conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
 ultimo_orden bigint not null check(ultimo_orden>=0),
 primary key(usuario_id,conversation_id)
);
alter table public.whatsapp_lecturas enable row level security;
revoke all on public.whatsapp_lecturas from anon,public;
grant select,insert,update on public.whatsapp_lecturas to authenticated;
grant all on public.whatsapp_lecturas to service_role;
create policy wa_lectura_select on public.whatsapp_lecturas for select to authenticated using(usuario_id=(select auth.uid()) and public.whatsapp_es_admin());
create policy wa_lectura_insert on public.whatsapp_lecturas for insert to authenticated with check(usuario_id=(select auth.uid()) and public.whatsapp_es_admin());
create policy wa_lectura_update on public.whatsapp_lecturas for update to authenticated using(usuario_id=(select auth.uid()) and public.whatsapp_es_admin()) with check(usuario_id=(select auth.uid()) and public.whatsapp_es_admin());
create index if not exists wa_msg_entrantes_orden on public.whatsapp_messages(conversation_id,orden) where direccion='entrante';
create or replace function public.whatsapp_no_leidos()
returns table(conversation_id uuid,total bigint)
language sql stable security invoker set search_path=public as $$
 select m.conversation_id,count(*) from public.whatsapp_messages m
 left join public.whatsapp_lecturas l on l.conversation_id=m.conversation_id and l.usuario_id=(select auth.uid())
 where public.whatsapp_es_admin() and m.direccion='entrante' and m.orden>coalesce(l.ultimo_orden,0)
 group by m.conversation_id
$$;
create or replace function public.whatsapp_marcar_leido(p_conv uuid,p_orden bigint)
returns void language plpgsql security invoker set search_path=public as $$
begin
 if not public.whatsapp_es_admin() then raise exception 'Sin permiso';end if;
 if not exists(select 1 from public.whatsapp_messages where conversation_id=p_conv and orden=p_orden and direccion='entrante') then return;end if;
 insert into public.whatsapp_lecturas(usuario_id,conversation_id,ultimo_orden)
 values(auth.uid(),p_conv,p_orden)
 on conflict(usuario_id,conversation_id) do update set ultimo_orden=greatest(whatsapp_lecturas.ultimo_orden,excluded.ultimo_orden);
end $$;
revoke all on function public.whatsapp_no_leidos(),public.whatsapp_marcar_leido(uuid,bigint) from public,anon;
grant execute on function public.whatsapp_no_leidos(),public.whatsapp_marcar_leido(uuid,bigint) to authenticated;
-- Baseline: el historial anterior a esta activación no se considera mensaje nuevo.
insert into public.whatsapp_lecturas(usuario_id,conversation_id,ultimo_orden)
select p.id,m.conversation_id,max(m.orden) from public.perfiles p cross join public.whatsapp_messages m
where p.activo and p.rol::text in ('admin','superadmin') and m.direccion='entrante'
group by p.id,m.conversation_id on conflict do nothing;
create table public.whatsapp_push_dispositivos(
 endpoint text primary key check(length(endpoint)<=2048),
 usuario_id uuid not null references public.perfiles(id) on delete cascade,
 claves jsonb not null, preferencias jsonb not null default '{"mensajes":true,"archivos":true,"atencion":true,"badge":true,"silencio":false}'::jsonb,
 ultimo_orden bigint not null default 0, actualizado_en timestamptz not null default now(),
 reintentar_en timestamptz not null default now(), lease_hasta timestamptz not null default now()
);
create table public.whatsapp_push_claves(id boolean primary key default true check(id), claves jsonb not null);
alter table public.whatsapp_push_dispositivos enable row level security;
alter table public.whatsapp_push_claves enable row level security;
revoke all on public.whatsapp_push_dispositivos,public.whatsapp_push_claves from public,anon,authenticated;
grant all on public.whatsapp_push_dispositivos,public.whatsapp_push_claves to service_role;
create or replace function public.whatsapp_push_reclamar()
returns setof public.whatsapp_push_dispositivos language sql security invoker set search_path=public as $$
 update public.whatsapp_push_dispositivos d set lease_hasta=now()+interval '2 minutes'
 where d.endpoint in (
 select s.endpoint from public.whatsapp_push_dispositivos s join public.perfiles p on p.id=s.usuario_id
 where p.activo and p.rol::text in ('admin','superadmin') and s.lease_hasta<=now() and s.reintentar_en<=now()
 and exists(select 1 from public.whatsapp_messages m where m.direccion='entrante' and m.orden>s.ultimo_orden)
 order by s.actualizado_en limit 15 for update of s skip locked
 ) returning d.*
$$;
create or replace function public.whatsapp_push_lote(p_usuario uuid,p_orden bigint)
returns table(conversation_id uuid,orden bigint,tipo text,estado text,no_leido boolean)
language sql stable security invoker set search_path=public as $$
 select m.conversation_id,m.orden,m.tipo,c.estado,m.orden>coalesce(l.ultimo_orden,0)
 from public.whatsapp_messages m join public.whatsapp_conversations c on c.id=m.conversation_id
 left join public.whatsapp_lecturas l on l.usuario_id=p_usuario and l.conversation_id=m.conversation_id
 where m.direccion='entrante' and m.orden>p_orden order by m.orden limit 100
$$;
revoke all on function public.whatsapp_push_reclamar(),public.whatsapp_push_lote(uuid,bigint) from public,anon,authenticated;
grant execute on function public.whatsapp_push_reclamar(),public.whatsapp_push_lote(uuid,bigint) to service_role;;
