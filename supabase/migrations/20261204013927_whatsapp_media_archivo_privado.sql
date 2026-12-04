create table if not exists public.whatsapp_media_archivo (
 mensaje_id uuid primary key references public.whatsapp_messages(id) on delete cascade,
 ruta text, mime text, nombre text, bytes bigint check(bytes is null or bytes>0),
 estado text not null default 'pendiente' check(estado in ('pendiente','guardado','error','no_disponible')),
 intentos integer not null default 0, reintentar_en timestamptz not null default now(),
 actualizado_en timestamptz not null default now(), error_codigo text
);
alter table public.whatsapp_media_archivo enable row level security;
revoke all on public.whatsapp_media_archivo from public,anon,authenticated;
grant select,insert,update,delete on public.whatsapp_media_archivo to service_role;
create or replace function public.whatsapp_media_pendientes(p_limite integer default 3)
returns table(mensaje_id uuid)
language sql stable security invoker set search_path=public as $$
 select m.id from public.whatsapp_messages m
 left join public.whatsapp_media_archivo a on a.mensaje_id=m.id
 where m.tipo in ('imagen','documento','audio','video','sticker')
 and m.metadatos->>'media_id' ~ '^[0-9]{5,30}$'
 and m.creado_en>now()-interval '7 days'
 and (a.mensaje_id is null or (a.estado in ('pendiente','error') and a.intentos<5 and a.reintentar_en<=now()))
 order by m.creado_en desc
 limit greatest(1,least(coalesce(p_limite,3),5))
$$;
revoke all on function public.whatsapp_media_pendientes(integer) from public,anon,authenticated;
grant execute on function public.whatsapp_media_pendientes(integer) to service_role;