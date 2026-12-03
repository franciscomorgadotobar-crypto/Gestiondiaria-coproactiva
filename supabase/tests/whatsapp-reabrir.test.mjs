import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const raiz = new URL('../../', import.meta.url);
const leer = ruta => readFileSync(new URL(ruta, raiz), 'utf8');

test('whatsapp_accion permite reabrir una conversación cerrada sin duplicar conversaciones activas', () => {
  const sql = leer('supabase/migrations/202612030001_whatsapp_reabrir_conversacion.sql');
  assert.match(sql, /p_accion='reabrir'/);
  assert.match(sql, /if c\.estado<>'cerrada' then raise exception/);
  assert.match(sql, /contacto_id=c\.contacto_id and estado<>'cerrada' and id<>c\.id/);
  assert.match(sql, /estado='atencion_humana',asignado_a=v_actor,cerrada_en=null/);
});

test('la bandeja muestra Reabrir solo en conversaciones cerradas', () => {
  const ui = leer('app/src/paginas/panel/WhatsApp.jsx');
  assert.match(ui, /current\.estado==='cerrada'&&<button[^>]*onClick=\{\(\)=>action\('reabrir'\)\}>Reabrir conversación<\/button>/);
  assert.match(ui, /current\.estado!=='cerrada'&&<>/);
});
