select cron.schedule('whatsapp-push-despacho','* * * * *',$job$
select net.http_post(
 url:='https://vnjqzpbtcccpnxngoqfx.supabase.co/functions/v1/whatsapp-push',
 headers:=jsonb_build_object('Content-Type','application/json','X-Coproactiva-Worker',(select decrypted_secret from vault.decrypted_secrets where name='whatsapp_worker_token' limit 1)),
 body:='{"action":"despachar"}'::jsonb,timeout_milliseconds:=55000
) where exists(select 1 from public.whatsapp_config where id=true and habilitado)
 and exists(select 1 from public.whatsapp_push_dispositivos);
$job$);;
