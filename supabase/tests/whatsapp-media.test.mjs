import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('El archivo de chat exige admin activo y el cron no puede obtener enlaces',()=>{
 const s=read('functions/whatsapp-media/index.ts');
 assert.match(s,/auth\.getUser\(jwt\)/);
 assert.match(s,/\['admin','superadmin'\]\.includes\(p\.data\.rol\)/);
 assert.match(s,/if\(!admin\|\|!\['ver','descargar','vincular'\]\.includes/);
 assert.match(s,/createSignedUrl\(a\.ruta,300/);
 assert.match(s,/public:false,fileSizeLimit:MAX/);
 assert.match(s,/url\.protocol!==\x27https:\x27/);
 assert.match(s,/redirect:\x27error\x27/);
 assert.match(s,/if\(size>MAX\)/);
 assert.match(s,/c\.data\.validacion===\x27pendiente\x27/);
 assert.match(s,/whatsapp_adjunto_guardado/);
});
test('Archivo privado independiente de Bitácora, sin grants para clientes',()=>{
 const s=read('migrations/20261204013927_whatsapp_media_archivo_privado.sql');
 assert.match(s,/enable row level security/);
 assert.match(s,/revoke all on public\.whatsapp_media_archivo from public,anon,authenticated/);
 assert.match(s,/security invoker/);
 assert.match(s,/to service_role/);
});
