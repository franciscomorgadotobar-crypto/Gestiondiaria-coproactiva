select cron.schedule('whatsapp-media-archivo','* * * * *',$job$
select net.http_post(
 url:='https://vnjqzpbtcccpnxngoqfx.supabase.co/functions/v1/whatsapp-media',
 headers:=jsonb_build_object('Content-Type','application/json','X-Coproactiva-Worker',(select decrypted_secret from vault.decrypted_secrets where name='whatsapp_worker_token' limit 1)),
 body:='{"action":"archivar_pendientes"}'::jsonb,timeout_milliseconds:=55000
) where exists(select 1 from public.whatsapp_config where id=true and habilitado);
$job$);