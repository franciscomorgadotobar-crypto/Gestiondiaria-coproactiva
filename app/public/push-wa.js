/* Cargado por Workbox: conserva el precache y el comportamiento offline. */
self.addEventListener('push',event=>{
 let p;try{p=event.data?.json();}catch{return;}
 if(!p||!['whatsapp','prueba'].includes(p.tipo))return;
 const prueba=p.tipo==='prueba',cantidad=Math.max(1,Math.min(999999,Number(p.cantidad)||1));
 const chat=/^[0-9a-f-]{36}$/i.test(p.conversacion||'')?p.conversacion:null;
 const ruta=new URL('whatsapp?origen=push',self.registration.scope);
 if(chat)ruta.searchParams.set('conversacion',chat);
 const tag=prueba?'wa-prueba':'wa-'+(chat||'resumen');
 event.waitUntil((async()=>{
  if(!prueba&&p.badge!==null&&Number.isFinite(p.badge)&&self.navigator.setAppBadge)try{await self.navigator.setAppBadge(Math.max(0,p.badge));}catch{}
  await self.registration.showNotification(prueba?'Coproactiva · Notificación de prueba':'Coproactiva · WhatsApp',{
   body:prueba?'Las alertas de este dispositivo están activadas.':cantidad===1?'Tienes un nuevo mensaje de WhatsApp.':'Tienes '+cantidad+' nuevos mensajes de WhatsApp.',
   icon:new URL('iconos/icono-app-20261013-192.png',self.registration.scope).href,
   tag,renotify:true,silent:Boolean(p.silencio),data:{canal:'whatsapp',chat,ruta:ruta.href}
  });
  const clientes=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  clientes.forEach(c=>c.postMessage({tipo:'coproactiva:whatsapp-cambio'}));
 })());
});
self.addEventListener('notificationclick',event=>{
 const d=event.notification.data;if(d?.canal!=='whatsapp')return;
 event.notification.close();
 event.waitUntil((async()=>{
  const url=new URL(d.ruta,self.registration.scope);
  if(url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const c=windows.find(x=>x.url.startsWith(self.registration.scope));
  if(c){const destino=await c.navigate(url.href);if(destino)await destino.focus();}
  else await self.clients.openWindow(url.href);
 })());
});
